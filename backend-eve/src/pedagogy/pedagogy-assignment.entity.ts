import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Unique } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Coordinator } from '../coordinators/coordinator.entity.js'

// Qué Coordinadores (y por lo tanto qué Líderes) puede ver y evaluar cada
// Pedagogo — un Pedagogo puede tener varios Coordinadores asignados.
@Entity('pedagogy_assignments')
@Unique(['pedagogoCedula', 'coordinatorCedula'])
export class PedagogyAssignment {
  @PrimaryGeneratedColumn()
  id: number

  @Column()
  pedagogoCedula: string

  @ManyToOne(() => Person)
  @JoinColumn({ name: 'pedagogoCedula' })
  pedagogo: Person

  @Column()
  coordinatorCedula: string

  @ManyToOne(() => Coordinator)
  @JoinColumn({ name: 'coordinatorCedula' })
  coordinator: Coordinator

  @CreateDateColumn()
  createdAt: Date
}
