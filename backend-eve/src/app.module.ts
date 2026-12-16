import 'dotenv/config'; // carga el archivo .env ANTES de que se arme el resto del módulo
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PeopleModule } from './people/people.module.js';
import { GroupsModule } from './groups/groups.module.js';
import { ReportFormatsModule } from './report-formats/report-formats.module.js';
import { CoordinatorsModule } from './coordinators/coordinators.module.js';
import { LeadersModule } from './leaders/leaders.module.js';
import { AffiliatesModule } from './affiliates/affiliates.module.js';
import { UsersModule } from './users/users.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CensusModule } from './census/census.module.js';
import { SystemModule } from './system/system.module.js';
import { MapModule } from './map/map.module.js';
import { ExternalCrossModule } from './external-cross/external-cross.module.js';
import { PedagogyModule } from './pedagogy/pedagogy.module.js';
import { AffiliatePedagogyModule } from './affiliate-pedagogy/affiliate-pedagogy.module.js';
import { TransportModule } from './transport/transport.module.js';
import { ActivitiesModule } from './activities/activities.module.js';
import { GoogleMapsModule } from './google-maps/google-maps.module.js';
import { LookupModule } from './lookup/lookup.module.js';
import { CallsModule } from './calls/calls.module.js';
import { TenancyModule } from './tenancy/tenancy.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { BackupsModule } from './backups/backups.module.js';
import { StorageModule } from './storage/storage.module.js';
import { DigitizersModule } from './digitizers/digitizers.module.js';
import { NeighborhoodsModule } from './neighborhoods/neighborhoods.module.js';
import { CitiesModule } from './cities/cities.module.js';
import { GLOBAL_ENTITIES } from './tenancy/entities.js';
import { JobsModule } from './jobs/jobs.module.js';
import { NotebookModule } from './notebook/notebook.module.js';
import { MovementsModule } from './movements/movements.module.js';
import { SensitiveLogModule } from './sensitive-log/sensitive-log.module.js';
import { SecurityCodeModule } from './tenancy/security-code.module.js';
import { databaseSsl } from './shared/database-ssl.js';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      // Esta conexión es la de lo COMPARTIDO entre campañas (schema public):
      // campañas, Super Admin, censo y puestos. Las tablas de cada campaña
      // tienen su propia conexión (ver tenancy/tenancy.service.ts).
      entities: GLOBAL_ENTITIES,
      synchronize: true, // igual que con SQLite: arma/actualiza las tablas solo, según las entidades
      // Railway (y la mayoría de Postgres en la nube) exige conexión SSL, con un certificado que Node no reconoce
      // por defecto: con DATABASE_CA_CERT se revisa; sin él, se confía igual (ver database-ssl.ts, n.º 98)
      ssl: databaseSsl(),
      // Sube el número de conexiones simultáneas que se pueden abrir a la vez.
      // Necesario para que las cargas masivas (que ahora procesan 20 filas en
      // paralelo) tengan suficientes conexiones disponibles y no se queden
      // esperando en fila entre ellas mismas. Subido de 25 a 60 tras la
      // prueba de carga de Transporte/fotos: con 25, ~1000 peticiones
      // concurrentes hacían fila hasta agotar el tiempo de espera (confirmado
      // con Jorge: el Postgres real permite hasta 500 — 60 deja margen de
      // sobra incluso corriendo varias réplicas del backend a la vez, cada
      // una con su propio grupo de conexiones).
      extra: { max: 60 },
    }),
    TenancyModule,
    JobsModule,
    BackupsModule,
    MovementsModule,
    SensitiveLogModule,
    // El código de seguridad con un solo contador de intentos (hallazgo n.º 15)
    SecurityCodeModule,
    StorageModule,
    PlatformModule,
    PeopleModule,
    GroupsModule,
    ReportFormatsModule,
    CoordinatorsModule,
    LeadersModule,
    AffiliatesModule,
    UsersModule,
    DigitizersModule,
    NeighborhoodsModule,
    CitiesModule,
    AuthModule,
    CensusModule,
    SystemModule,
    MapModule,
    ExternalCrossModule,
    PedagogyModule,
    NotebookModule,
    AffiliatePedagogyModule,
    TransportModule,
    // «Actividades» con los líderes (punto 64, ADR 0016)
    ActivitiesModule,
    GoogleMapsModule,
    LookupModule,
    CallsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}