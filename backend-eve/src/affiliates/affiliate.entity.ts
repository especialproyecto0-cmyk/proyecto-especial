import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Leader } from '../leaders/leader.entity.js'
import { VotingPlace } from '../voting-places/voting-place.entity.js'
import { AFFILIATE_CEDULA_ORDER_INDEX } from '../people/person-search.js'

export type PhotoStatus = 'pending' | 'uploaded' | 'approved' | 'rejected'
export type CrossStatus = 'not_crossed' | 'found' | 'not_found'

// Motivo por el que un Pedagogo de Afiliados marcó a alguien para eliminar en
// campo (falleció, se mudó, ya no quiere participar...) — ver AffiliatePedagogyService.
// Estructurado a propósito (no nota libre) para que el Admin pueda ver el
// panorama de un vistazo, filtrar y exportar sin tener que leer una por una.
export type PedagogyFlagReason = 'fallecio' | 'no_vive_aqui' | 'otro_compromiso' | 'no_ubicado' | 'otro'

// Lo de un digitador en la planilla de un líder (cuántos lleva, cuándo fue el
// último): sin este índice, con meses de trabajo, se cruza su lista entera.
@Entity('affiliates')
@Index(['leaderCedula', 'enteredBy'])
// El de ordenar por cédula como número lo arma ensureSearchIndex (TypeORM no sabe armar uno así);
// synchronize: false para que tampoco lo borre al arrancar
@Index(AFFILIATE_CEDULA_ORDER_INDEX, { synchronize: false })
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

  // El camino a pie de la casa al puesto, como en Google Maps (Transporte ›
  // Distancia al puesto, ver transport-walk.service.ts). walkKey: la casa y el
  // puesto con que se midió (si cambia uno, se vuelve a medir). walkAt con
  // walkMeters null: Google no encontró camino.
  @Column({ type: 'int', nullable: true })
  walkMeters: number | null

  @Column({ type: 'int', nullable: true })
  walkSeconds: number | null

  @Column({ type: 'text', nullable: true })
  walkKey: string | null

  @Column({ type: 'timestamptz', nullable: true })
  walkAt: Date | null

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
  // de antes de este campo, nunca lo van a tener. Con índice, como toda
  // llave foránea a persons (ver reviewedByCedula en pedagogy-note.entity.ts).
  @Index()
  @Column({ type: 'text', nullable: true })
  reviewedByCedula: string | null

  @ManyToOne(() => Person, { nullable: true })
  @JoinColumn({ name: 'reviewedByCedula' })
  reviewedByPerson: Person

  @CreateDateColumn()
  registeredAt: Date

  // Marca de "para eliminar" que deja un Pedagogo de Afiliados en campo — NO
  // borra nada solo; es la lista que el Admin descarga, revisa en su Excel y
  // decide qué de verdad eliminar (ver AffiliatePedagogyService.confirmDeletions).
  // Los 5 campos van o vienen juntos (null = sin marcar).
  @Column({ type: 'text', nullable: true })
  pedagogyFlagReason: PedagogyFlagReason | null

  @Column({ type: 'text', nullable: true })
  pedagogyFlagComment: string | null

  @Column({ type: 'timestamp', nullable: true })
  pedagogyFlaggedAt: Date | null

  @Column({ type: 'text', nullable: true })
  pedagogyFlaggedByCedula: string | null

  @Column({ type: 'int', nullable: true })
  pedagogyFlaggedRoundId: number | null

  // Quién lo digitó, si fue un Digitador (ver DigitizersService): su usuario
  // (para que corrija solo lo suyo) y su nombre (para la ficha, aunque luego
  // se borre su cuenta). La fecha es registeredAt.
  @Index()
  @Column({ type: 'text', nullable: true })
  enteredBy: string | null

  @Column({ type: 'text', nullable: true })
  enteredByName: string | null
}