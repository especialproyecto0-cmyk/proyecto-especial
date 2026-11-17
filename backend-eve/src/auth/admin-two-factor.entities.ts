import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

// Verificación en dos pasos del Admin de campaña (docs/contexto.md, punto 48), en el espacio
// de cada campaña. Una fila por Admin que la activó: la clave de su app (cifrada con
// SUPERADMIN_2FA_KEY, ver secret-box.ts) y sus códigos de respaldo (bcrypt). Si el Super Admin
// la apaga en la campaña, la fila se queda: al prenderla otra vez no tiene que activarla de nuevo.
@Entity('admin_two_factor')
export class AdminTwoFactor {
  @PrimaryColumn({ type: 'int' })
  userId: number;

  @Column({ type: 'text', nullable: true })
  totpSecret: string | null;

  // La clave nueva mientras escanea el QR (al activarla o al cambiar de celular)
  @Column({ type: 'text', nullable: true })
  totpPendingSecret: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  enabledAt: Date | null;

  // El último código usado: cada uno vale una sola vez
  @Column({ type: 'int', nullable: true })
  totpLastStep: number | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  recoveryCodes: string[];

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

// «No pedirlo en este equipo por 30 días»: el equipo guarda una ficha al azar; aquí solo su
// huella (sha256), con el equipo para la lista «Equipos donde no te pide el código».
@Entity('trusted_devices')
export class TrustedDevice {
  // El id lo pone el servidor (randomUUID): las bases de campaña no tienen uuid-ossp
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Index()
  @Column({ type: 'int' })
  userId: number;

  @Index({ unique: true })
  @Column({ type: 'text' })
  tokenHash: string;

  @Column({ type: 'text', default: 'Equipo' })
  device: string;

  @Column({ type: 'text', nullable: true })
  os: string | null;

  @Column({ type: 'text', nullable: true })
  browser: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;
}
