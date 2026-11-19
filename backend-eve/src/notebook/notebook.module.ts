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
import { Person } from '../people/person.entity.js';
import { UsersModule } from '../users/users.module.js';
import { NotebookActors } from './notebook-actors.service.js';
import { VisorAuxService } from './visor-aux.service.js';
import { VisorAuxController } from './visor-aux.controller.js';
import { ContactsService } from './contacts.service.js';
import { VisorContactsController } from './visor-contacts.controller.js';
import { AffiliatesModule } from '../affiliates/affiliates.module.js';

// «Mi libreta» del Visor: notas privadas y reuniones con lista de asistencia.
// «Libreta del Visor» del Admin: las reuniones para mirar y las notas con el código.
// Contactos del Visor y «Del Visor» del Admin (lo que el Visor manda para que entre como afiliado).
// El Auxiliar del Visor: trabaja en la libreta de su Visor (punto 60; ADR 0014).
@Module({
  imports: [
    TenantDbModule.forFeature([NotebookNote, Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto, NotebookNoteAccess, NotebookContact, User, Person]),
    AuthModule,
    UsersModule,
    AffiliatesModule,
  ],
  controllers: [NotebookController, NotebookAdminController, VisorContactsController, VisorAuxController],
  providers: [NotebookService, MeetingsService, NotebookAdminService, ContactsService, NotebookActors, VisorAuxService],
})
export class NotebookModule {}
