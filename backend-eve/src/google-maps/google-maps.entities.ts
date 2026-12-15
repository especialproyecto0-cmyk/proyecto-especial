import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

// Google Maps con tope (ver google-maps.rules.ts). Todo en public: lo gratis y
// el tope son de toda la plataforma (una sola clave de Google).

// Lo usado cada mes de cada servicio: 'geocode' (ubicar casas y puestos) y 'route' (medir caminos)
@Entity({ name: 'google_usage', schema: 'public' })
export class GoogleUsage {
  @PrimaryColumn({ type: 'varchar', length: 7 })
  month: string;

  @PrimaryColumn({ type: 'varchar', length: 16 })
  kind: string;

  @Column({ type: 'int', default: 0 })
  used: number;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

// Lo usado cada mes por cada campaña (hallazgo n.º 82: el cupo es uno para toda la plataforma y una sola campaña podía
// gastarlo entero; ver GoogleUsageService.take)
@Entity({ name: 'google_campaign_usage', schema: 'public' })
export class GoogleCampaignUsage {
  @PrimaryColumn({ type: 'varchar', length: 7 })
  month: string;

  @PrimaryColumn({ type: 'int' })
  campaignId: number;

  @PrimaryColumn({ type: 'varchar', length: 16 })
  kind: string;

  @Column({ type: 'int', default: 0 })
  used: number;
}

// Cómo se gasta: 'free' (solo lo gratis) o 'budget' (lo gratis y después hasta budgetUsd al mes). Una fila (id 1).
@Entity({ name: 'google_settings', schema: 'public' })
export class GoogleSettings {
  @PrimaryColumn({ type: 'int' })
  id: number;

  @Column({ type: 'varchar', length: 16, default: 'free' })
  mode: string;

  @Column({ type: 'int', default: 0 })
  budgetUsd: number;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

// Por campaña: si puede usar Google Maps y si cada noche mide sola lo nuevo
@Entity({ name: 'google_campaign_settings', schema: 'public' })
export class GoogleCampaignSetting {
  @PrimaryColumn({ type: 'int' })
  campaignId: number;

  @Column({ default: true })
  enabled: boolean;

  @Column({ default: false })
  nightly: boolean;

  // El último día (en Colombia) que corrió lo de cada noche
  @Column({ type: 'varchar', length: 10, nullable: true })
  lastNightlyDay: string | null;
}

// Lo que se calculó: quién, cuándo, cuánto se usó y cuánto costó
@Entity({ name: 'google_runs', schema: 'public' })
export class GoogleRun {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int', nullable: true })
  campaignId: number | null;

  @Index()
  @Column({ type: 'varchar', length: 7 })
  month: string;

  @CreateDateColumn({ type: 'timestamptz' })
  at: Date;

  // «Ana Gómez (Admin)», «Cada noche»
  @Column({ type: 'text' })
  who: string;

  // 'manual' | 'nightly' | 'places' | 'pedagogy'
  @Column({ type: 'varchar', length: 16 })
  kind: string;

  // «Carlos Ruiz Ortiz y Marta Díaz Díaz» · «Toda la campaña»
  @Column({ type: 'text' })
  what: string;

  @Column({ type: 'int', default: 0 })
  geocodes: number;

  @Column({ type: 'int', default: 0 })
  routes: number;

  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0 })
  costUsd: string;
}
