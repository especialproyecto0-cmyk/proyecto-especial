import { Injectable, BadRequestException, ConflictException, ForbiddenException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DBFFile } from 'dbffile';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { Affiliate, CrossStatus } from '../affiliates/affiliate.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { CensusExtraRecord } from './census-extra-record.entity.js';
import { CensusRecord } from './census-record.entity.js';
import { matchPlaceKey, normalizePlaceText, isDerivedKey, PlaceCatalogEntry } from '../voting-places/place-match.js';
import { checkDbfFile, DbfDamagedError, readDbfRecords } from '../scripts/dbf.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { InMemoryJobs, Jobs, PlatformJobs } from '../jobs/platform-jobs.service.js';
import { censusFileInfo, ensureCensusFile, saveCensusFile } from './census-files.js';
import { findInParts, inParts, ROWS_PER_INSERT } from '../shared/in-parts.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { CENSUS_OFF_MESSAGE, censusOnSql } from './census-switch.js';
import { safeError } from '../shared/safe-error.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const CENSUS_DIR = join(__dirname, '..', '..', 'uploads', 'census');
const CENSO_PATH = join(CENSUS_DIR, 'censo.dbf');
// La importación del censo nacional es una sola para todas las campañas
const CENSO_JOB = 'censo-import';
const DIVIPOL_PATH = join(CENSUS_DIR, 'divipol.dbf');

const BATCH_SIZE = 2000; // filas por lote al guardar el resultado del cruce

interface CrossResult {
    cedula: string;
    status: 'found' | 'not_found';
    dept: string | null;
    muni: string | null;
    zone: string | null;
    loc: string | null;
    place: string | null;
    addr: string | null;
    table: string | null;
    key: string | null; // enlace a voting_places, para el mapa (ver place-match.ts)
}

export const CROSS_BUSY_MESSAGE = 'Ya se está cruzando el censo de esta campaña. Espera a que termine y vuelve a mirar el resultado.';

@Injectable()
export class CensusService {
    constructor(
        @InjectRepository(Affiliate)
        private readonly affiliatesRepository: Repository<Affiliate>,
        @InjectRepository(VotingPlace)
        private readonly votingPlacesRepository: Repository<VotingPlace>,
        @InjectRepository(CensusExtraRecord)
        private readonly extraRecordsRepository: Repository<CensusExtraRecord>,
        @InjectRepository(CensusRecord)
        private readonly censusRecordsRepository: Repository<CensusRecord>,
        @Optional() private readonly tenancy?: TenancyService,
        @Optional() platformJobs?: PlatformJobs,
    ) {
        this.jobs = platformJobs ?? new InMemoryJobs();
    }

    // Si hay una importación en curso y cuánto lleva: en la base, para que con
    // varios servidores cualquiera lo vea (ver PlatformJobs).
    private readonly jobs: Jobs;

    // Una campaña sin censo (punto 67, ver census-switch.ts) no cruza ni ve el estado del censo.
    // El Super Admin, sin campaña en su pedido, pasa. Se lee de la base en ese momento.
    async assertCensusOn(): Promise<void> {
        const campaignId = tenantStorage.getStore()?.campaignId;
        if (campaignId === undefined) return;
        const rows = (await this.censusRecordsRepository.manager.query(`SELECT ${censusOnSql('$1')} AS enabled`, [campaignId])) as Array<{ enabled: boolean }>;
        if (rows[0]?.enabled === false) throw new ForbiddenException(CENSUS_OFF_MESSAGE);
    }

    async getStatus() {
        return {
            censo: await censusFileInfo(CENSO_PATH),
            divipol: await censusFileInfo(DIVIPOL_PATH),
            // Lo que de verdad usa "Cruzar Censo" hoy — el archivo censo.dbf
            // puede seguir ahí sin que eso signifique que ya se importó.
            censoRecordsInDb: await this.censusRecordsRepository.count(),
        };
    }

