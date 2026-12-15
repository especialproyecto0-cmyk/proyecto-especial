import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { Person } from './person.entity.js';
import { AuthModule } from '../auth/auth.module.js';
import { PersonPhotoController } from './person-photo.controller.js';
import { PersonPhotoService } from './person-photo.service.js';

// Las rutas /people (ver todas, ver una y crear con cualquier dato) se quitaron el 15 dic 2026: ninguna pantalla las
// usaba, «crear» guardaba tal cual lo que llegaba (también el camino de la foto, que así podía ser de otra campaña) y
// «ver todas» mandaba la campaña entera de una vez (hallazgos n.º 150 y 151). A las personas se llega por sus módulos
// (afiliados, líderes, coordinadores, buscar).
@Module({
  imports: [TenantDbModule.forFeature([Person]), AuthModule], // registra la entidad Person dentro de este módulo
  controllers: [PersonPhotoController],
  providers: [PersonPhotoService],
  exports: [PersonPhotoService],
})
export class PeopleModule {}
