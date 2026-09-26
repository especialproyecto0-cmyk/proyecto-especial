import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UsersService } from '../users/users.service.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
    constructor(private readonly usersService: UsersService) {
        super({
            // Busca el token en el header "Authorization: Bearer <token>"
            jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
            ignoreExpiration: false, // si el token expiró, lo rechaza
            secretOrKey: process.env.JWT_SECRET ?? 'eve-dev-secret-cambiar-en-produccion', // debe ser IGUAL al de auth.module.ts
        });
    }

    // Esto se ejecuta automáticamente en CADA petición con token válido.
    // Además de que el token en sí sea válido, confirmamos que la persona
    // TODAVÍA tenga credenciales — si el Admin le quitó el acceso (borró su
    // usuario en Credenciales), aunque su token siga siendo válido por tiempo,
    // aquí se rechaza de inmediato en la siguiente petición que haga.
    async validate(payload: any) {
        const stillHasAccess = await this.usersService.existsByUsername(payload.username);

        if (!stillHasAccess) {
            throw new UnauthorizedException('Tu acceso fue revocado');
        }

        return {
            userId: payload.sub,
            username: payload.username,
            role: payload.role,
            personCedula: payload.personCedula,
        };
    }
}