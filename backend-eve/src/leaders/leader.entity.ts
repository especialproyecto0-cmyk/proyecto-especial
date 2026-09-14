import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Coordinator } from '../coordinators/coordinator.entity.js'

@Entity('leaders')
export class Leader {
    @PrimaryColumn()
    personCedula: string

    @OneToOne(() => Person)
    @JoinColumn({ name: 'personCedula' })
    person: Person

    // A qué Coordinador reporta este Líder
    @Column()
    coordinatorCedula: string

    @ManyToOne(() => Coordinator)
    @JoinColumn({ name: 'coordinatorCedula' })
    coordinator: Coordinator

    @CreateDateColumn()
    registeredAt: Date
}