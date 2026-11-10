import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotebookController } from './notebook.controller.js';
import { NotebookService } from './notebook.service.js';
import { MeetingsService } from './meetings.service.js';
import { NotebookAdminController } from './notebook-admin.controller.js';
import { NotebookAdminService } from './notebook-admin.service.js';
import { Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto, NotebookContact, NotebookNote, NotebookNoteAccess } from './notebook.entities.js';
import { User } from '../users/user.entity.js';
import { ContactsService } from './contacts.service.js';
import { VisorContactsController } from './visor-contacts.controller.js';
import { AffiliatesModule } from '../affiliates/affiliates.module.js';

// «Mi libreta» del Visor: notas privadas y reuniones con lista de asistencia.
// «Libreta del Visor» del Admin: las reuniones para mirar y las notas con el código.
// Contactos del Visor y «Del Visor» del Admin (lo que el Visor manda para que entre como afiliado).
@Module({
  imports: [
    TenantDbModule.forFeature([NotebookNote, Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto, NotebookNoteAccess, NotebookContact, User]),
    AuthModule,
    AffiliatesModule,
  ],
  controllers: [NotebookController, NotebookAdminController, VisorContactsController],
  providers: [NotebookService, MeetingsService, NotebookAdminService, ContactsService],
})
export class NotebookModule {}
