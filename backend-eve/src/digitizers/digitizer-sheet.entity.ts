import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

// Modo planilla (ver digitizer-sheets.service.ts): lo que un Digitador digita
// para un Líder en un día. Sus afiliados (DigitizerDraft) no entran a la base
// hasta que el Admin integra la planilla. Si después de integrarla (o
// descartarla) sigue digitando a ese líder el mismo día, va a otra planilla
// (seq 2, 3…): lo integrado no se vuelve a tocar.
//
// Cédulas sueltas, sin llaves foráneas (como digitizer_assignments).
@Entity('digitizer_sheets')
@Index(['enteredBy', 'leaderCedula', 'day', 'seq'], { unique: true })
export class DigitizerSheet {
  @PrimaryGeneratedColumn()
  id: number;

  // Usuario del digitador (como enteredBy de afiliados, líderes y coordinadores)
  @Index()
  @Column()
  enteredBy: string;

  @Column({ type: 'text', nullable: true })
  enteredByName: string | null;

  @Index()
  @Column()
  leaderCedula: string;

  // El día en Colombia, "2026-10-19"
  @Column({ type: 'varchar', length: 10 })
  day: string;

  @Column({ type: 'int', default: 1 })
  seq: number;

  // 'open' (por revisar) · 'integrated' (ya en la base) · 'uploaded' (el Admin la
  // subió por Excel, por carga masiva) · 'discarded'
  @Index()
  @Column({ type: 'text', default: 'open' })
  status: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  // Cuándo y quién la integró o descartó
  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  closedBy: string | null;

  // La planilla de un coordinador que digita (su cédula; null: de un
  // digitador). Lo suyo pasa por el verificador antes de poder integrarse.
  @Index()
  @Column({ type: 'text', nullable: true })
  fromCoordinator: string | null;
}
