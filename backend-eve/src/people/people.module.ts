import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { PeopleController } from './people.controller.js';
import { PeopleService } from './people.service.js';
import { Person } from './person.entity.js';
import { AuthModule } from '../auth/auth.module.js';
import { PersonPhotoController } from './person-photo.controller.js';
import { PersonPhotoService } from './person-photo.service.js';

@Module({
  imports: [TenantDbModule.forFeature([Person]), AuthModule], // registra la entidad Person dentro de este módulo
  controllers: [PeopleController, PersonPhotoController],
  providers: [PeopleService, PersonPhotoService],
  exports: [PersonPhotoService],
})
export class PeopleModule {}