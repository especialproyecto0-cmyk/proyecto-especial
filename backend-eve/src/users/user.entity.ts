import { Entity, PrimaryGeneratedColumn, Column, OneToOne, JoinColumn } from 'typeorm'
import { Person } from '../people/person.entity.js'

export type UserRole = 'admin' | 'coordinator' | 'leader' | 'reviewer' | 'pedagogo'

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

    // Se actualiza cada vez que el frontend manda un "heartbeat" mientras la
    // persona tiene la página abierta. Si esta fecha es reciente (menos de ~1
    // minuto), consideramos que está "en línea" ahora mismo.
    @Column({ nullable: true })
    lastSeenAt: Date
}