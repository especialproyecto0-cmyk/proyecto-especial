import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Coordinator } from '../coordinators/coordinator.entity.js'

export type ReviewStatus = 'pending' | 'approved' | 'rejected'

// Último estado de Pedagogía — se cachea aquí para no tener que calcular "la
// nota más reciente" cada vez que se lista a los líderes (ver PedagogyNote,
// que sí guarda el historial completo de visitas). null = nunca visitado.
export type PedagogyStatus = 'ok' | 'revisit' | 'flagged'

// Lo de un digitador con un coordinador (ver Affiliate)
@Entity('leaders')
@Index(['coordinatorCedula', 'enteredBy'])
export class Leader {
  @PrimaryColumn()
  personCedula: string

  @OneToOne(() => Person)
  @JoinColumn({ name: 'personCedula' })
  person: Person

  // Ver el mismo comentario en Affiliate.leaderCedula — Postgres no indexa
  // solo por tener la llave foránea.
  @Index()
  @Column()
  coordinatorCedula: string

  @ManyToOne(() => Coordinator)
  @JoinColumn({ name: 'coordinatorCedula' })
  coordinator: Coordinator

  // Estado de revisión del Admin sobre este Líder como persona (no sobre sus afiliados)
  @Column({ default: 'pending' })
  reviewStatus: ReviewStatus

  // Último resultado de Pedagogía (visita de campo a la casa del líder) — lo
  // actualiza PedagogyService cada vez que se agrega una nota nueva.
  @Column({ type: 'text', nullable: true })
  pedagogyStatus: PedagogyStatus | null

  @CreateDateColumn()
  registeredAt: Date

  // Quién lo digitó, si fue un Digitador (ver DigitizersService): su usuario
  // (para que corrija solo lo suyo) y su nombre (para la ficha, aunque luego
  // se borre su cuenta). La fecha es registeredAt.
  @Index()
  @Column({ type: 'text', nullable: true })
  enteredBy: string | null

  @Column({ type: 'text', nullable: true })
  enteredByName: string | null

  // Si digita su propia gente (punto 91; lo prende el Admin en Digitadores › Líderes que digitan):
  // 'on' prendido por él, 'off' apagado a mano (también si su coordinador es de confianza), null
  // sin nada propio (vale lo de su coordinador). digitFor: el coordinador que tenía al prenderlo o
  // apagarlo; si pasa a otro, lo propio deja de valer. Ver digitizers/leader-digit.rules.ts.
  @Column({ type: 'text', nullable: true })
  digitSetting: 'on' | 'off' | null

  @Column({ type: 'timestamptz', nullable: true })
  digitUntil: Date | null

  @Column({ type: 'text', nullable: true })
  digitFor: string | null
}