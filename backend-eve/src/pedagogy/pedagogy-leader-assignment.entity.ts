import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Unique, Index } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Leader } from '../leaders/leader.entity.js'

// Líderes "sueltos" de un Pedagogo, de cualquier Coordinador — además de los
// Coordinadores completos de PedagogyAssignment. El Pedagogo ve la suma de los
// dos. Ambas cédulas van sueltas (createForeignKeyConstraints: false): el
// líder se reconecta solo si se borra y se vuelve a subir, y "Borrar TODO" no
// choca con esta tabla al limpiar Personas.
@Entity('pedagogy_leader_assignments')
@Unique(['pedagogoCedula', 'leaderCedula'])
export class PedagogyLeaderAssignment {
  @PrimaryGeneratedColumn()
  id: number

  @Index()
  @Column()
  pedagogoCedula: string

  @ManyToOne(() => Person, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'pedagogoCedula' })
  pedagogo: Person

  @Index()
  @Column()
  leaderCedula: string

  @ManyToOne(() => Leader, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'leaderCedula' })
  leader: Leader

  @CreateDateColumn()
  createdAt: Date
}
