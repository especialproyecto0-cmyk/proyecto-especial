import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

// «Mi libreta» del Visor (ver docs/contexto.md, punto 35): sus notas,
// reuniones con lista de asistencia, la gente de fuera de EVE que llegó y las
// fotos. Todo es de UN usuario (ownerUserId = users.id de la campaña). El
// Admin ve las reuniones (solo para mirar) y de las notas solo cuántas hay:
// para leerlas, el código de seguridad (ver notebook-admin.service.ts y
// notebook_note_access). Sin llaves foráneas a propósito: si se borra una
// persona (o «Borrar TODO»), la libreta queda como estaba, con el nombre que
// tenía ese día.

@Entity('notebook_notes')
@Index(['ownerUserId', 'createdAt'])
@Index(['ownerUserId', 'personCedula'])
@Index(['ownerUserId', 'remindOn'])
export class NotebookNote {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  ownerUserId: number;

  // Sobre quién es (null: una nota suelta)
  @Column({ type: 'text', nullable: true })
  personCedula: string | null;

  // El nombre como estaba al anotar
  @Column({ type: 'text', nullable: true })
  personName: string | null;

  @Column({ type: 'text' })
  text: string;

  // «¿Te lo recuerdo?»: el día (de Colombia) en que sale en «Para hoy»
  @Column({ type: 'date', nullable: true })
  remindOn: string | null;

  // «Listo»: ya no sale en «Para hoy»
  @Column({ type: 'boolean', default: false })
  remindDone: boolean;

  // Quién la hizo, si fue un Auxiliar del Visor (ver notebook-actor.ts); null: el Visor
  @Column({ type: 'int', nullable: true })
  authorUserId: number | null;

  // Su nombre ese día («Ana Rojas»), para «por Ana» aunque después lo quiten
  @Column({ type: 'text', nullable: true })
  authorName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('meetings')
@Index(['ownerUserId', 'startsAt'])
export class Meeting {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  ownerUserId: number;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', default: '' })
  place: string;

  @Column({ type: 'timestamptz' })
  startsAt: Date;