    // Anotada en la base (ver PlatformJobs): con varios servidores cualquiera
    // ve el avance, y no arrancan dos a la vez. Si el servidor se cae a mitad,
    // a los 5 minutos se puede volver a arrancar y corre completa otra vez.
    // duplicates: cédulas que el archivo traía más de una vez (se tomó la última)
    async getCensoImportStatus(): Promise<{ running: boolean; imported: number; total: number; duplicates: number; recordsInDb: number }> {
        const job = await this.jobs.status(CENSO_JOB);
        return {
            running: job.running,
            imported: job.progress?.imported ?? 0,
            total: job.progress?.total ?? 0,
            duplicates: job.progress?.duplicates ?? 0,
            recordsInDb: await this.censusRecordsRepository.count(),
        };
    }

    // Arranca (si no hay una corrida en curso) la importación de censo.dbf a
    // la tabla census_records — no se espera aquí, el endpoint responde de
    // una vez y el panel consulta el progreso con getCensoImportStatus().
    // Si censo.dbf no está en el disco (se borra en cada despliegue), se baja
    // primero de Amazon (ver census-files.ts).
    async startCensoImport(): Promise<{ started: boolean }> {
        // Apartado ya, para que dos pedidos seguidos (o dos servidores) no arranquen dos corridas
        if (!(await this.jobs.tryStart(CENSO_JOB))) {
            console.warn('Censo: ya hay una importación en curso, se ignora este intento.');
            return { started: false };
        }
        const ready = await ensureCensusFile(CENSO_PATH).catch((err) => {
            console.warn('Censo: no se pudo bajar censo.dbf de Amazon:', safeError(err));
            return false;
        });
        if (!ready) {
            await this.jobs.finish(CENSO_JOB);
            return { started: false };
        }

        console.warn('Censo: arrancando importación de censo.dbf a la base de datos.');
        this.jobs.runApart(CENSO_JOB, 'Censo', async () => {
            await this.importCensoToDb();
            console.warn('Censo: importación terminada.');
        });
        return { started: true };
    }

