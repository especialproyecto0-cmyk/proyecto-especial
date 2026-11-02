import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// Dónde tiene abierta su sesión cada cuenta de las que más pueden ver (admin,
// supervisor, visor y Super Admin): una fila por cada vez que entra, con el
// equipo y cuándo la usó por última vez (ver LoginSessions). Su pase lleva el
// id (sid); si la cierra desde otro equipo, ese pase deja de servir al
// instante. Vive en public, como los intentos de entrar: los usuarios son
// únicos entre todas las campañas y el Super Admin no es de ninguna. No se
// guarda la IP.
@Entity({ name: 'login_sessions', schema: 'public' })
@Index(['username', 'campaignId'])
export class LoginSession {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  // null: el Super Admin
  @Column({ type: 'int', nullable: true })
  campaignId: number | null;

  @Column({ type: 'varchar', length: 120 })
  username: string;

  @Column({ type: 'varchar', length: 30 })
  role: string;

  // La sessionVersion de la cuenta al entrar: si cambia (contraseña nueva,
  // suspendida…), esta sesión ya no cuenta
  @Column({ type: 'int', default: 0 })
  sv: number;

  // 'phone' | 'tablet' | 'computer' (ver describeDevice)
  @Column({ type: 'varchar', length: 20 })
  device: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  os: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  browser: string | null;

  // Entró desde la app instalada en el equipo
  @Column({ type: 'boolean', default: false })
  app: boolean;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  lastSeenAt: Date;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  // 'logout': tocó «Cerrar sesión» en ese equipo; 'other': la cerró desde otro
  @Column({ type: 'varchar', length: 20, nullable: true })
  closedHow: string | null;
}
