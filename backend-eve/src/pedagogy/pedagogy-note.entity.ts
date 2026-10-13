import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm'
import { Leader } from '../leaders/leader.entity.js'
import type { PedagogyStatus } from '../leaders/leader.entity.js'
import { Person } from '../people/person.entity.js'

// Una fila por cada visita de campo a un Líder — nunca se sobreescribe, así
// queda el historial completo cuando toca "volver a verlo" varias veces.
@Entity('pedagogy_notes')
export class PedagogyNote {
  @PrimaryGeneratedColumn()
  id: number

  // Suelta (createForeignKeyConstraints: false) a propósito: "Borrar TODO"
  // conserva estas notas (y sus fotos) aunque borre al líder, y si luego se
  // vuelve a subir el Excel con la misma cédula, la nota se reconecta sola —
  // sin esto, un DELETE del líder hubiera reventado por la llave foránea.
  @Column()
  leaderCedula: string

  @ManyToOne(() => Leader, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'leaderCedula' })
  leader: Leader

  // El Pedagogo que hizo la visita (su propia cédula sintética, ver createPedagogo).
  // Con índice: es llave foránea a persons, y al borrar Personas (ej. "Borrar
  // TODO") Postgres revisa esta tabla por cada una — sin índice, con 30 mil
  // notas, "Borrar TODO" tardaba casi 2 minutos.
  @Index()
  @Column()
  reviewedByCedula: string

  @ManyToOne(() => Person)
  @JoinColumn({ name: 'reviewedByCedula' })
  reviewedByPerson: Person

  @Column({ type: 'text' })
  status: PedagogyStatus

  @Column({ type: 'boolean', nullable: true })
  hasPublicity: boolean | null

  @Column({ type: 'boolean', nullable: true })
  addressCorrect: boolean | null

  // La corrección que anotó el Pedagogo cuando addressCorrect/phoneCorrect
  // dieron "No" — se arma en el celular con un formulario guiado (vía,
  // número, cruce, complemento) para que siempre quede en el mismo formato,
  // nunca texto libre. *Applied marca si el Admin ya la aplicó a la Persona
  // real (ver PedagogyService.applyCorrections) — una vez aplicada, deja de
  // salir en "Correcciones pendientes" pero la nota en sí nunca se toca.
  @Column({ type: 'text', nullable: true })
  suggestedAddress: string | null

  @Column({ type: 'boolean', default: false })
  addressCorrectionApplied: boolean

  // Barrio de la dirección corregida (cuando el Pedagogo sí sabe la nueva).
  @Column({ type: 'text', nullable: true })
  suggestedNeighborhood: string | null

  // "No vive aquí": la dirección está mal y el Pedagogo no sabe la nueva (lo
  // que le dijeron va en la observación). En Correcciones sale aparte, para
  // averiguarla; addressCorrectionApplied = "Ya lo resolví". addressAtVisit es
  // la dirección que tenía el líder ese día: si después se corrige en su
  // ficha, el caso deja de salir solo.
  @Column({ type: 'boolean', default: false })
  addressUnknown: boolean

  @Column({ type: 'text', nullable: true })
  addressAtVisit: string | null

  @Column({ type: 'boolean', nullable: true })
  phoneCorrect: boolean | null

  @Column({ type: 'text', nullable: true })
  suggestedPhone: string | null

  @Column({ type: 'boolean', default: false })
  phoneCorrectionApplied: boolean

  // Igual que addressUnknown, para el teléfono: está mal (o no se pudo
  // confirmar) y el Pedagogo no sabe el correcto. phoneCorrectionApplied =
  // "Ya lo resolví"; phoneAtVisit es el número que tenía el líder ese día.
  @Column({ type: 'boolean', default: false })
  phoneUnknown: boolean

  @Column({ type: 'text', nullable: true })
  phoneAtVisit: string | null

  @Column({ type: 'text', nullable: true })
  notes: string | null

  // Llave de la foto en Amazon (no URL pública) — mismo esquema que
  // Affiliate.photoPath: foto privada con URL firmada bajo demanda.
  @Column({ type: 'text', nullable: true })
  leaderPhotoPath: string | null

  @Column({ type: 'text', nullable: true })
  housePhotoPath: string | null

  @CreateDateColumn()
  createdAt: Date
}