    // Lee censo.dbf POR LOTES (readDbfRecords ya lee el archivo en bloques,
    // nunca las ~2 millones de filas completas a la vez) y las sube a
    // Postgres con upsert — así "Cruzar Censo" nunca vuelve a tener que abrir
    // el .dbf entero. Al final borra lo que haya quedado de una importación
    // ANTERIOR (marcada con otro importRunId): así una cédula que salió del
    // censo nuevo desaparece también de aquí, sin necesitar un TRUNCATE que
    // deje la tabla vacía mientras se está importando.
    //
    // Por defecto SOLO importa cédulas que ya son afiliados — con un plan
    // gratis de Railway, el disco de Postgres no aguanta el censo nacional
    // completo (2 millones de filas revientan el disco a mitad de camino).
    // Es temporal: CENSO_FULL=true (variable de entorno en Railway) trae el
    // censo completo el día que haya un plan con más disco. Con el censo
    // recortado así, el "% de cobertura" del mapa sale mal (el total que ve
    // ahí es solo los afiliados, no el electorado real de cada puesto) hasta
    // que se importe completo.
    private async importCensoToDb(): Promise<void> {
        const runId = `${Date.now()}`;
        // La cabecera, revisada contra el tamaño del archivo (n.º 87)
        const progress = { imported: 0, total: checkDbfFile(CENSO_PATH).recordCount, duplicates: 0 };
        await this.jobs.progress(CENSO_JOB, progress);

        let affiliateCedulas: Set<string> | null = null;
        if (process.env.CENSO_FULL !== 'true') {
            // El censo es uno solo para TODAS las campañas: se guardan las
            // cédulas de los afiliados de cada una, no solo de la que importa.
            affiliateCedulas = new Set<string>();
            const collect = async () => {
                const rows = await this.affiliatesRepository.createQueryBuilder('a').select('a.personCedula', 'personCedula').getRawMany();
                rows.forEach((r) => affiliateCedulas!.add(r.personCedula));
            };
            if (this.tenancy) await this.tenancy.forEachCampaign(collect);
            else await collect();
            console.warn(`Censo: filtrando solo ${affiliateCedulas.size} afiliado(s) actuales (CENSO_FULL=true para el censo completo).`);
        }

        // Una cédula repetida en el archivo: se queda la ÚLTIMA. Dentro de un
        // mismo bloque se deja una sola (dos veces en el mismo upsert, Postgres
        // rechaza el bloque y se caía toda la importación); entre bloques, el
        // de después pisa al de antes. Las repetidas se cuentan al final.
        const BATCH_SIZE = 5000;
        let batch = new Map<string, CensusRecord>();
        const flush = async () => {
            await this.censusRecordsRepository.upsert([...batch.values()], ['cedula']);
            await this.jobs.progress(CENSO_JOB, progress);
            batch = new Map();
        };

        for (const record of readDbfRecords(CENSO_PATH)) {
            const cedula = String(record.CENCED ?? '').trim();
            if (!cedula) continue;
            if (affiliateCedulas && !affiliateCedulas.has(cedula)) continue;

            batch.set(cedula, {
                cedula,
                depCode: this.normalizeCode(record.CENDEP, 2),
                munCode: this.normalizeCode(record.CENMUN, 3),
                zonCode: this.normalizeCode(record.CENZON, 2),
                pueCode: this.normalizeCode(record.CENPUE, 2),
                mesa: record.CENMESA != null ? String(record.CENMESA) : null,
                importRunId: runId,
            } as CensusRecord);
            progress.imported += 1;

            if (batch.size >= BATCH_SIZE) await flush();
        }
        if (batch.size > 0) await flush();

        // Lo que se leyó menos lo que quedó guardado de esta corrida: las repetidas
        const stored = await this.censusRecordsRepository.count({ where: { importRunId: runId } });
        progress.duplicates = Math.max(0, progress.imported - stored);
        await this.jobs.progress(CENSO_JOB, progress);

        const { affected } = await this.censusRecordsRepository
            .createQueryBuilder()
            .delete()
            .where('"importRunId" != :runId', { runId })
            .execute();
        console.warn(
            `Censo: importación completa — ${progress.imported} registros (${progress.duplicates} cédulas repetidas: se tomó la última), ${affected ?? 0} de una corrida anterior eliminados.`,
        );
    }

    // Antes el frontend pedía TODOS los afiliados solo para contar cuántos
    // faltan por cruzar — con miles de afiliados eso tardaba segundos y hacía
    // ver el contador "atrasado". Dos COUNT son casi instantáneos.
    async getCrossStats(): Promise<{ total: number; pending: number }> {
        const notCrossed: CrossStatus = 'not_crossed';
        const [total, pending] = await Promise.all([
            this.affiliatesRepository.count(),
            this.affiliatesRepository.count({ where: { crossStatus: notCrossed } }),
        ]);
        return { total, pending };
    }

    // GET /census/extra-records/count — cuántos registros "a mano" hay guardados
    async getExtraRecordsCount(): Promise<{ count: number }> {
        return { count: await this.extraRecordsRepository.count() };
    }

    // Recién subidos al disco: se guardan también en Amazon, para que no se
    // pierdan cuando Railway despliega una versión nueva. Si Amazon falla, el
    // archivo sirve igual hasta el próximo despliegue — se avisa en pantalla.
    async saveUploadedFiles(files: { censo: boolean; divipol: boolean }): Promise<{ savedInCloud: boolean; cloudError?: string }> {
        try {
            const saved = [
                files.divipol && (await saveCensusFile(DIVIPOL_PATH)),
                files.censo && (await saveCensusFile(CENSO_PATH)),
            ];
            return { savedInCloud: saved.some(Boolean) };
        } catch (err) {
            console.warn('Censo: no se pudo guardar en Amazon:', safeError(err));
            return { savedInCloud: false, cloudError: (err as Error).message };
        }
    }

