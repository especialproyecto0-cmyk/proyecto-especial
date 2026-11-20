import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

// Las imágenes del ícono del modo discreto (punto 63; ver look.ts): una fila por tamaño, en PNG, de toda
// la plataforma (en public). Las arma el navegador del Super Admin al guardar (de la galería o de su
// imagen) y el servidor solo revisa que sean PNG del tamaño justo.
@Entity({ name: 'platform_icons', schema: 'public' })
export class PlatformIcon {
  // '64' (pestaña), '180' (iPhone), '192' y '512' (Android y computador), 'maskable' (Android, a sangre)
  @PrimaryColumn({ type: 'varchar', length: 16 })
  size: string;

  @Column({ type: 'bytea' })
  png: Buffer;

  @UpdateDateColumn()
  updatedAt: Date;
}
