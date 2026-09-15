import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service.js';

@Injectable()
export class AuthService {
    constructor(
        private readonly usersService: UsersService,
        private readonly jwtService: JwtService,
    ) { }

    async login(username: string, password: string) {
        const user = await this.usersService.findByUsername(username);

        if (!user) {
            // Mensaje genérico a propósito: no le decimos al atacante
            // si falló el usuario o la contraseña, por seguridad
            throw new UnauthorizedException('Usuario o contraseña incorrectos');
        }

        const passwordMatches = await bcrypt.compare(password, user.passwordHash);

        if (!passwordMatches) {
            throw new UnauthorizedException('Usuario o contraseña incorrectos');
        }

        // El "payload" es la información que va DENTRO del token
        // (no metemos la contraseña aquí, nunca)
        const payload = {
            sub: user.id, // "sub" (subject) es el estándar para el id del usuario
            username: user.username,
            role: user.role,
            personCedula: user.personCedula,
        };

        return {
            access_token: this.jwtService.sign(payload),
            user: {
                username: user.username,
                role: user.role,
                personCedula: user.personCedula,
            },
        };
    }
}