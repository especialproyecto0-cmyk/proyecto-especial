import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

// Super Admin: está por encima de todas las campañas (las crea, entra a
// cualquiera como soporte, las cruza e integra). No pertenece a ninguna, por
// eso vive aparte de la tabla users de cada campaña. Se crea solo al arrancar
// desde las variables SUPERADMIN_USERNAME / SUPERADMIN_PASSWORD (ver
// ensurePlatformAdmin en tenancy.bootstrap.ts).
@Entity({ name: 'platform_admins', schema: 'public' })
export class PlatformAdmin {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  username: string;

  @Column()
  passwordHash: string;

  @Column({ default: 'Super Admin' })
  name: string;

  // Verificación en dos pasos (ver auth/two-factor.service.ts). Es obligatoria:
  // sin activarla no se entra al panel.
  // La clave de la app de autenticación, cifrada (ver auth/secret-box.ts)
  @Column({ type: 'text', nullable: true })
  totpSecret: string | null;

  // La clave nueva mientras se escanea (activar o cambiar de celular): pasa a
  // totpSecret cuando se confirma con un código de ella
  @Column({ type: 'text', nullable: true })
  totpPendingSecret: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  twoFactorEnabledAt: Date | null;

  // El último paso de 30 segundos usado: un código no vale dos veces
  @Column({ type: 'int', nullable: true })
  totpLastStep: number | null;

  // Los códigos de respaldo que quedan, con bcrypt (como las contraseñas)
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  recoveryCodes: string[];

  // Sube al activarla, cambiar de celular, generar códigos nuevos o «Cerrar
  // mis otras sesiones»: los pases de antes dejan de servir (ver jwt.strategy.ts)
  @Column({ type: 'int', default: 0 })
  sessionVersion: number;

  // El último SUPERADMIN_2FA_RESET aplicado (su huella, no el texto): con la
  // variable puesta, se apaga una sola vez y no en cada reinicio
  @Column({ type: 'text', nullable: true })
  twoFactorResetMark: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
