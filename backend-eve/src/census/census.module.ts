import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AutoCrossService } from './auto-cross.service.js';
import { AutoCrossInterceptor } from './auto-cross.interceptor.js';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { CensusController } from './census.controller.js';
import { CensusService } from './census.service.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { CensusExtraRecord } from './census-extra-record.entity.js';
import { CensusRecord } from './census-record.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
    imports: [TenantDbModule.forFeature([Affiliate, VotingPlace, CensusExtraRecord, CensusRecord]), AuthModule],
    controllers: [CensusController],
    exports: [CensusService, AutoCrossService],
    providers: [CensusService, AutoCrossService, { provide: APP_INTERCEPTOR, useClass: AutoCrossInterceptor }],
})
export class CensusModule { }