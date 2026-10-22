import { Column, Entity, PrimaryColumn } from 'typeorm';

// Una corrida larga que sigue sola después de responder el pedido (importar
// el censo nacional, ubicar direcciones): si está corriendo y cuánto lleva.
// Vive en public y no en la memoria de un servidor, para que con varios
// servidores cualquiera lo vea y no arranquen dos a la vez (ver PlatformJobs).
@Entity({ name: 'platform_jobs', schema: 'public' })
export class PlatformJob {
  // 'censo-import', 'geocode-transport:3', 'geocode-pedagogy:3'…
  @PrimaryColumn({ type: 'varchar', length: 80 })
  key: string;

  @Column({ default: false })
  running: boolean;

  // Lo que la corrida quiera mostrar (ej. { imported, total })
  @Column({ type: 'jsonb', nullable: true })
  progress: Record<string, number> | null;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  // Se renueva mientras corre: sin renovarse un rato, se da por caída
  @Column({ type: 'timestamptz', nullable: true })
  updatedAt: Date | null;
}
