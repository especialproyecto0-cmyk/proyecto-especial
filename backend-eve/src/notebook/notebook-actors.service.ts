import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { accessExpired } from '../auth/jwt.strategy.js';
import { User } from '../users/user.entity.js';
import { VISOR_EXPIRED, VISOR_GONE, VISOR_SUSPENDED, type NotebookActor } from './notebook-actor.js';

const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');

interface Row {
  id: number;
  username: string;
  suspendedAt: Date | null;
  accessUntil: Date | null;
  firstName: string | null;
  lastName: string | null;
}

// En cada pedido a «Mi libreta»: de quién es la libreta y quién la usa (ver notebook-actor.ts).
// El Visor usa la suya; su Auxiliar, la del Visor que le asignó el Admin (helperOf = la cédula de la
// persona del Visor, ver visor-aux.service.ts). Si ese Visor ya no está, está suspendido o se le
// venció el plazo de acceso (Credenciales › Plazo), el auxiliar tampoco puede trabajar en su libreta:
// el plazo del Visor alcanza a sus auxiliares (hallazgo n.º 105, decisión del 14 dic 2026).
@Injectable()
export class NotebookActors {
  constructor(@InjectRepository(User) private readonly usersRepository: Repository<User>) {}

  private async userRow(where: string, value: unknown): Promise<Row | undefined> {
    const [row] = (await this.usersRepository.query(
      `SELECT u.id, u.username, u."suspendedAt", u."accessUntil", p."firstName", p."lastName"
         FROM users u LEFT JOIN persons p ON p.cedula = u."personCedula" WHERE ${where} LIMIT 1`,
      [value],
    )) as Row[];
    return row;
  }

  async of(req: { user?: { userId?: unknown; role?: unknown; helperOf?: unknown } }): Promise<NotebookActor> {
    const userId = Number(req?.user?.userId);
    if (!Number.isInteger(userId) || userId <= 0) throw new BadRequestException('Usuario inválido');
    const me = await this.userRow(`u.id = $1`, userId);
    const myName = me ? fullName(me.firstName, me.lastName) || me.username : '';
    if (req.user?.role !== 'visor_aux') return { owner: userId, userId, name: myName, ownerName: myName, aux: false };
    const helperOf = typeof req.user?.helperOf === 'string' ? req.user.helperOf : '';
    const visor = helperOf ? await this.userRow(`u.role = 'viewer' AND u."personCedula" = $1`, helperOf) : undefined;
    if (!visor) throw new ForbiddenException(VISOR_GONE);
    if (visor.suspendedAt) throw new ForbiddenException(VISOR_SUSPENDED);
    if (accessExpired(visor)) throw new ForbiddenException(VISOR_EXPIRED);
    return { owner: visor.id, userId, name: myName, ownerName: fullName(visor.firstName, visor.lastName) || visor.username, aux: true };
  }
}
