import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Leader } from '../leaders/leader.entity.js'

export type PhotoStatus = 'pending' | 'uploaded' | 'approved' | 'rejected'

@Entity('affiliates')
export class Affiliate {
  @PrimaryColumn()
  personCedula: string

  @OneToOne(() => Person)
  @JoinColumn({ name: 'personCedula' })
  person: Person

  @Column()
  leaderCedula: string

  @ManyToOne(() => Leader)
  @JoinColumn({ name: 'leaderCedula' })
  leader: Leader

  @Column({ nullable: true })
  votingPlace: string

  @Column({ nullable: true })
  votingTable: string

  @Column({ nullable: true })
  photoPath: string

  // Fases: pending (sin foto) -> uploaded (líder subió, esperando admin) -> approved / rejected
  @Column({ default: 'pending' })
  photoStatus: PhotoStatus

  @Column({ nullable: true })
  uploadedAt: Date // cuándo el líder subió la foto

  @Column({ nullable: true })
  reviewedAt: Date // cuándo el admin la aprobó/rechazó

  @CreateDateColumn()
  registeredAt: Date
}