import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Leader } from './leader.entity.js';
import { Person } from '../people/person.entity.js';

interface CreateLeaderInput {
    cedula: string;
    firstName: string;
    lastName: string;
    phone?: string;
    email?: string;
    address?: string;
    coordinatorCedula: string; // obligatorio: un Líder SIEMPRE debe reportar a un Coordinador
}

@Injectable()
export class LeadersService {
    constructor(
        @InjectRepository(Leader)
        private readonly leadersRepository: Repository<Leader>,
        @InjectRepository(Person)
        private readonly peopleRepository: Repository<Person>,
    ) { }

    findAll(): Promise<Leader[]> {
        return this.leadersRepository.find({ relations: ['person', 'coordinator', 'coordinator.person'] });
    }

    // Trae todos los líderes de un coordinador específico
    findByCoordinator(coordinatorCedula: string): Promise<Leader[]> {
        return this.leadersRepository.find({
            where: { coordinatorCedula },
            relations: ['person'],
        });
    }

    async create(data: CreateLeaderInput): Promise<Leader> {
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

        const leader = this.leadersRepository.create({
            personCedula: person.cedula,
            coordinatorCedula: data.coordinatorCedula,
        });

        return this.leadersRepository.save(leader);
    }
}