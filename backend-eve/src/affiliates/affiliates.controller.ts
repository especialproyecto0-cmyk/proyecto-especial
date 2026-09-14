import { Controller, Get, Post, Patch, Body, Param, UseInterceptors, UploadedFile } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { AffiliatesService } from './affiliates.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

@Controller('affiliates')
export class AffiliatesController {
    constructor(private readonly affiliatesService: AffiliatesService) { }

    @Get()
    findAll() {
        return this.affiliatesService.findAll();
    }

    @Get('by-leader/:leaderCedula')
    findByLeader(@Param('leaderCedula') leaderCedula: string) {
        return this.affiliatesService.findByLeader(leaderCedula);
    }

    @Post()
    create(@Body() data: any) {
        return this.affiliatesService.create(data);
    }

    // PATCH /affiliates/:cedula/verify   (form-data, campo "photo")
    @Patch(':cedula/verify')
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