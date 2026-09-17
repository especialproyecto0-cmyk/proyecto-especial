import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CensoController } from './censo.controller.js';
import { CensoService } from './censo.service.js';
import { CensoRecord } from './censo-record.entity.js';
import { VotingPlace } from './voting-place.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([CensoRecord, VotingPlace, Affiliate]), AuthModule],
  controllers: [CensoController],
  providers: [CensoService],
  exports: [CensoService],
})
export class CensoModule {}
