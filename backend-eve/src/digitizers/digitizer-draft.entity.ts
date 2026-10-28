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

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
