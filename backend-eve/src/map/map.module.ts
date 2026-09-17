import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MapController } from './map.controller.js';
import { MapService } from './map.service.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { CensoRecord } from '../censo/censo-record.entity.js';
import { VotingPlace } from '../censo/voting-place.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Affiliate, Leader, CensoRecord, VotingPlace]), AuthModule],
  controllers: [MapController],
  providers: [MapService],
})
export class MapModule {}
