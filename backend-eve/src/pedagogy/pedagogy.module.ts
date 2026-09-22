import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PedagogyController } from './pedagogy.controller.js';
import { PedagogyService } from './pedagogy.service.js';
import { PedagogyNote } from './pedagogy-note.entity.js';
import { PedagogyAssignment } from './pedagogy-assignment.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { User } from '../users/user.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([PedagogyNote, PedagogyAssignment, Leader, User]), AuthModule],
  controllers: [PedagogyController],
  providers: [PedagogyService],
})
export class PedagogyModule {}
