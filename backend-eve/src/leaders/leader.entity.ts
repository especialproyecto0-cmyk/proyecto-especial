import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Coordinator } from '../coordinators/coordinator.entity.js'

export type ReviewStatus = 'pending' | 'approved' | 'rejected'

@Entity('leaders')
export class Leader {
  @PrimaryColumn()
  personCedula: string

  @OneToOne(() => Person)
  @JoinColumn({ name: 'personCedula' })
  person: Person

  @Column()
  coordinatorCedula: string

  @ManyToOne(() => Coordinator)
  @JoinColumn({ name: 'coordinatorCedula' })
  coordinator: Coordinator

  // Estado de revisión del Admin sobre este Líder como persona (no sobre sus afiliados)
  @Column({ default: 'pending' })
  reviewStatus: ReviewStatus

  @CreateDateColumn()
  registeredAt: Date
}