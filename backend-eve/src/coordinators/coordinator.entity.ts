import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Group } from '../groups/group.entity.js'

@Entity('coordinators')
export class Coordinator {
  // La cédula de la persona es también la llave primaria de este registro
  @PrimaryColumn()
  personCedula: string

  // Relación 1 a 1: este Coordinador ES esa Persona
  @OneToOne(() => Person)
  @JoinColumn({ name: 'personCedula' }) // usa la columna personCedula como el enlace
  person: Person

  // Relación muchos a 1: muchos Coordinadores pueden pertenecer al mismo Grupo.
  // Ver el mismo comentario en Affiliate.leaderCedula — Postgres no indexa
  // solo por tener la llave foránea.
  @Index()
  @Column({ nullable: true })
  groupCode?: string

  @ManyToOne(() => Group)
  @JoinColumn({ name: 'groupCode' })
  group: Group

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

  // Lo que ve con su cuenta de coordinador (Cargas › Digitadores ›
  // Coordinadores; todo empieza apagado): si puede digitar los afiliados de
  // sus líderes y hasta cuándo, si ve lo que no entró y por qué, si ve «Mis
  // Líderes», y quién verifica lo que digita (un digitador con el permiso
  // «Verificar», por su usuario). Ver coordinator-digit.service.ts.
  @Column({ default: false })
  digitEnabled: boolean

  @Column({ type: 'timestamptz', nullable: true })
  digitUntil: Date | null

  @Column({ default: false })
  showRejected: boolean

  @Column({ default: false })
  showLeaders: boolean

  @Index()
  @Column({ type: 'text', nullable: true })
  verifier: string | null

  // Coordinador de confianza (punto 91): todos sus líderes digitan su propia gente, también los
  // que se le agreguen después, hasta leadersDigitUntil (null: sin fecha límite). A uno solo se
  // le puede apagar a mano (Leader.digitSetting = 'off').
  @Column({ default: false })
  leadersDigit: boolean

  @Column({ type: 'timestamptz', nullable: true })
  leadersDigitUntil: Date | null
}