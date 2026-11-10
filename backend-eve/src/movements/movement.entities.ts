import { Column, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';

// «Movimientos» de cada campaña (lo ve solo el Super Admin, ver ADR 0010).
// Viven en public y no en la campaña: así quedan aunque se borre TODO o se
// restaure un respaldo (justo cuando más sirven). Sin cédulas ni direcciones:
// solo números, nombres de usuarios y de archivos.

export type MovementKind = 'carga' | 'borrado' | 'integracion' | 'restauracion';

// Lo que se hace de una vez: una carga de Excel, un borrado, integrar una
// planilla o una campaña, restaurar un respaldo.
@Entity({ name: 'campaign_movements', schema: 'public' })
@Index(['campaignId', 'day'])
export class CampaignMovement {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  campaignId: number;

  @Column({ type: 'timestamptz' })
  at: Date;

  // El día en Colombia (YYYY-MM-DD)
  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'varchar', length: 20 })
  kind: MovementKind;

  // «Subió un Excel de afiliados», «Borrar TODO»…
  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 160, nullable: true })
  actorName: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  actorRole: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  fileName: string | null;

  // Registros (afiliados, líderes y coordinadores) que entraron y salieron: lo que suma el calendario
  @Column({ type: 'int', default: 0 })
  added: number;

  @Column({ type: 'int', default: 0 })
  removed: number;

  // El detalle, solo números (ver COUNT_TEXT en movement-rules.ts)
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  counts: Record<string, number>;

  // Motivo u otra aclaración corta (nunca cédulas)
  @Column({ type: 'varchar', length: 300, nullable: true })
  detail: string | null;
}

// Lo uno por uno, sumado por día y por persona: una fila por día, qué, cómo y
// quién (no una por registro).
@Entity({ name: 'campaign_day_activity', schema: 'public' })
@Index('UQ_campaign_day_activity', ['campaignId', 'day', 'what', 'how', 'actorName'], { unique: true })
export class CampaignDayActivity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  campaignId: number;

  @Column({ type: 'date' })
  day: string;

  // affiliate | leader | coordinator
  @Column({ type: 'varchar', length: 20 })
  what: string;

  // manual | digitado | excel | ficha | reconstruido (ver HOW_TEXT)
  @Column({ type: 'varchar', length: 20 })
  how: string;

  @Column({ type: 'varchar', length: 160, default: '' })
  actorName: string;

  @Column({ type: 'int', default: 0 })
  added: number;

  @Column({ type: 'int', default: 0 })
  removed: number;
}

// Cuántos había al cierre de cada día (se mide cada hora y después de cada movimiento).
@Entity({ name: 'campaign_day_totals', schema: 'public' })
export class CampaignDayTotal {
  @PrimaryColumn({ type: 'int' })
  campaignId: number;

  @PrimaryColumn({ type: 'date' })
  day: string;

  @Column({ type: 'int', default: 0 })
  affiliates: number;

  @Column({ type: 'int', default: 0 })
  leaders: number;

  @Column({ type: 'int', default: 0 })
  coordinators: number;

  // Sacado de la fecha de registro de lo que había el día que empezó el registro
  @Column({ type: 'boolean', default: false })
  reconstructed: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  measuredAt: Date | null;
}

// Desde cuándo se registra cada campaña, y si ya se reconstruyó lo de antes.
@Entity({ name: 'campaign_movement_starts', schema: 'public' })
export class CampaignMovementStart {
  @PrimaryColumn({ type: 'int' })
  campaignId: number;

  @Column({ type: 'timestamptz' })
  since: Date;

  @Column({ type: 'timestamptz', nullable: true })
  reconstructedAt: Date | null;
}
