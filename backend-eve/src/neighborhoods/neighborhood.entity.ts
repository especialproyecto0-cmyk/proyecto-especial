import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

// 'ok': de la lista. 'new': lo escribió alguien y no estaba (ya se puede
// escoger; el Super Admin lo revisa). 'alias': un nombre que se unió o se
// corrigió a otro (aliasOf): si lo vuelven a escribir, se guarda el bueno.
export type NeighborhoodStatus = 'ok' | 'new' | 'alias';

// De dónde salió: la lista inicial, el Super Admin, un formulario (digitador,
// Cargas › Manual…), una carga por Excel o lo que ya estaba en la base.
export type NeighborhoodSource =
  'list' | 'admin' | 'form' | 'excel' | 'existing';

// La lista de barrios, una para todas las campañas (vive en public; solo el
// Super Admin la cambia). Ver neighborhoods.service.ts.
@Entity({ name: 'neighborhoods', schema: 'public' })
export class Neighborhood {
  @PrimaryGeneratedColumn()
  id: number;

  // Como se guarda en las personas: mayúscula, sin tildes (ver neighborhoodName)
  @Column({ type: 'varchar', length: 80 })
  name: string;

  // Para comparar (ver neighborhoodKey): no puede haber dos iguales
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 80 })
  key: string;

  @Column({ type: 'varchar', length: 10, default: 'ok' })
  status: NeighborhoodStatus;

  // Si es un alias: el barrio bueno
  @Index()
  @Column({ type: 'int', nullable: true })
  aliasOf: number | null;

  @Column({ type: 'varchar', length: 10, default: 'list' })
  source: NeighborhoodSource;

  // Quién lo escribió por primera vez (si no es de la lista)
  @Column({ type: 'int', nullable: true })
  campaignId: number | null;

  @Column({ type: 'text', nullable: true })
  createdBy: string | null;

  @Column({ type: 'text', nullable: true })
  createdByName: string | null;

  @Column({ type: 'text', nullable: true })
  createdByRole: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