  // «Terminar reunión» (después igual se puede seguir marcando)
  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  // Cómo se armó la lista (coordinadores, «Líderes de…», personas sueltas)
  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` })
  groups: Record<string, unknown>;

  // Quién la hizo, si fue un Auxiliar del Visor (ver notebook-actor.ts); null: el Visor
  @Column({ type: 'int', nullable: true })
  authorUserId: number | null;

  // Su nombre ese día («Ana Rojas»), para «por Ana» aunque después lo quiten
  @Column({ type: 'text', nullable: true })
  authorName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

export type AttendeeRole = 'coordinator' | 'leader' | 'affiliate' | 'other';

// Una persona de EVE en la lista de una reunión. Lo que se muestra (nombre,
// celular, «48 afiliados», «de Ana Pérez») queda como estaba al armar la lista:
// es el registro de ese día.
@Entity('meeting_attendees')
@Index(['meetingId', 'personCedula'], { unique: true })
@Index(['personCedula'])
export class MeetingAttendee {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  meetingId: number;

  @Column()
  personCedula: string;

  @Column({ type: 'text', default: '' })
  name: string;

  @Column({ type: 'text', nullable: true })
  phone: string | null;

  @Column({ type: 'text' })
  role: AttendeeRole;

  // «12 líderes», «48 afiliados», «de Carlos Ruiz»
  @Column({ type: 'text', default: '' })
  detail: string;

  // El coordinador del grupo con el que entró a la lista («Ana Pérez y sus
  // líderes»); null: «Otros coordinadores y sueltos»
  @Column({ type: 'text', nullable: true })
  groupCedula: string | null;

  @Column({ type: 'text', nullable: true })
  groupName: string | null;

  // Su coordinador (para el Excel): el suyo si es líder, el de su líder si es afiliado
  @Column({ type: 'text', nullable: true })
  coordinatorName: string | null;

  // A qué hora llegó (null: no ha llegado)
  @Column({ type: 'timestamptz', nullable: true })
  arrivedAt: Date | null;

  // Cuándo se marcó o desmarcó en el celular: si llegan dos marcas (una
  // guardada sin señal), queda la más nueva
  @Column({ type: 'timestamptz', nullable: true })
  markedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  addedAt: Date;
}

// Alguien que llegó y no está en EVE (después pasa a Contactos)
@Entity('meeting_guests')
@Index(['meetingId', 'clientId'], { unique: true })
export class MeetingGuest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  meetingId: number;

  // Lo pone el celular: si se guardó sin señal y se manda dos veces, entra una
  @Column({ type: 'text' })
  clientId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  phone: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

@Entity('meeting_photos')
@Index(['meetingId'])
export class MeetingPhoto {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  meetingId: number;

  // Llave en Amazon (privada, con URL firmada al verla)
  @Column({ type: 'text' })
  photoPath: string;

  // Quién la subió, si fue un Auxiliar del Visor (ver notebook-actor.ts); null: el Visor
  @Column({ type: 'int', nullable: true })
  authorUserId: number | null;

  // Su nombre ese día («Ana Rojas»), para «por Ana» aunque después lo quiten
  @Column({ type: 'text', nullable: true })
  authorName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

// Cada vez que el Admin abre las notas de un Visor con el código de seguridad
// (ver notebook-admin.service.ts): quién, cuándo y desde qué sesión. Quedan
// abiertas para esa sesión hasta «Cerrar las notas», cerrar sesión o que se
// venza el pase (until). Solo lo ve el Admin («Quién las ha abierto»).
@Entity('notebook_note_access')
@Index(['ownerUserId', 'openedAt'])
@Index(['openedByUserId', 'ownerUserId', 'until'])
export class NotebookNoteAccess {
  @PrimaryGeneratedColumn()
  id: number;

  // El Visor dueño de las notas
  @Column()
  ownerUserId: number;

  @Column()
  openedByUserId: number;

  // El usuario del Admin como estaba ese día, o «Soporte de EVE» si fue el Super Admin dando soporte (n.º 113)
  @Column({ type: 'text' })
  openedByName: string;

  // El pase desde donde las abrió (LoginSession); vacío en el soporte del Super Admin
  @Column({ type: 'text', nullable: true })
  sessionId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  openedAt: Date;

  // Hasta cuándo quedan abiertas a más tardar (el pase dura 8 horas); «Cerrar las notas» la pone en este momento
  @Column({ type: 'timestamptz' })
  until: Date;
}

// Contactos del Visor (ver ADR 0009): gente que conoció y que quizá no está en EVE (también los «de
// fuera» de sus reuniones, que pasan solos). Es suyo como lo demás; solo lo que él MANDA al Admin
// («Pasar a afiliado», uno o varios a la vez) le llega al Admin en «Del Visor», con su nota.
export type ContactStatus = 'pending' | 'added' | 'rejected';

@Entity('notebook_contacts')
@Index(['ownerUserId', 'clientId'], { unique: true })
@Index(['ownerUserId', 'createdAt'])
@Index(['ownerUserId', 'cedula'])
@Index(['status', 'sentAt'])
export class NotebookContact {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  ownerUserId: number;

  // Quién lo agregó, si fue un Auxiliar del Visor (ver notebook-actor.ts); null: el Visor
  @Column({ type: 'int', nullable: true })
  authorUserId: number | null;

  // Su nombre ese día («Ana Rojas»), para «por Ana» aunque después lo quiten
  @Column({ type: 'text', nullable: true })
  authorName: string | null;

  // Lo pone el celular: si se guardó sin señal y se manda dos veces, entra una
  @Column({ type: 'text' })
  clientId: string;

  @Column({ type: 'text' })
  firstName: string;

  // Para mandarlo al Admin hacen falta (en la libreta se puede dejar vacío)
  @Column({ type: 'text', default: '' })
  lastName: string;

  @Column({ type: 'text', nullable: true })
  phone: string | null;

  @Column({ type: 'text', nullable: true })
  cedula: string | null;

  // «¿Dónde la conociste?»
  @Column({ type: 'text', nullable: true })
  place: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'text', nullable: true })
  photoPath: string | null;

  // Si vino de «los de fuera» de una reunión
  @Column({ type: 'int', nullable: true })
  meetingId: number | null;

  @Column({ type: 'int', nullable: true })
  guestId: number | null;

  // ---- «Pasar a afiliado» ----
  @Column({ type: 'text', nullable: true })
  status: ContactStatus | null;

  // El líder que escogió el Visor (el Admin lo puede cambiar al agregar)
  @Column({ type: 'text', nullable: true })
  leaderCedula: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  // Quién lo mandó, si fue un Auxiliar del Visor (el Admin ve «La mandó Ana Rojas, auxiliar de…»)
  @Column({ type: 'int', nullable: true })
  sentByUserId: number | null;

  @Column({ type: 'text', nullable: true })
  sentByName: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  decidedByName: string | null;

  @Column({ type: 'text', nullable: true })
  rejectReason: string | null;

  @Column({ type: 'text', nullable: true })
  rejectNote: string | null;

  // Con qué líder quedó (o por qué no entró, si fue un cruce o un error)
  @Column({ type: 'text', nullable: true })
  addedLeaderCedula: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
