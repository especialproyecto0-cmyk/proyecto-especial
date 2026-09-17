import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Leader } from '../leaders/leader.entity.js'
import { VotingPlace } from '../censo/voting-place.entity.js'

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

  // Cruce con el Censo (ver CensoService). Llave del puesto en voting_places.
  @Column({ type: 'text', nullable: true })
  votingPlaceKey: string | null

  @ManyToOne(() => VotingPlace, { nullable: true })
  @JoinColumn({ name: 'votingPlaceKey' })
  votingPlaceRef: VotingPlace

  // Texto legible del puesto ("NOMBRE — DIRECCIÓN, MUNICIPIO") y número de mesa
  @Column({ type: 'text', nullable: true })
  votingPlace: string | null

  @Column({ type: 'text', nullable: true })
  votingTable: string | null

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