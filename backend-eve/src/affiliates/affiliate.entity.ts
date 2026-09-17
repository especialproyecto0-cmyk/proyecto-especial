import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Leader } from '../leaders/leader.entity.js'

export type PhotoStatus = 'pending' | 'uploaded' | 'approved' | 'rejected'
export type CrossStatus = 'not_crossed' | 'found' | 'not_found'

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

  // Campos que llena el cruce contra el censo
  @Column({ nullable: true })
  votingDepartment: string

  @Column({ nullable: true })
  votingMunicipality: string

  @Column({ nullable: true })
  votingZone: string // Zona (viene del CENZON del censo.dbf)

  @Column({ nullable: true })
  votingLocality: string // Localidad (viene del DIVNOMLOC del divipol.dbf)

  @Column({ nullable: true })
  votingPlace: string

  @Column({ nullable: true })
  votingAddress: string

  @Column({ nullable: true })
  votingTable: string

  @Column({ default: 'not_crossed' })
  crossStatus: CrossStatus

  @Column({ nullable: true })
  crossedAt: Date

  @Column({ nullable: true })
  photoPath: string

  @Column({ default: 'pending' })
  photoStatus: PhotoStatus

  @Column({ nullable: true })
  uploadedAt: Date

  @Column({ nullable: true })
  reviewedAt: Date

  @CreateDateColumn()
  registeredAt: Date
}