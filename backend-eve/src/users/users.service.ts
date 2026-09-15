import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from './user.entity.js';

interface CreateUserInput {
  personCedula: string;
  username: string;
  password: string;
  role: UserRole;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  findAll(): Promise<User[]> {
    return this.usersRepository.find({ relations: ['person'] });
  }

  // Ahora trae también la Persona relacionada, necesaria para mostrar el nombre en el login
  findByUsername(username: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { username },
      relations: ['person'],
    });
  }

  async create(data: CreateUserInput): Promise<User> {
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