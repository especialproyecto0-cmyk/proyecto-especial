import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

// Lo que es de toda la plataforma y no de una campaña: una sola fila (id = 1),
// en public. Hoy, la dirección neutra del modo discreto (ver docs/adr/0011):
// las campañas discretas entran por ahí y los mensajes que se reparten la llevan.
@Entity({ name: 'platform_settings', schema: 'public' })
export class PlatformSetting {
  @PrimaryColumn({ type: 'int' })
  id: number;

  // Sin https:// ni barra, en minúsculas (ver cleanNeutralHost). null = todavía no hay.
  @Column({ type: 'varchar', nullable: true })
  neutralHost: string | null;

  @UpdateDateColumn()
  updatedAt: Date;
}