    // divipol.DBF con la cabecera revisada antes (un archivo alterado dejaba al lector trabajando sin parar o sin
    // memoria; hallazgo n.º 87)
    private async readDivipol() {
        try {
            checkDbfFile(DIVIPOL_PATH);
        } catch (err) {
            if (err instanceof DbfDamagedError) throw new BadRequestException(`divipol.DBF: ${err.message}`);
            throw err;
        }
        return (await DBFFile.open(DIVIPOL_PATH)).readRecords();
    }

    private normalizeCode(value: any, width: number): string {
        const num = parseInt(String(value ?? '0'), 10);
        return String(isNaN(num) ? 0 : num).padStart(width, '0');
    }

    // Igual que normalizeCode de arriba: `value: any` a propósito, para poder
    // leer campos de un registro .dbf (siempre vienen tipados como `unknown`)
    // sin que el linter se queje de un String(objeto) que en la práctica nunca pasa.
    private dbfText(value: any): string | null {
        if (value === null || value === undefined) return null;
        return String(value);
    }

    // skipVoterCounts: el cruce automático de una campaña Edil (después de cada
    // carga) no recalcula los votantes por puesto — eso es del censo, igual
    // para todas, y ya lo deja hecho el cruce completo.
    // Un cruce a la vez por campaña (n.º 61): el Admin con «Cruzar» (dos clics o dos pestañas), el Super Admin al
    // prender el censo o al cruzar, y el cruce solo de la Edil. El segundo recibe 409 y el de la Edil espera
    // (crossDone) y vuelve a cruzar. Es de este proceso: EVE corre en un solo servidor.
    private readonly crossing = new Map<number, Promise<unknown>>();

    async crossAffiliates(options: { skipVoterCounts?: boolean } = {}): Promise<{ total: number; found: number; notFound: number; extraApplied: number }> {
        const campaignId = tenantStorage.getStore()?.campaignId;
        if (campaignId === undefined) return this.runCross(options);
        if (this.crossing.has(campaignId)) throw new ConflictException(CROSS_BUSY_MESSAGE);
        const run = this.runCross(options);
        this.crossing.set(campaignId, run);
        try {
            return await run;
        } finally {
            this.crossing.delete(campaignId);
        }
    }

    // Cuando termina (bien o mal) el cruce que va en esa campaña; enseguida si no hay ninguno
    async crossDone(campaignId: number): Promise<void> {
        await this.crossing.get(campaignId)?.catch(() => undefined);
    }

