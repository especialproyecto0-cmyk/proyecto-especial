import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

// Lo que es de toda la plataforma y no de una campaña: una sola fila (id = 1),
// en public. Hoy, el modo discreto de toda la app (ver docs/adr/0015) y su
// dirección neutra (docs/adr/0011): los mensajes que se reparten la llevan.
@Entity({ name: 'platform_settings', schema: 'public' })
export class PlatformSetting {
  @PrimaryColumn({ type: 'int' })
  id: number;

  // Sin https:// ni barra, en minúsculas (ver cleanNeutralHost). null = todavía no hay.
  @Column({ type: 'varchar', nullable: true })
  neutralHost: string | null;

  // Modo discreto en toda la app: prendido, nadie (menos el Super Admin en su panel) ve el nombre
  // EVE. null = todavía no se pasó lo de las campañas discretas de antes (ver TenancyService).
  @Column({ type: 'boolean', nullable: true })
  discreet: boolean | null;

  // El nombre que ve la gente en vez de EVE. null = «Registro».
  @Column({ type: 'varchar', nullable: true })
  discreetName: string | null;

  @UpdateDateColumn()
  updatedAt: Date;
}
