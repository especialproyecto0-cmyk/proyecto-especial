import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransportController } from './transport.controller.js';
import { TransportService } from './transport.service.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Affiliate, Person]), AuthModule],
  controllers: [TransportController],
  providers: [TransportService],
})
export class TransportModule {}
