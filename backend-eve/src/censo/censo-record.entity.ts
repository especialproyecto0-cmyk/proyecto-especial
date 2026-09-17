import { Entity, PrimaryColumn, Column, Index } from 'typeorm'

// Una fila de Censo.DBF: a qué puesto y mesa le corresponde votar a una cédula.
// Se llena con `npm run import:censo`.
@Entity('censo')
export class CensoRecord {
  @PrimaryColumn()
  cedula: string

  @Index()
  @Column()
  votingPlaceKey: string

  @Column({ type: 'integer' })
  mesa: number
}
