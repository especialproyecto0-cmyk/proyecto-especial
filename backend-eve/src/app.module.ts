import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PeopleModule } from './people/people.module.js';
import { GroupsModule } from './groups/groups.module.js';
import { CoordinatorsModule } from './coordinators/coordinators.module.js';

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
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}