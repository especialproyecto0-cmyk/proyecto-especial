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
