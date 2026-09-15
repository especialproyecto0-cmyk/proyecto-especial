import { Controller, Get, Post, Patch, Body, Param, UseInterceptors, UploadedFile, UseGuards, Req, ForbiddenException } from '@nestjs/common';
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
@UseGuards(JwtAuthGuard, RolesGuard)
export class AffiliatesController {
    constructor(private readonly affiliatesService: AffiliatesService) { }

    @Get()
    @Roles('admin', 'coordinator')
    findAll() {
        return this.affiliatesService.findAll();
    }

    @Get('by-leader/:leaderCedula')
    findByLeader(@Param('leaderCedula') leaderCedula: string, @Req() req: any) {
        const { role, personCedula } = req.user;

        // Un Líder SOLO puede pedir su propia lista. Admin y Coordinador pueden ver cualquiera
        // (más adelante, para Coordinador, se puede afinar a "solo sus propios líderes")
        if (role === 'leader' && personCedula !== leaderCedula) {
            throw new ForbiddenException('No puedes ver los afiliados de otro líder');
        }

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
    async verify(@Param('cedula') cedula: string, @UploadedFile() file: Express.Multer.File, @Req() req: any) {
        const { role, personCedula } = req.user;

        // Si es Líder, verificamos que ese afiliado realmente sea suyo antes de dejarlo subir la foto
        if (role === 'leader') {
            const affiliate = await this.affiliatesService.findOne(cedula);
            if (!affiliate || affiliate.leaderCedula !== personCedula) {
                throw new ForbiddenException('Este afiliado no pertenece a tu lista');
            }
        }

        const photoPath = `/uploads/photos/${file.filename}`;
        return this.affiliatesService.verify(cedula, photoPath);
    }
}