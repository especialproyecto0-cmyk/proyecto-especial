import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// Las ciudades que agregó el Super Admin a la lista (un municipio nuevo, o un
// lugar que no está en la lista oficial). Una lista para todas las campañas:
// vive en public y solo el Super Admin la cambia. Ver cities.service.ts.
@Entity({ name: 'added_municipalities', schema: 'public' })
export class AddedMunicipality {
  @PrimaryGeneratedColumn()
  id: number;

  // Como se guarda en las personas: en mayúscula, con sus tildes
  @Column({ type: 'varchar', length: 80 })
  name: string;

  // Para comparar (ver municipalityKey): no puede haber dos iguales
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 80 })
  key: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  createdBy: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
