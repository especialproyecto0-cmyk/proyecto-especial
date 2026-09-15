import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

// Este guard simplemente le dice a NestJS "usa la estrategia JWT que registramos"
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {}