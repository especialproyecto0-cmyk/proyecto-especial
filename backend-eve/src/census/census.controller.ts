import { Controller, Get, Post, UseGuards, UseInterceptors, UploadedFiles, UploadedFile, Body, BadRequestException } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { existsSync, mkdirSync, renameSync, rmSync } from 'fs';
import { checkDbfFile, DbfDamagedError } from '../scripts/dbf.js';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { CensusService } from './census.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { parseExcelSheet } from '../shared/parse-excel-sheet.util.js';
import { UploadFile } from '../shared/upload-file.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const CENSUS_DIR = join(__dirname, '..', '..', 'uploads', 'census');
// Lo que va llegando, antes de revisarlo
const ARRIVING = '.llegando';
if (!existsSync(CENSUS_DIR)) {
    mkdirSync(CENSUS_DIR, { recursive: true });
}

// El censo es UNO solo para todas las campañas (schema public): subirlo,
// reimportarlo y cargar registros a mano es solo del Super Admin — si el admin
// de una campaña pudiera, se lo cambiaría a todas. Cada campaña Concejal sí
// puede cruzar SUS afiliados contra él (Cruzar) y ver su estado.
@Controller('census')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CensusController {
    constructor(private readonly censusService: CensusService) { }

    // Lo que usa el Admin: si el Super Admin le quitó el censo a su campaña (punto 67), no
    // (assertCensusOn; el Super Admin, sin campaña en su pedido, pasa)
    @Get('status')
    @Roles('admin', 'superadmin')
    async getStatus() {
        await this.censusService.assertCensusOn();
        return this.censusService.getStatus();
    }

    // GET /census/cross-stats — solo los conteos (total, pendientes por cruzar),
    // para el chip "X sin cruzar" del panel — no manda los afiliados completos.
    @Get('cross-stats')
    @Roles('admin')
    async getCrossStats() {
        await this.censusService.assertCensusOn();
        return this.censusService.getCrossStats();
    }

    // POST /census/upload   (form-data, campos "censoFile" y "divipolFile")
    // Siempre se guardan con el MISMO nombre, así "Cruzar" siempre usa la versión más reciente
    @Post('upload')
    @Roles('superadmin')
    @UseInterceptors(
        FileFieldsInterceptor(
            [
                { name: 'censoFile', maxCount: 1 },
                { name: 'divipolFile', maxCount: 1 },
            ],
            {
                storage: diskStorage({
                    destination: CENSUS_DIR,
                    filename: (req, file, callback) => {
                        // Nombre fijo según el campo, sin importar cómo se llame el archivo original. Llega con
                        // otro nombre y pasa al de siempre solo si está bien (ver uploadFiles): uno dañado no borra
                        // el que ya estaba
                        const fixedName = file.fieldname === 'censoFile' ? 'censo.dbf' : 'divipol.dbf';
                        callback(null, `${fixedName}${ARRIVING}`);
                    },
                }),
            },
        ),
    )
    async uploadFiles(@UploadedFiles() files: { censoFile?: any[]; divipolFile?: any[] }) {
        if (!files.censoFile && !files.divipolFile) {
            throw new BadRequestException('No se recibió ningún archivo');
        }
        // La cabecera de cada uno, contra su tamaño real (n.º 87). Si uno está dañado no se guarda ninguno
        const arrived = [
            files.censoFile && { label: 'Censo.DBF', name: 'censo.dbf' },
            files.divipolFile && { label: 'divipol.DBF', name: 'divipol.dbf' },
        ].filter(Boolean) as Array<{ label: string; name: string }>;
        for (const f of arrived) {
            try {
                checkDbfFile(join(CENSUS_DIR, `${f.name}${ARRIVING}`));
            } catch (err) {
                for (const g of arrived) rmSync(join(CENSUS_DIR, `${g.name}${ARRIVING}`), { force: true });
                if (err instanceof DbfDamagedError) throw new BadRequestException(`${f.label}: ${err.message} No se guardó ningún archivo.`);
                throw err;
            }
        }
        for (const f of arrived) renameSync(join(CENSUS_DIR, `${f.name}${ARRIVING}`), join(CENSUS_DIR, f.name));
        // Del disco se copian a Amazon (el disco de Railway se borra en cada
        // despliegue, ver census-files.ts). Censo.DBF llega a disco
        // (diskStorage, streamed) — de ahí la importación a census_records
        // corre en segundo plano, en lotes (ver CensusService.startCensoImport).
        // El panel consulta el progreso con GET /census/censo-import-status.
        const cloud = await this.censusService.saveUploadedFiles({ censo: !!files.censoFile, divipol: !!files.divipolFile });
        if (files.censoFile) {
            await this.censusService.startCensoImport();
        }
        return {
            censoUploaded: !!files.censoFile,
            divipolUploaded: !!files.divipolFile,
            ...cloud,
        };
    }

    // GET /census/censo-import-status — progreso de la importación de
    // censo.dbf a la base de datos (arrancada al subir el archivo o al reimportar).
    @Get('censo-import-status')
    @Roles('admin', 'superadmin')
    async getCensoImportStatus() {
        await this.censusService.assertCensusOn();
        return this.censusService.getCensoImportStatus();
    }

    // POST /census/censo-reimport — repite la importación a census_records
    // usando el censo.dbf que YA está guardado (disco o Amazon), sin volver a
    // seleccionarlo y subirlo. Hace falta porque la importación filtra solo
    // las cédulas que son afiliados EN ESE MOMENTO — un afiliado agregado
    // después no queda en census_records hasta que se reimporte.
    @Post('censo-reimport')
    @Roles('superadmin')
    async reimportCenso() {
        const { started } = await this.censusService.startCensoImport();
        if (!started && !existsSync(join(CENSUS_DIR, 'censo.dbf'))) {
            throw new BadRequestException('No hay ningún Censo.DBF subido todavía.');
        }
        return { started };
    }

    // POST /census/cross — cruza TODOS los afiliados contra los archivos ya subidos
    @Post('cross')
    @Roles('admin')
    crossAffiliates() {
        return this.censusService.crossAffiliates();
    }

    // GET /census/extra-records/count — para mostrar cuántos registros "a
    // mano" hay guardados en el panel de Censo Electoral
    @Get('extra-records/count')
    @Roles('admin', 'superadmin')
    async getExtraRecordsCount() {
        await this.censusService.assertCensusOn();
        return this.censusService.getExtraRecordsCount();
    }

    // POST /census/extra-records/upload   (form-data, campo "file") — Excel con
    // cédulas que el censo oficial no trae o trae desactualizadas: CEDULA,
    // DEPARTAMENTO, MUNICIPIO, PUESTO, DIRECCION, MESA. Solo los guarda; el
    // próximo "Cruzar Censo" es el que los aplica sobre los afiliados.
    @Post('extra-records/upload')
    @Roles('superadmin')
    @UseInterceptors(UploadFile())
    async uploadExtraRecords(@UploadedFile() file: Express.Multer.File, @Body('sheetName') sheetName?: string) {
        if (!file) {
            throw new BadRequestException('No se recibió ningún archivo');
        }

        const normalizedRows = await parseExcelSheet(file, sheetName);
        const rows = normalizedRows.map((row) => ({
            cedula: String(row['CEDULA'] ?? row['CC'] ?? '').trim(),
            departmentName: String(row['DEPARTAMENTO'] ?? row['DEPTO'] ?? '').trim(),
            municipalityName: String(row['MUNICIPIO'] ?? row['CIUDAD'] ?? '').trim(),
            placeName: String(row['PUESTO'] ?? row['PUESTO DE VOTACION'] ?? '').trim(),
            address: row['DIRECCION'] ?? row['DIRECCION PUESTO'] ?? null,
            mesa: row['MESA'] ?? null,
        }));

        return this.censusService.uploadExtraRecords(rows);
    }
}