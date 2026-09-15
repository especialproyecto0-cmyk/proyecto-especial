import { Controller, Get, Post, Patch, Body, Param, UseInterceptors, UploadedFile, UseGuards } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { AffiliatesService } from './affiliates.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

@Controller('affiliates')
@UseGuards(JwtAuthGuard, RolesGuard) // aplica a TODAS las rutas de este controller
export class AffiliatesController {
    constructor(private readonly affiliatesService: AffiliatesService) { }

    @Get()
    @Roles('admin', 'coordinator') // solo estos roles pueden ver TODOS los afiliados
    findAll() {
        return this.affiliatesService.findAll();
    }

    @Get('by-leader/:leaderCedula')
    // sin @Roles(...): cualquier usuario logueado puede llamarla (falta afinar
    // que un Líder solo pueda pedir SU propia cédula, lo vemos después)
    findByLeader(@Param('leaderCedula') leaderCedula: string) {
        return this.affiliatesService.findByLeader(leaderCedula);
    }

    @Post()
    @Roles('admin')
    create(@Body() data: any) {
        return this.affiliatesService.create(data);
    }

    @Patch(':cedula/verify')
    @Roles('leader', 'admin')
    @UseInterceptors(
        FileInterceptor('photo', {
            storage: diskStorage({
                destination: join(__dirname, '..', '..', 'uploads', 'photos'),
                filename: (req, file, callback) => {
                    const suffix = Date.now();
                    const cedula = req.params.cedula;
                    callback(null, `affiliate-${cedula}-${suffix}${extname(file.originalname)}`);
                },
            }),
        }),
    )
    verify(@Param('cedula') cedula: string, @UploadedFile() file: Express.Multer.File) {
        const photoPath = `/uploads/photos/${file.filename}`;
        return this.affiliatesService.verify(cedula, photoPath);
    }
}