import { Entity, PrimaryGeneratedColumn, Column, OneToOne, JoinColumn } from 'typeorm'
import { Person } from '../people/person.entity.js'

export type UserRole = 'admin' | 'coordinator' | 'leader'

@Entity('users')
export class User {
    @PrimaryGeneratedColumn()
    id: number

    @Column()
    personCedula: string

    @OneToOne(() => Person)
    @JoinColumn({ name: 'personCedula' })
    person: Person

    @Column({ unique: true })
    username: string

    @Column()
    passwordHash: string

    @Column()
    role: UserRole
}