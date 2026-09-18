import { ForbiddenException } from '@nestjs/common';

export interface MapUser {
  role: 'admin' | 'coordinator' | 'leader' | string;
  personCedula: string;
}

export interface MapQuery {
  coordinatorCedula?: string;
  leaderCedula?: string;
}

// Qué afiliados puede ver cada rol en el mapa: un líder solo los suyos, un coordinador los de
// sus líderes (opcionalmente uno solo), el admin lo que pida. Misma regla que leaders.controller.
export function resolveMapScope(user: MapUser, query: MapQuery): MapQuery {
  const coordinatorCedula = query.coordinatorCedula?.trim() || undefined;
  const leaderCedula = query.leaderCedula?.trim() || undefined;

  if (user.role === 'leader') {
    if (leaderCedula && leaderCedula !== user.personCedula) {
      throw new ForbiddenException('No puedes ver los afiliados de otro líder');
    }
    return { leaderCedula: user.personCedula };
  }

  if (user.role === 'coordinator') {
    return leaderCedula ? { coordinatorCedula: user.personCedula, leaderCedula } : { coordinatorCedula: user.personCedula };
  }

  const scope: MapQuery = {};
  if (coordinatorCedula) scope.coordinatorCedula = coordinatorCedula;
  if (leaderCedula) scope.leaderCedula = leaderCedula;
  return scope;
}

export interface ScopeFilter {
  sql: string;
  params: unknown[];
  needsLeaderJoin: boolean;
}

// Traduce el alcance ya resuelto a un fragmento de WHERE. Es la MISMA regla de
// resolveMapScope, pero aplicada en la base en vez de en memoria — así el mapa
// puede agregar con SQL sin traerse los afiliados. Va aparte y es pura porque de
// ella depende que un líder no vea afiliados ajenos.
//
// paramOffset: cuántos parámetros ya lleva la consulta antes de este fragmento.
export function scopeFilter(scope: MapQuery, paramOffset = 0): ScopeFilter {
  const parts: string[] = [];
  const params: unknown[] = [];

  if (scope.coordinatorCedula) {
    params.push(scope.coordinatorCedula);
    parts.push(` AND l."coordinatorCedula" = $${paramOffset + params.length}`);
  }
  if (scope.leaderCedula) {
    params.push(scope.leaderCedula);
    parts.push(` AND a."leaderCedula" = $${paramOffset + params.length}`);
  }

  return { sql: parts.join(''), params, needsLeaderJoin: !!scope.coordinatorCedula };
}
