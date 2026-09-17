import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DBFFile } from 'dbffile';
import { existsSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { Affiliate } from '../affiliates/affiliate.entity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Los 2 archivos siempre viven en la misma ruta fija — cuando el Admin sube uno nuevo,
// se sobreescribe el anterior, así "Cruzar Censo" siempre lee la versión más reciente
const CENSUS_DIR = join(__dirname, '..', '..', 'uploads', 'census');
const CENSO_PATH = join(CENSUS_DIR, 'censo.dbf');
const DIVIPOL_PATH = join(CENSUS_DIR, 'divipol.dbf');

@Injectable()
export class CensusService {
    constructor(
        @InjectRepository(Affiliate)
        private readonly affiliatesRepository: Repository<Affiliate>,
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

    // Normaliza un código (venga como número o como texto con ceros a la izquierda)
    // a un ancho fijo de dígitos, para poder comparar Censo.DBF (números) contra
    // divipol.DBF (texto con ceros) de forma consistente
    private normalizeCode(value: any, width: number): string {
        const num = parseInt(String(value ?? '0'), 10);
        return String(isNaN(num) ? 0 : num).padStart(width, '0');
    }

    async crossAffiliates(): Promise<{ total: number; found: number; notFound: number }> {
        if (!existsSync(CENSO_PATH) || !existsSync(DIVIPOL_PATH)) {
            throw new BadRequestException('Faltan los archivos de censo. Súbelos primero.');
        }

        // ---- Paso 1: armar el índice de puestos de votación (divipol.dbf) ----
        // Llave: Departamento-Municipio-Zona-Puesto -> nombre, dirección y localidad del puesto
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
                localityName: record.DIVNOMLOC, // Localidad
            });
        }

        // ---- Paso 2: armar el índice del censo (censo.dbf) ----
        // Llave: cédula -> a qué puesto/mesa/zona le corresponde votar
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

        // ---- Paso 3: recorrer TODOS los Afiliados y cruzarlos ----
        const affiliates = await this.affiliatesRepository.find();
        let found = 0;
        let notFound = 0;

        for (const affiliate of affiliates) {
            const censoEntry = censoIndex.get(affiliate.personCedula);

            if (!censoEntry) {
                affiliate.crossStatus = 'not_found';
                notFound++;
            } else {
                const divipolKey = [censoEntry.depCode, censoEntry.munCode, censoEntry.zonCode, censoEntry.pueCode].join('-');
                const puesto = divipolIndex.get(divipolKey);

                if (puesto) {
                    affiliate.votingDepartment = puesto.departmentName;
                    affiliate.votingMunicipality = puesto.municipalityName;
                    affiliate.votingZone = censoEntry.zonCode; // ej. "05" — el número de zona tal cual viene del censo
                    affiliate.votingLocality = puesto.localityName;
                    affiliate.votingPlace = puesto.placeName;
                    affiliate.votingAddress = puesto.address;
                    affiliate.votingTable = String(censoEntry.mesa ?? '');
                    affiliate.crossStatus = 'found';
                    found++;
                } else {
                    // La cédula sí está en el censo, pero no encontramos el puesto correspondiente
                    // en divipol (raro, pero puede pasar si los archivos no son de la misma fecha)
                    affiliate.crossStatus = 'not_found';
                    notFound++;
                }
            }

            affiliate.crossedAt = new Date();
            await this.affiliatesRepository.save(affiliate);
        }

        return { total: affiliates.length, found, notFound };
    }
}