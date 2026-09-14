import { Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, CreateDateColumn } from 'typeorm'
import { Person } from '../people/person.entity.js'
import { Leader } from '../leaders/leader.entity.js'

@Entity('affiliates')
export class Affiliate {
    @PrimaryColumn()
    personCedula: string

    @OneToOne(() => Person)
    @JoinColumn({ name: 'personCedula' })
    person: Person

    // A qué Líder reporta este Afiliado
    @Column()
    leaderCedula: string

    @ManyToOne(() => Leader)
    @JoinColumn({ name: 'leaderCedula' })
    leader: Leader

    // Campos que se llenan con el cruce contra el censo (por ahora quedan vacíos/nulos)
    @Column({ nullable: true })
    votingPlace: string // puesto de votación

    @Column({ nullable: true })
    votingTable: string // mesa

    // Campos de la verificación con foto
    @Column({ nullable: true })
    photoPath: string

    @Column({ default: false })
    verified: boolean

    @Column({ nullable: true })
    verifiedAt: Date

    @CreateDateColumn()
    registeredAt: Date
}