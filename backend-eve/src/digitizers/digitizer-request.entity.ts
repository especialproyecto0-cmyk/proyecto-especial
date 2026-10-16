import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

export type DigitizerRequestStatus = 'pending' | 'approved' | 'rejected';

// "Pedir digitadores": el Admin de una campaña (Edil o Concejal) pide cuántos
// más necesita, y el Super Admin aprueba (los mismos, más o menos) o no, con
// un motivo que el Admin ve. Vive en public porque la lee el Super Admin, que
// no es de ninguna campaña. Aprobar suma al cupo de la campaña
// (Campaign.digitizerQuota). Ver DigitizersService.
@Entity({ name: 'digitizer_requests', schema: 'public' })
export class DigitizerRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column()
  campaignId: number;

  // Quién lo pidió (usuario y nombre del Admin de la campaña)
  @Column()
  requestedBy: string;

  @Column({ type: 'text', nullable: true })
  requestedByName: string | null;

  // Cuántos MÁS pide (sobre el cupo que ya tenga)
  @Column({ type: 'int' })
  count: number;

  // Hasta cuándo los necesita (opcional, solo informativo)
  @Column({ type: 'date', nullable: true })
  until: string | null;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Index()
  @Column({ type: 'text', default: 'pending' })
  status: DigitizerRequestStatus;

  // Lo que el Super Admin aprobó (puede ser distinto de lo pedido)
  @Column({ type: 'int', nullable: true })
  approvedCount: number | null;

  // Por qué no (lo ve el Admin)
  @Column({ type: 'text', nullable: true })
  decisionNote: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;
}
