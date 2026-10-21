import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

// Cada vez que el Super Admin baja un respaldo a su computador (el archivo
// .gz, no el Excel). Con esto, Respaldos muestra de cuándo es la copia más
// nueva que tiene fuera de Amazon. Vive en public: no es de ninguna campaña.
@Entity({ name: 'backup_downloads', schema: 'public' })
export class BackupDownload {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'varchar', length: 120 })
  backupId: string;

  // De cuándo son los datos del respaldo (no cuándo se bajó)
  @Column({ type: 'timestamptz' })
  backupCreatedAt: Date;

  // 'all' = todas las campañas; 'campaigns' = solo algunas
  @Column({ type: 'varchar', length: 10 })
  scope: 'all' | 'campaigns';

  @Column({ type: 'varchar', length: 120, nullable: true })
  by: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  at: Date;
}
