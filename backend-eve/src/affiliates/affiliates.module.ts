import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AffiliatesController } from './affiliates.controller.js';
import { AffiliatesService } from './affiliates.service.js';
import { Affiliate } from './affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { AuthModule } from '../auth/auth.module.js';
import { CensoModule } from '../censo/censo.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Affiliate, Person, Leader]),
    AuthModule, // en vez de PassportModule directo, importamos AuthModule (que ya lo exporta)
    CensoModule, // para cruzar cada afiliado nuevo con el censo
  ],
  controllers: [AffiliatesController],
  providers: [AffiliatesService],
})
export class AffiliatesModule {}