import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotebookController } from './notebook.controller.js';
import { NotebookService } from './notebook.service.js';
import { MeetingsService } from './meetings.service.js';
import { NotebookAdminController } from './notebook-admin.controller.js';
import { NotebookAdminService } from './notebook-admin.service.js';
import { Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto, NotebookNote, NotebookNoteAccess } from './notebook.entities.js';
import { User } from '../users/user.entity.js';

// «Mi libreta» del Visor: notas privadas y reuniones con lista de asistencia.
// «Libreta del Visor» del Admin: las reuniones para mirar y las notas con el código.
@Module({
  imports: [TenantDbModule.forFeature([NotebookNote, Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto, NotebookNoteAccess, User]), AuthModule],
  controllers: [NotebookController, NotebookAdminController],
  providers: [NotebookService, MeetingsService, NotebookAdminService],
})
export class NotebookModule {}
