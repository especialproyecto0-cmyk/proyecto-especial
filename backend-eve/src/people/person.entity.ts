import { Entity, PrimaryColumn, Column } from 'typeorm'

@Entity('persons')
export class Person {
  @PrimaryColumn()
  cedula: string

  @Column()
  firstName: string

  @Column()
  lastName: string

  @Column({ nullable: true })
  phone: string

  @Column({ nullable: true })
  phone2: string // Segundo teléfono (TELEFONO2)

  @Column({ nullable: true })
  email: string

  @Column({ nullable: true })
  address: string

  @Column({ nullable: true })
  neighborhood: string // Barrio

  @Column({ nullable: true })
  municipality: string // Municipio de residencia (distinto del municipio de votación)

  @Column({ type: 'date', nullable: true })
  birthDate: string // Fecha de nacimiento (FECNAC)

  @Column({ nullable: true })
  sex: string // Sexo (SEXO) — mismo formato de Excel que Elector, texto libre
}