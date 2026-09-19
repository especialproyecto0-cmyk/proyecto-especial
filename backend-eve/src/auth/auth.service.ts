import { Injectable, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service.js';
import { UserRole } from '../users/user.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
  ) {}

  async login(username: string, password: string) {
    const user = await this.usersService.findByUsername(username);

    if (!user) {
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);

    if (!passwordMatches) {
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    }

    const payload = {
      sub: user.id,
      username: user.username,
      role: user.role,
      personCedula: user.personCedula,
    };

    const otherRole = await this.findOtherRole(user.role, user.personCedula);

    // Traemos la Persona completa (con findByUsername ya viene relations: ['person'])
    // para poder devolver su nombre real, no solo el username
    return {
      access_token: this.jwtService.sign(payload),
      user: {
        username: user.username,
        role: user.role,
        personCedula: user.personCedula,
        firstName: user.person?.firstName,
        lastName: user.person?.lastName,
        otherRole,
      },
    };
  }

  // Alguien como Adriana puede ser Coordinadora Y Líder a la vez (misma cédula,
  // dos filas en tablas distintas) — pero solo tiene UNA cuenta (una cédula =
  // un User). En vez de una segunda contraseña, le damos un botón "Cambiar
  // vista" que pide un token nuevo para el otro rol, ya probado contra la
  // tabla real — sin tocar en nada cómo funcionan los permisos por rol.
  async switchRole(currentUser: { userId: number; username: string; personCedula: string }, targetRole: UserRole) {
    const eligible = await this.isEligibleForRole(currentUser.personCedula, targetRole);
    if (!eligible) {
      throw new ForbiddenException('No tienes ese rol asignado');
    }

    const user = await this.usersService.findByUsername(currentUser.username);
    if (!user) {
      throw new UnauthorizedException('Tu acceso fue revocado');
    }

    const payload = {
      sub: currentUser.userId,
      username: currentUser.username,
      role: targetRole,
      personCedula: currentUser.personCedula,
    };

    const otherRole = await this.findOtherRole(targetRole, currentUser.personCedula);

    return {
      access_token: this.jwtService.sign(payload),
      user: {
        username: user.username,
        role: targetRole,
        personCedula: user.personCedula,
        firstName: user.person?.firstName,
        lastName: user.person?.lastName,
        otherRole,
      },
    };
  }

  // Solo coordinator <-> leader pueden alternarse así — admin/reviewer nunca
  // "cambian de vista" (por eso ninguno de los dos casos los contempla).
  private async isEligibleForRole(personCedula: string, role: UserRole): Promise<boolean> {
    if (role === 'coordinator') return this.coordinatorsRepository.existsBy({ personCedula });
    if (role === 'leader') return this.leadersRepository.existsBy({ personCedula });
    return false;
  }

  private async findOtherRole(role: UserRole, personCedula: string): Promise<UserRole | null> {
    if (role === 'coordinator') {
      const isAlsoLeader = await this.leadersRepository.existsBy({ personCedula });
      return isAlsoLeader ? 'leader' : null;
    }
    if (role === 'leader') {
      const isAlsoCoordinator = await this.coordinatorsRepository.existsBy({ personCedula });
      return isAlsoCoordinator ? 'coordinator' : null;
    }
    return null;
  }
}