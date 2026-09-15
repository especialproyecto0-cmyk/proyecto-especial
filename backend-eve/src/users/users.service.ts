import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from './user.entity.js';

interface CreateUserInput {
    personCedula: string;
    username: string;
    password: string; // texto plano, se hashea aquí adentro
    role: UserRole;
}

@Injectable()
export class UsersService {
    constructor(
        @InjectRepository(User)
        private readonly usersRepository: Repository<User>,
    ) { }

    findAll(): Promise<User[]> {
        return this.usersRepository.find({ relations: ['person'] });
    }

    // Usado por el login: busca un usuario por su username
    findByUsername(username: string): Promise<User | null> {
        return this.usersRepository.findOneBy({ username });
    }

    async create(data: CreateUserInput): Promise<User> {
        // 10 es el "costo" del hash: entre más alto, más lento pero más seguro.
        // 10 es el estándar recomendado, un buen balance entre seguridad y velocidad
        const passwordHash = await bcrypt.hash(data.password, 10);

        const user = this.usersRepository.create({
            personCedula: data.personCedula,
            username: data.username,
            passwordHash,
            role: data.role,
        });

        return this.usersRepository.save(user);
    }
}