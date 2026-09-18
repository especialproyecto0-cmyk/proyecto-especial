import { Module, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PeopleModule } from './people/people.module.js';
import { GroupsModule } from './groups/groups.module.js';
import { CoordinatorsModule } from './coordinators/coordinators.module.js';
import { LeadersModule } from './leaders/leaders.module.js';
import { AffiliatesModule } from './affiliates/affiliates.module.js';
import { UsersModule } from './users/users.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CensusModule } from './census/census.module.js';
import { SystemModule } from './system/system.module.js';
import { CensoModule } from './censo/censo.module.js';
import { MapModule } from './map/map.module.js';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'sqlite',
      database: 'eve.db',
      autoLoadEntities: true,
      synchronize: true,
    }),
    PeopleModule,
    GroupsModule,
    CoordinatorsModule,
    LeadersModule,
    AffiliatesModule,
    UsersModule,
    AuthModule,
    CensusModule,
    SystemModule,
    CensoModule,
    MapModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  // Se ejecuta una sola vez al arrancar el backend.
  // WAL = las escrituras van a un archivo aparte (eve.db-wal), así las
  // lecturas (GET /affiliates, etc.) no quedan bloqueadas mientras se
  // está guardando una carga masiva grande.
  //
  async onModuleInit() {
    await this.dataSource.query('PRAGMA journal_mode = WAL;');
  }
}