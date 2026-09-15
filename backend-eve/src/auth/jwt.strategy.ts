import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
    constructor() {
        super({
            // Busca el token en el header "Authorization: Bearer <token>"
            jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
            ignoreExpiration: false, // si el token expiró, lo rechaza
            secretOrKey: 'eve-dev-secret-cambiar-en-produccion', // debe ser IGUAL al de auth.module.ts
        });
    }

    // Esto se ejecuta automáticamente cuando el token es válido.
    // Lo que devolvemos aquí queda disponible como "req.user" en cualquier controller
    async validate(payload: any) {
        return {
            userId: payload.sub,
            username: payload.username,
            role: payload.role,
            personCedula: payload.personCedula,
        };
    }
}