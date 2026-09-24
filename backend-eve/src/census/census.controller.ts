import { Controller, Get, Post, UseGuards, UseInterceptors, UploadedFiles, BadRequestException } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { CensusService } from './census.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const CENSUS_DIR = join(__dirname, '..', '..', 'uploads', 'census');
if (!existsSync(CENSUS_DIR)) {
    mkdirSync(CENSUS_DIR, { recursive: true });
}

@Controller('census')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CensusController {
    constructor(private readonly censusService: CensusService) { }

    @Get('status')
    @Roles('admin')
    getStatus() {
        return this.censusService.getStatus();
    }

    // GET /census/cross-stats — solo los conteos (total, pendientes por cruzar),
    // para el chip "X sin cruzar" del panel — no manda los afiliados completos.
    @Get('cross-stats')
    @Roles('admin')
    getCrossStats() {
        return this.censusService.getCrossStats();
    }

    // POST /census/upload   (form-data, campos "censoFile" y "divipolFile")
    // Siempre se guardan con el MISMO nombre, así "Cruzar" siempre usa la versión más reciente
    @Post('upload')
    @Roles('admin')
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
                        // Nombre fijo según el campo, sin importar cómo se llame el archivo original
                        const fixedName = file.fieldname === 'censoFile' ? 'censo.dbf' : 'divipol.dbf';
                        callback(null, fixedName);
                    },
                }),
            },
        ),
    )
    uploadFiles(@UploadedFiles() files: { censoFile?: any[]; divipolFile?: any[] }) {
        if (!files.censoFile && !files.divipolFile) {
            throw new BadRequestException('No se recibió ningún archivo');
        }
        return {
            censoUploaded: !!files.censoFile,
            divipolUploaded: !!files.divipolFile,
        };
    }

    // POST /census/cross — cruza TODOS los afiliados contra los archivos ya subidos
    @Post('cross')
    @Roles('admin')
    crossAffiliates() {
        return this.censusService.crossAffiliates();
    }
}