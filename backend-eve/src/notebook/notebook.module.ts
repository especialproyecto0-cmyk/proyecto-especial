import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotebookController } from './notebook.controller.js';
import { NotebookService } from './notebook.service.js';
import { MeetingsService } from './meetings.service.js';
import { Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto, NotebookNote } from './notebook.entities.js';

// «Mi libreta» del Visor: notas privadas y reuniones con lista de asistencia
@Module({
  imports: [TenantDbModule.forFeature([NotebookNote, Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto]), AuthModule],
  controllers: [NotebookController],
  providers: [NotebookService, MeetingsService],
})
export class NotebookModule {}
