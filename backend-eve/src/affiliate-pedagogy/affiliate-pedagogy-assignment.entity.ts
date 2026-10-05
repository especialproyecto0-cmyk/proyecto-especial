import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Unique, Index } from 'typeorm';
import { Person } from '../people/person.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { AffiliatePedagogyRound } from './affiliate-pedagogy-round.entity.js';

// Qué Líder completo (con todos sus afiliados) le toca a cada Pedagogo, DENTRO
// de una ronda concreta — la misma persona puede tener asignaciones distintas
// en rondas distintas, y un líder solo puede estar asignado a un pedagogo por
// ronda (@Unique). leaderCedula va "suelto" (createForeignKeyConstraints:
// false): si se borra la base y se vuelve a subir ese líder, la asignación se
// reconecta sola por cédula en vez de romperse con un error de llave foránea.
@Entity('affiliate_pedagogy_assignments')
@Unique(['roundId', 'leaderCedula'])
export class AffiliatePedagogyAssignment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  roundId: number;

  @ManyToOne(() => AffiliatePedagogyRound)
  @JoinColumn({ name: 'roundId' })
  round: AffiliatePedagogyRound;

  @Index() // llave foránea a persons (ver reviewedByCedula en pedagogy-note.entity.ts)
  @Column()
  pedagogoCedula: string;

  @ManyToOne(() => Person)
  @JoinColumn({ name: 'pedagogoCedula' })
  pedagogo: Person;

  @Column()
  leaderCedula: string;

  @ManyToOne(() => Leader, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'leaderCedula' })
  leader: Leader;

  @CreateDateColumn()
  createdAt: Date;
}
