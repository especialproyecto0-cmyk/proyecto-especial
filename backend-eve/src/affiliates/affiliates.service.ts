import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Affiliate } from './affiliate.entity.js';
import { Person } from '../people/person.entity.js';

interface CreateAffiliateInput {
    cedula: string;
    firstName: string;
    lastName: string;
    phone?: string;
    email?: string;
    address?: string;
    leaderCedula: string;
}

@Injectable()
export class AffiliatesService {
    constructor(
        @InjectRepository(Affiliate)
        private readonly affiliatesRepository: Repository<Affiliate>,
        @InjectRepository(Person)
        private readonly peopleRepository: Repository<Person>,
    ) { }

    findAll(): Promise<Affiliate[]> {
        return this.affiliatesRepository.find({ relations: ['person'] });
    }

    findByLeader(leaderCedula: string): Promise<Affiliate[]> {
        return this.affiliatesRepository.find({
            where: { leaderCedula },
            relations: ['person'],
        });
    }

    // Busca un afiliado puntual por su cédula (lo usamos para validar pertenencia)
    findOne(personCedula: string): Promise<Affiliate | null> {
        return this.affiliatesRepository.findOneBy({ personCedula });
    }

    async create(data: CreateAffiliateInput): Promise<Affiliate> {
        let person = await this.peopleRepository.findOneBy({ cedula: data.cedula });

        if (!person) {
            person = this.peopleRepository.create({
                cedula: data.cedula,
                firstName: data.firstName,
                lastName: data.lastName,
                phone: data.phone,
                email: data.email,
                address: data.address,
            });
            await this.peopleRepository.save(person);
        }

        const affiliate = this.affiliatesRepository.create({
            personCedula: person.cedula,
            leaderCedula: data.leaderCedula,
        });

        return this.affiliatesRepository.save(affiliate);
    }

    async verify(personCedula: string, photoPath: string): Promise<Affiliate | null> {
        await this.affiliatesRepository.update(
            { personCedula },
            { photoPath, verified: true, verifiedAt: new Date() },
        );

        return this.affiliatesRepository.findOne({
            where: { personCedula },
            relations: ['person'],
        });
    }
}