    private async runCross(options: { skipVoterCounts?: boolean }): Promise<{ total: number; found: number; notFound: number; extraApplied: number }> {
        await this.assertCensusOn();
        if (!(await ensureCensusFile(DIVIPOL_PATH))) {
            throw new BadRequestException('Falta el archivo divipol.DBF. Súbelo primero.');
        }
        const censoRecordsCount = await this.censusRecordsRepository.count();
        if (censoRecordsCount === 0) {
            throw new BadRequestException('No hay censo importado en la base de datos. Sube Censo.DBF desde el panel del Super Admin.');
        }

        // ---- Paso 1: armar el índice de puestos de votación (divipol.dbf) ----
        const divipolRecords = await this.readDivipol();

        const divipolIndex = new Map<string, any>();
        for (const record of divipolRecords) {
            const key = [
                this.normalizeCode(record.DIVDEP, 2),
                this.normalizeCode(record.DIVMUN, 3),
                this.normalizeCode(record.DIVZON, 2),
                this.normalizeCode(record.DIVPUE, 2),
            ].join('-');

            divipolIndex.set(key, {
                departmentName: record.DIVNOMDEP,
                municipalityName: record.DIVNOMMUN,
                placeName: record.DIVNOMPUE,
                address: record.DIVDIRPUE,
                localityName: record.DIVNOMLOC,
            });
        }

        // ---- Paso 3: traer SOLO las cédulas de los afiliados (consulta liviana,
        // no traemos toda la fila de cada uno, solo lo necesario para cruzar) ----
        const affiliateRows = await this.affiliatesRepository
            .createQueryBuilder('a')
            .select('a.personCedula', 'personCedula')
            .getRawMany();

        // ---- Paso 2: armar el índice del censo — YA NO se abre censo.dbf aquí
        // (con ~2 millones de filas, cargarlas todas en memoria de Node revienta
        // la RAM del servidor). census_records vive en Postgres (ver
        // startCensoImport/importCensoToDb más arriba),
        // así que solo se traen las filas de LOS AFILIADOS (miles, no millones) —
        // el conteo total por puesto (para el % de cobertura del mapa) lo calcula
        // Postgres solo, con un GROUP BY, sin traer ni una fila cruda a Node. ----
        const affiliateCedulas: string[] = affiliateRows.map((r) => r.personCedula);
        // Por partes: una campaña puede tener más afiliados de los que caben en una consulta (ver in-parts.ts)
        const censoRows = await findInParts(affiliateCedulas, (part) => this.censusRecordsRepository.findBy({ cedula: In(part) }));
        const censoIndex = new Map(censoRows.map((r) => [r.cedula, r]));

        const voterCountRows: Array<{ depCode: string; munCode: string; zonCode: string; pueCode: string; cnt: string }> = options.skipVoterCounts
            ? []
            : await this.censusRecordsRepository.manager.query(
                `SELECT "depCode", "munCode", "zonCode", "pueCode", COUNT(*)::text AS cnt
                 FROM census_records
                 GROUP BY "depCode", "munCode", "zonCode", "pueCode"`,
            );
        const votersByDivipolKey = new Map(voterCountRows.map((r) => [[r.depCode, r.munCode, r.zonCode, r.pueCode].join('-'), Number(r.cnt)]));

        // Catálogo de puestos ya geocodificados, para enlazar cada afiliado con su
        // voting_places al mismo tiempo que se cruza — antes esto lo hacía aparte
        // npm run import:puestos, y si alguien volvía a cruzar sin recordar correrlo
        // el mapa se quedaba desactualizado (todos "sin censo"). Ahora es automático.
        const catalog: PlaceCatalogEntry[] = await this.votingPlacesRepository
            .createQueryBuilder('vp')
            .select(['vp.key AS key', 'vp.municipality AS municipality', 'vp.name AS name'])
            .getRawMany();

        // Registros extra subidos a mano (ver CensusExtraRecord) — se aplican
        // más abajo, DESPUÉS del cruce oficial, y siempre ganan sobre él.
        const extraRecords = await this.extraRecordsRepository.find();

        let found = 0;
        let notFound = 0;

        // ---- Paso 4: calcular el resultado del cruce de CADA afiliado EN MEMORIA
        // (rapidísimo, sin ir a la base todavía) ----
        const results: CrossResult[] = affiliateRows.map(({ personCedula }) => {
            const censoEntry = censoIndex.get(personCedula);

            if (!censoEntry) {
                notFound++;
                return { cedula: personCedula, status: 'not_found', dept: null, muni: null, zone: null, loc: null, place: null, addr: null, table: null, key: null };
            }

            const divipolKey = [censoEntry.depCode, censoEntry.munCode, censoEntry.zonCode, censoEntry.pueCode].join('-');
            const puesto = divipolIndex.get(divipolKey);

            found++;
            if (puesto) {
                return {
                    cedula: personCedula,
                    status: 'found',
                    dept: puesto.departmentName,
                    muni: puesto.municipalityName,
                    zone: censoEntry.zonCode,
                    loc: puesto.localityName,
                    place: puesto.placeName,
                    addr: puesto.address,
                    table: String(censoEntry.mesa ?? ''),
                    key: matchPlaceKey(catalog, puesto.municipalityName, puesto.placeName),
                };
            }

            // La cédula SÍ está en el censo (censoEntry existe) — la persona está
            // registrada. Que no aparezca en divipol.dbf solo significa que no
            // pudimos resolver el nombre del puesto (código sin match, archivo
            // desactualizado, etc.), no que la persona no esté en el censo. Antes
            // esto se contaba como "not_found" igual que una cédula inexistente,
            // e inflaba el conteo de "no encontrados" frente a Elector (que sí
            // los cuenta como válidos aunque queden "por verificar" el puesto).
            return {
                cedula: personCedula,
                status: 'found',
                dept: null,
                muni: null,
                zone: censoEntry.zonCode,
                loc: null,
                place: null,
                addr: null,
                table: String(censoEntry.mesa ?? ''),
                key: null,
            };
        });

        // ---- Paso 4.2: aplicar los registros "extra" subidos a mano (Excel,
        // ver CensusExtraRecord) por encima del cruce oficial de arriba — si la
        // cédula tiene un registro extra, ese manda sobre lo que haya salido
        // del censo.dbf/divipol.dbf: si no estaba, queda encontrado con ese
        // puesto; si ya estaba, se lo reemplaza (tal como lo pidió Jorge). La
        // localidad se resuelve fresca contra el divipol.dbf ya cargado arriba
        // (por nombre de municipio+puesto) — sin guardarla en el registro
        // extra, para que si más adelante subes un divipol.dbf más completo,
        // el próximo cruce la aproveche solo.
        let extraApplied = 0;
        if (extraRecords.length > 0) {
            // Localidad Y zona salen de divipol.dbf por nombre — el registro a
            // mano no trae zona, y dejar la del censo oficial (de OTRO puesto,
            // el viejo) mezclaba datos de dos puestos distintos en el afiliado.
            const divipolByName = new Map<string, { loc: string | null; zone: string }>();
            for (const record of divipolRecords) {
                const key = `${normalizePlaceText(this.dbfText(record.DIVNOMMUN))}|${normalizePlaceText(this.dbfText(record.DIVNOMPUE))}`;
                if (!divipolByName.has(key)) {
                    divipolByName.set(key, { loc: this.dbfText(record.DIVNOMLOC), zone: this.normalizeCode(record.DIVZON, 2) });
                }
            }

            const extraIndex = new Map(extraRecords.map((r) => [r.cedula, r]));
            for (const r of results) {
                const extra = extraIndex.get(r.cedula);
                if (!extra) continue;

                if (r.status === 'not_found') {
                    notFound--;
                    found++;
                }
                const divipolMatch = divipolByName.get(`${normalizePlaceText(extra.municipalityName)}|${normalizePlaceText(extra.placeName)}`);
                r.status = 'found';
                r.dept = extra.departmentName;
                r.muni = extra.municipalityName;
                r.place = extra.placeName;
                r.addr = extra.address;
                r.table = extra.mesa;
                r.loc = divipolMatch?.loc ?? null;
                r.zone = divipolMatch?.zone ?? null;
                r.key = matchPlaceKey(catalog, extra.municipalityName, extra.placeName);
                extraApplied++;
            }
        }

        // Los puestos "derivados" (fuera del catálogo geocodificado, ver place-match.ts)
        // hay que crearlos en voting_places ANTES de enlazar — si no, la llave foránea
        // de affiliates.votingPlaceKey rechazaría el UPDATE. Quedan sin lat/lng hasta
        // que se geocodifiquen (aparecen en el mapa como "sin coordenadas", no "sin censo").
        const inCatalog = new Set(catalog.map((p) => `${normalizePlaceText(p.municipality)}|${normalizePlaceText(p.name)}`));
        const newPlaces = new Map<string, { key: string; municipality: string | null; name: string | null }>();
        for (const r of results) {
            if (!r.key || !isDerivedKey(r.key)) continue;
            if (inCatalog.has(`${normalizePlaceText(r.muni)}|${normalizePlaceText(r.place)}`)) continue;
            if (!newPlaces.has(r.key)) newPlaces.set(r.key, { key: r.key, municipality: r.muni, name: r.place });
        }
        if (newPlaces.size > 0) {
            const rows = [...newPlaces.values()];
            const placeValues: any[] = [];
            const placePlaceholders = rows.map((p, i) => {
                placeValues.push(p.key, p.municipality, p.name);
                return `($${i * 3 + 1}, 'derived', $${i * 3 + 2}, $${i * 3 + 3})`;
            });
            await this.votingPlacesRepository.manager.query(
                `INSERT INTO voting_places (key, source, municipality, name)
                 VALUES ${placePlaceholders.join(', ')}
                 ON CONFLICT (key) DO NOTHING`,
                placeValues,
            );
        }

        // ---- Paso 4.5: total de votantes del censo por puesto (para el % de
        // cobertura del mapa — afiliados nuestros / votantes totales ahí) — se
        // resuelve cada puesto de divipol.dbf contra el mismo catálogo de arriba,
        // y se guarda en los voting_places que ya existan (recién creados o del
        // catálogo geocodificado; no crea puestos nuevos solo por esto). ----
        const voterCountsByPlaceKey = new Map<string, number>();
        for (const [divipolKey, puesto] of divipolIndex.entries()) {
            const voters = votersByDivipolKey.get(divipolKey);
            if (!voters) continue;
            const placeKey = matchPlaceKey(catalog, puesto.municipalityName, puesto.placeName);
            if (!placeKey) continue;
            voterCountsByPlaceKey.set(placeKey, (voterCountsByPlaceKey.get(placeKey) ?? 0) + voters);
        }
        if (voterCountsByPlaceKey.size > 0 && !options.skipVoterCounts) {
            const rows = [...voterCountsByPlaceKey.entries()];
            const voterValues: any[] = [];
            const voterPlaceholders = rows.map(([key, count], i) => {
                voterValues.push(key, count);
                return `($${i * 2 + 1}, $${i * 2 + 2}::int)`;
            });
            await this.votingPlacesRepository.manager.query(
                `UPDATE voting_places vp SET "registeredVoters" = v.count
                 FROM (VALUES ${voterPlaceholders.join(', ')}) AS v(key, count)
                 WHERE vp.key = v.key`,
                voterValues,
            );
        }

        // ---- Paso 5: guardar en LOTES con SQL directo — esto es lo que antes
        // hacía un afiliado a la vez (miles de viajes a la base) y ahora hace
        // solo un puñado de consultas en total ----
        for (let i = 0; i < results.length; i += BATCH_SIZE) {
            const batch = results.slice(i, i + BATCH_SIZE);
            await this.saveBatch(batch);
        }

        // Solo los que de verdad cayeron sobre un afiliado — un registro a mano
        // de alguien que (todavía) no es afiliado queda guardado pero no se aplica.
        return { total: affiliateRows.length, found, notFound, extraApplied };
    }

