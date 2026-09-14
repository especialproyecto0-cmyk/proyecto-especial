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
  email: string

  @Column({ nullable: true })
  address: string
}