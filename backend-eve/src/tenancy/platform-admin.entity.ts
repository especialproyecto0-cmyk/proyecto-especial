import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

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

  @CreateDateColumn()
  createdAt: Date;
}