    private async saveBatch(batch: CrossResult[]): Promise<void> {
        const values: any[] = [];
        // Si mientras cruza le quitan el censo a la campaña (punto 67), los lotes que faltan ya no
        // guardan nada: cada uno revisa en la base, en ese momento, que la campaña lo tenga.
        const campaignId = tenantStorage.getStore()?.campaignId;
        const placeholders = batch.map((u, i) => {
            const b = i * 10;
            values.push(u.cedula, u.dept, u.muni, u.zone, u.loc, u.place, u.addr, u.table, u.status, u.key);
            return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10})`;
        });

        await this.affiliatesRepository.manager.query(
            `UPDATE affiliates a SET
                "votingDepartment" = v.dept,
                "votingMunicipality" = v.muni,
                "votingZone" = v.zone,
                "votingLocality" = v.loc,
                "votingPlace" = v.place,
                "votingAddress" = v.addr,
                "votingTable" = v.tbl,
                "crossStatus" = v.status,
                "crossedAt" = NOW(),
                "votingPlaceKey" = v.key
             FROM (VALUES ${placeholders.join(', ')}) AS v(cedula, dept, muni, zone, loc, place, addr, tbl, status, key)
             WHERE a."personCedula" = v.cedula${campaignId === undefined ? '' : ` AND ${censusOnSql(`$${values.length + 1}`)}`}`,
            campaignId === undefined ? values : [...values, campaignId],
        );
    }

    // Sube (o actualiza, si la cédula ya tenía uno) registros de censo "a
    // mano" — ver CensusExtraRecord. No cruza a los afiliados de una vez; solo
    // guarda los registros para que el próximo "Cruzar Censo" los aplique.
    async uploadExtraRecords(rows: RawExtraRecordRow[]): Promise<{ results: ExtraRecordUploadResult[]; saved: number; resolvedLocalities: number }> {
        const divipolByName = (await ensureCensusFile(DIVIPOL_PATH)) ? await this.buildDivipolLocalityIndex() : new Map<string, string | null>();

        const results: ExtraRecordUploadResult[] = [];
        const validRows: Pick<CensusExtraRecord, 'cedula' | 'departmentName' | 'municipalityName' | 'placeName' | 'address' | 'mesa'>[] = [];

        for (const row of rows) {
            const cedula = String(row.cedula ?? '').trim();
            const departmentName = String(row.departmentName ?? '').trim();
            const municipalityName = String(row.municipalityName ?? '').trim();
            const placeName = String(row.placeName ?? '').trim();

            if (!cedula || !departmentName || !municipalityName || !placeName) {
                results.push({
                    cedula: cedula || null,
                    success: false,
                    message: 'Faltan datos obligatorios (cédula, departamento, municipio o puesto)',
                });
                continue;
            }

            const localityResolved = divipolByName.has(`${normalizePlaceText(municipalityName)}|${normalizePlaceText(placeName)}`);
            results.push({ cedula, success: true, localityResolved });
            validRows.push({
                cedula,
                departmentName,
                municipalityName,
                placeName,
                address: row.address ? String(row.address).trim() : null,
                mesa: row.mesa !== undefined && row.mesa !== null && String(row.mesa).trim() !== '' ? String(row.mesa).trim() : null,
            });
        }

        // Una cédula repetida en el archivo: se queda la ÚLTIMA (dos veces en un
        // mismo upsert, Postgres rechaza todo). Y por partes, que todo el archivo
        // de una vez pasa del tope de la base (ver in-parts.ts).
        const unique = [...new Map(validRows.map((row) => [row.cedula, row])).values()];
        for (const part of inParts(unique, ROWS_PER_INSERT)) {
            await this.extraRecordsRepository.upsert(part, ['cedula']);
        }

        return {
            results,
            saved: unique.length,
            resolvedLocalities: results.filter((r) => r.localityResolved).length,
        };
    }

    // Municipio+puesto (normalizados) -> localidad, según divipol.dbf — usado
    // solo para avisar en el momento de subir el Excel qué tan buena va a
    // quedar la localidad; crossAffiliates() resuelve la suya de nuevo con el
    // divipol.dbf que esté cargado EN ESE MOMENTO (puede ser otro más nuevo).
    private async buildDivipolLocalityIndex(): Promise<Map<string, string | null>> {
        const divipolRecords = await this.readDivipol();
        const index = new Map<string, string | null>();
        for (const record of divipolRecords) {
            const key = `${normalizePlaceText(this.dbfText(record.DIVNOMMUN))}|${normalizePlaceText(this.dbfText(record.DIVNOMPUE))}`;
            if (!index.has(key)) index.set(key, this.dbfText(record.DIVNOMLOC));
        }
        return index;
    }
}

export interface RawExtraRecordRow {
    cedula: string;
    departmentName: string;
    municipalityName: string;
    placeName: string;
    address?: string | null;
    mesa?: string | null;
}

export interface ExtraRecordUploadResult {
    cedula: string | null;
    success: boolean;
    message?: string;
    localityResolved?: boolean;
}