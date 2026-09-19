import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DBFFile } from 'dbffile';
import { existsSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { matchPlaceKey, normalizePlaceText, isDerivedKey, PlaceCatalogEntry } from '../voting-places/place-match.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const CENSUS_DIR = join(__dirname, '..', '..', 'uploads', 'census');
const CENSO_PATH = join(CENSUS_DIR, 'censo.dbf');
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

@Injectable()
export class CensusService {
    constructor(
        @InjectRepository(Affiliate)
        private readonly affiliatesRepository: Repository<Affiliate>,
        @InjectRepository(VotingPlace)
        private readonly votingPlacesRepository: Repository<VotingPlace>,
    ) { }

    getStatus() {
        return {
            censo: this.fileInfo(CENSO_PATH),
            divipol: this.fileInfo(DIVIPOL_PATH),
        };
    }

    private fileInfo(path: string) {
        if (!existsSync(path)) return { exists: false };
        const stats = statSync(path);
        return { exists: true, size: stats.size, updatedAt: stats.mtime };
    }

    private normalizeCode(value: any, width: number): string {
        const num = parseInt(String(value ?? '0'), 10);
        return String(isNaN(num) ? 0 : num).padStart(width, '0');
    }

    async crossAffiliates(): Promise<{ total: number; found: number; notFound: number }> {
        if (!existsSync(CENSO_PATH) || !existsSync(DIVIPOL_PATH)) {
            throw new BadRequestException('Faltan los archivos de censo. Súbelos primero.');
        }

        // ---- Paso 1: armar el índice de puestos de votación (divipol.dbf) ----
        const divipolFile = await DBFFile.open(DIVIPOL_PATH);
        const divipolRecords = await divipolFile.readRecords();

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

        // ---- Paso 2: armar el índice del censo (censo.dbf) ----
        const censoFile = await DBFFile.open(CENSO_PATH);
        const censoRecords = await censoFile.readRecords();

        const censoIndex = new Map<string, any>();
        for (const record of censoRecords) {
            const cedula = String(record.CENCED ?? '').trim();
            if (!cedula) continue;

            censoIndex.set(cedula, {
                depCode: this.normalizeCode(record.CENDEP, 2),
                munCode: this.normalizeCode(record.CENMUN, 3),
                zonCode: this.normalizeCode(record.CENZON, 2),
                pueCode: this.normalizeCode(record.CENPUE, 2),
                mesa: record.CENMESA,
            });
        }

        // ---- Paso 3: traer SOLO las cédulas de los afiliados (consulta liviana,
        // no traemos toda la fila de cada uno, solo lo necesario para cruzar) ----
        const affiliateRows = await this.affiliatesRepository
            .createQueryBuilder('a')
            .select('a.personCedula', 'personCedula')
            .getRawMany();

        // Catálogo de puestos ya geocodificados, para enlazar cada afiliado con su
        // voting_places al mismo tiempo que se cruza — antes esto lo hacía aparte
        // npm run import:puestos, y si alguien volvía a cruzar sin recordar correrlo
        // el mapa se quedaba desactualizado (todos "sin censo"). Ahora es automático.
        const catalog: PlaceCatalogEntry[] = await this.votingPlacesRepository
            .createQueryBuilder('vp')
            .select(['vp.key AS key', 'vp.municipality AS municipality', 'vp.name AS name'])
            .getRawMany();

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

        // ---- Paso 5: guardar en LOTES con SQL directo — esto es lo que antes
        // hacía un afiliado a la vez (miles de viajes a la base) y ahora hace
        // solo un puñado de consultas en total ----
        for (let i = 0; i < results.length; i += BATCH_SIZE) {
            const batch = results.slice(i, i + BATCH_SIZE);
            await this.saveBatch(batch);
        }

        return { total: affiliateRows.length, found, notFound };
    }

    private async saveBatch(batch: CrossResult[]): Promise<void> {
        const values: any[] = [];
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
             WHERE a."personCedula" = v.cedula`,
            values,
        );
    }
}