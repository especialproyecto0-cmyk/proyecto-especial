import { Column, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import type { Fact, SensitiveKind } from './sensitive-rules.js';

// «Historial» de lo delicado de cada campaña (ver sensitive-rules.ts y ADR 0012): una fila por acción.
// Vive en public y no en la campaña: queda aunque se borre TODO o se restaure un respaldo, y el
// Super Admin lo ve de todas sin entrar a cada una. Sin cédulas, celulares ni direcciones.
@Entity({ name: 'sensitive_log', schema: 'public' })
@Index(['campaignId', 'at'])
@Index(['at'])
export class SensitiveEntry {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ type: 'int' })
  campaignId: number;

  // El nombre de la campaña cuando pasó (para el Super Admin, aunque después se borre la campaña)
  @Column({ type: 'varchar', length: 160, nullable: true })
  campaignName: string | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  at: Date;

  @Column({ type: 'varchar', length: 20 })
  kind: SensitiveKind;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  actorUsername: string | null;

  @Column({ type: 'varchar', length: 160, nullable: true })
  actorName: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  actorRole: string | null;

  // Lo hizo el Super Admin (dando soporte o desde su panel): el Admin no lo ve (decidido el 14 nov 2026)
  @Column({ type: 'boolean', default: false })
  bySuperAdmin: boolean;

  // Desde qué equipo (lo mismo de «Dónde tienes tu sesión abierta»): sin la IP
  @Column({ type: 'varchar', length: 20, nullable: true })
  device: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  os: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  browser: string | null;

  // Cuántas personas o filas (descargas, borrados)
  @Column({ type: 'int', nullable: true })
  people: number | null;

  @Column({ type: 'boolean', default: false })
  hasPhone: boolean;

  @Column({ type: 'boolean', default: false })
  hasAddress: boolean;

  @Column({ type: 'boolean', default: false })
  hasPasswords: boolean;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  tags: string[];

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  facts: Fact[];

  @Column({ type: 'varchar', length: 200, nullable: true })
  fileName: string | null;

  // Cuándo se borra: un año después de borrada la campaña (mientras exista, nunca)
  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  purgeAfter: Date | null;
}

// Hasta dónde vio cada quien los avisos de descargas grandes («Entendido»)
@Entity({ name: 'sensitive_alert_seen', schema: 'public' })
export class SensitiveAlertSeen {
  @PrimaryColumn({ type: 'int' })
  campaignId: number;

  @PrimaryColumn({ type: 'varchar', length: 120 })
  username: string;

  @Column({ type: 'bigint', default: 0 })
  lastId: string;
}
