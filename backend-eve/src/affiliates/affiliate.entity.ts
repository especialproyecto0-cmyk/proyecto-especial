import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Leader } from '../leaders/leader.entity.js'
import { VotingPlace } from '../voting-places/voting-place.entity.js'

export type PhotoStatus = 'pending' | 'uploaded' | 'approved' | 'rejected'
export type CrossStatus = 'not_crossed' | 'found' | 'not_found'

@Entity('affiliates')
export class Affiliate {
  @PrimaryColumn()
  personCedula: string

  @OneToOne(() => Person)
  @JoinColumn({ name: 'personCedula' })
  person: Person

  // Postgres NO indexa solo el lado que tiene la llave foránea (solo el lado
  // referenciado, que ya es PK) — sin este @Index, todo lo que filtra por
  // afiliados de un líder (el mapa, los reportes, "ver afiliados") recorre
  // la tabla entera cada vez, y son hasta 40 mil filas.
  @Index()
  @Column()
  leaderCedula: string

  @ManyToOne(() => Leader)
  @JoinColumn({ name: 'leaderCedula' })
  leader: Leader

  // Campos que llena el cruce contra el censo (CensusService).
  // votingPlaceKey enlaza con voting_places (dep-mun-zon-pue) para el mapa,
  // lo pone npm run import:puestos (ver scripts/import-puestos-excel.ts).
  @Index()
  @Column({ type: 'text', nullable: true })
  votingPlaceKey: string | null

  @ManyToOne(() => VotingPlace, { nullable: true })
  @JoinColumn({ name: 'votingPlaceKey' })
  votingPlaceRef: VotingPlace

  @Column({ type: 'text', nullable: true })
  votingDepartment: string | null

  @Column({ type: 'text', nullable: true })
  votingMunicipality: string | null

  // Zona (viene del CENZON del censo.dbf)
  @Column({ type: 'text', nullable: true })
  votingZone: string | null

  // Localidad (viene del DIVNOMLOC del divipol.dbf)
  @Column({ type: 'text', nullable: true })
  votingLocality: string | null

  // Nombre del puesto de votación
  @Column({ type: 'text', nullable: true })
  votingPlace: string | null

  @Column({ type: 'text', nullable: true })
  votingAddress: string | null

  // Número de mesa
  @Column({ type: 'text', nullable: true })
  votingTable: string | null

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

  // Quién tomó la decisión (Admin o Revisor) — cédula de su propio User, para
  // mostrar "Aprobado por X" sin adivinar. Nullable porque las fotos viejas,
  // de antes de este campo, nunca lo van a tener.
  @Column({ type: 'text', nullable: true })
  reviewedByCedula: string | null

  @ManyToOne(() => Person, { nullable: true })
  @JoinColumn({ name: 'reviewedByCedula' })
  reviewedByPerson: Person

  @CreateDateColumn()
  registeredAt: Date
}