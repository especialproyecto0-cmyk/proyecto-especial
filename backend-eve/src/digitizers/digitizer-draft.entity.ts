import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

// Un afiliado digitado en modo planilla: los mismos datos que tendría la
// Persona, guardados aparte hasta que el Admin integre su planilla
// (DigitizerSheet). Mientras está pendiente, su cédula no se puede repetir en
// ninguna otra planilla pendiente (el índice único parcial), así dos
// digitadores con la misma planilla en papel no la digitan dos veces.
// Al integrar queda result: 'new' (entró), 'existing' (ya era de ese líder),
// 'cross' (ya era de otro líder) o 'error'.
@Entity('digitizer_drafts')
@Index('digitizer_drafts_pending_cedula', ['personCedula'], { unique: true, where: '"pending"' })
// Lo de un digitador en la planilla de un líder (ver Affiliate)
@Index(['leaderCedula', 'enteredBy'])
export class DigitizerDraft {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column()
  sheetId: number;

  @Index()
  @Column()
  personCedula: string;

  @Index()
  @Column()
  leaderCedula: string;

  // Sus cifras (hoy / en total) se cuentan por aquí
  @Index()
  @Column()
  enteredBy: string;

  // true mientras su planilla no se haya integrado ni descartado
  @Column({ default: true })
  pending: boolean;

  @Column()
  firstName: string;

  @Column()
  lastName: string;

  @Column({ type: 'text', nullable: true })
  phone: string | null;

  @Column({ type: 'text', nullable: true })
  phone2: string | null;

  @Column({ type: 'text', nullable: true })
  email: string | null;

  @Column({ type: 'text', nullable: true })
  address: string | null;

  @Column({ type: 'text', nullable: true })
  neighborhood: string | null;

  @Column({ type: 'text', nullable: true })
  municipality: string | null;

  // "1990-05-14"
  @Column({ type: 'varchar', length: 10, nullable: true })
  birthDate: string | null;

  @Column({ type: 'text', nullable: true })
  sex: string | null;

  @Column({ type: 'text', nullable: true })
  result: string | null;

  @Column({ type: 'text', nullable: true })
  resultMessage: string | null;

  // Lo que digita un coordinador lo revisa un verificador, uno por uno
  // (null: lo de un digitador, que no se verifica): 'pending' → 'ok' (entra),
  // 'unlisted' (no aparece en ningún sistema: entra igual, para verificar
  // después) o 'rejected' (no entra; verifyReason, ver REJECT_REASONS).
  @Index()
  @Column({ type: 'text', nullable: true })
  verifyStatus: string | null;

  @Column({ type: 'text', nullable: true })
  verifyReason: string | null;

  @Column({ type: 'text', nullable: true })
  verifyNote: string | null;

  @Column({ type: 'text', nullable: true })
  verifiedBy: string | null;

  @Column({ type: 'text', nullable: true })
  verifiedByName: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  verifiedAt: Date | null;

  // Los nombres como los escribió el coordinador, si el verificador los completó
  @Column({ type: 'text', nullable: true })
  typedFirstName: string | null;

  @Column({ type: 'text', nullable: true })
  typedLastName: string | null;

  // Lo que el verificador corrigió (en la «Tabla» o al decidir): cómo estaba
  // cada dato antes, para «Deshacer» (ver mergeFixes en coordinator-digit.rules.ts)
  @Column({ type: 'jsonb', nullable: true })
  verifierFixes: Record<string, string | null> | null;

  // Una foto del registro (opcional, informativa), en Amazon (ver draftSavedKey; las de antes, draftPhotoKey)
  @Column({ type: 'text', nullable: true })
  photoPath: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  photoAt: Date | null;

  // «Devolver para corregir» (ver coordinator-digit.service.ts): el
  // verificador marca qué datos están mal (returnFields: 'phone,address'…) y
  // queda verifyStatus 'returned' (sigue pendiente; no se integra). Cuando el
  // coordinador lo corrige vuelve a 'pending', con lo que había antes en los
  // datos que cambió (correctionBefore). returnFields/returnNote quedan como
  // historia para el verificador.
  @Column({ type: 'text', nullable: true })
  returnFields: string | null;

  @Column({ type: 'text', nullable: true })
  returnNote: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  returnedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  returnedByName: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  correctedAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  correctionBefore: Record<string, string | null> | null;

  // Quién lo corrigió: el que lo digitó o, si era de un ayudante, también su
  // coordinador (ver coordinator-team.rules.ts). Role: 'coordinator' | 'helper'.
  @Column({ type: 'text', nullable: true })
  correctedBy: string | null;

  @Column({ type: 'text', nullable: true })
  correctedByName: string | null;

  @Column({ type: 'text', nullable: true })
  correctedByRole: string | null;

  // Un 'unlisted' ya integrado que alguien confirmó (o quitó) después
  @Column({ type: 'timestamptz', nullable: true })
  followUpAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
