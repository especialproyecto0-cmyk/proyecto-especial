import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Unique, Index } from 'typeorm';
import { Person } from '../people/person.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { AffiliatePedagogyRound } from './affiliate-pedagogy-round.entity.js';

// Una fila por cada foto tomada a un afiliado EN una ronda — nunca se
// sobreescribe entre rondas distintas (así queda el historial), aunque dentro
// de la MISMA ronda sí se reemplaza si se vuelve a subir (overwrite:true en
// Cloudinary + @Unique acá). affiliateCedula y leaderCedula van "sueltos"
// (createForeignKeyConstraints: false): si se borra la base y se vuelve a
// subir el Excel con la misma cédula, esta foto se reconecta sola sin perder
// el historial — por eso este historial tampoco se toca en los "Borrar" de
// system.service.ts.
@Entity('affiliate_pedagogy_photos')
@Unique(['roundId', 'affiliateCedula'])
export class AffiliatePedagogyPhoto {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  roundId: number;

  @ManyToOne(() => AffiliatePedagogyRound)
  @JoinColumn({ name: 'roundId' })
  round: AffiliatePedagogyRound;

  @Index()
  @Column()
  affiliateCedula: string;

  @ManyToOne(() => Affiliate, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'affiliateCedula' })
  affiliate: Affiliate;

  // Guardado también acá (y no solo derivado de affiliate.leaderCedula) para
  // poder filtrar "fotos de los afiliados de este líder" sin JOIN.
  @Index()
  @Column()
  leaderCedula: string;

  @ManyToOne(() => Leader, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'leaderCedula' })
  leader: Leader;

  @Index() // llave foránea a persons (ver reviewedByCedula en pedagogy-note.entity.ts)
  @Column()
  pedagogoCedula: string;

  @ManyToOne(() => Person)
  @JoinColumn({ name: 'pedagogoCedula' })
  pedagogo: Person;

  @Column({ type: 'text' })
  photoPath: string;

  @CreateDateColumn()
  uploadedAt: Date;
}
