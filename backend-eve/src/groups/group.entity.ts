import { Entity, PrimaryColumn, Column } from 'typeorm'

@Entity('groups')
export class Group {
  @PrimaryColumn()
  code: string

  @Column()
  name: string
}