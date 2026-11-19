import { describe, it, expect } from 'vitest';
import { authorOf, byLabel, canChange, notesOf, notesWhere, type NotebookActor } from './notebook-actor.js';
import { auxPersonName, auxUsernameBase } from './visor-aux.rules.js';
import { auxRouteAllowed } from '../auth/roles.guard.js';

// El Auxiliar del Visor (docs/contexto.md, punto 60; ADR 0014)

const visor: NotebookActor = { owner: 7, userId: 7, name: 'Carlos Pérez', ownerName: 'Carlos Pérez', aux: false };
const ana: NotebookActor = { owner: 7, userId: 12, name: 'Ana Rojas', ownerName: 'Carlos Pérez', aux: true };

describe('Auxiliar del Visor · quién ve y cambia qué', () => {
  it('el Visor ve todas las notas de su libreta; el auxiliar, solo las suyas', () => {
    expect(notesOf(visor)).toBe(7);
    expect(notesOf(ana)).toEqual({ owner: 7, author: 12 });
    const params: unknown[] = [7, 'x'];
    expect(notesWhere(7, 'n.', params)).toBe('n."ownerUserId" = $1');
    expect(params).toEqual([7, 'x']);
    expect(notesWhere({ owner: 7, author: 12 }, 'n.', params)).toBe('n."ownerUserId" = $1 AND n."authorUserId" = $3');
    expect(params).toEqual([7, 'x', 12]);
  });

  it('el auxiliar cambia y borra solo lo que creó; el Visor, todo', () => {
    expect(canChange(ana, 12)).toBe(true);
    expect(canChange(ana, null)).toBe(false);
    expect(canChange(ana, 99)).toBe(false);
    expect(canChange(visor, null)).toBe(true);
    expect(canChange(visor, 12)).toBe(true);
  });

  it('lo nuevo del auxiliar lleva su nombre; lo del Visor, nada (como lo de antes)', () => {
    expect(authorOf(ana)).toEqual({ authorUserId: 12, authorName: 'Ana Rojas' });
    expect(authorOf(visor)).toEqual({ authorUserId: null, authorName: null });
    expect(byLabel(visor, { authorUserId: 12, authorName: 'Ana Rojas' })).toBe('Ana Rojas');
    expect(byLabel(visor, { authorUserId: null })).toBeNull();
    expect(byLabel(ana, { authorUserId: 12 })).toBe('tú');
    expect(byLabel(ana, { authorUserId: null })).toBe('Carlos Pérez');
    expect(byLabel(ana, { authorUserId: 30, authorName: 'Luis Mora' })).toBe('Luis Mora');
  });

  it('su nombre y su usuario', () => {
    expect(auxPersonName('ANA ROJAS', 1, { firstName: 'CARLOS', lastName: 'PÉREZ GIL' })).toEqual({ firstName: 'ANA', lastName: 'ROJAS' });
    expect(auxPersonName('', 2, { firstName: 'CARLOS', lastName: 'PÉREZ GIL' })).toEqual({ firstName: 'AUXILIAR 2', lastName: 'DE CARLOS PÉREZ' });
    expect(auxUsernameBase({ firstName: 'Carlos', lastName: 'Pérez Gil', username: 'carlos.visor' })).toBe('carlos.perez');
    expect(auxUsernameBase({ username: 'carlos.visor2' })).toBe('carlos');
    expect(auxUsernameBase({})).toBe('visor');
  });

  it('solo usa la libreta, su latido y entrar o salir (ni las rutas sin @Roles)', () => {
    expect(auxRouteAllowed('GET', '/notebook/today')).toBe(true);
    expect(auxRouteAllowed('POST', '/notebook/meetings/3/marks')).toBe(true);
    expect(auxRouteAllowed('PATCH', '/users/heartbeat')).toBe(true);
    expect(auxRouteAllowed('POST', '/auth/logout')).toBe(true);
    expect(auxRouteAllowed('GET', '/affiliates/report-data')).toBe(false);
    expect(auxRouteAllowed('GET', '/persons/123')).toBe(false);
    expect(auxRouteAllowed('GET', '/visor-aux')).toBe(false);
    expect(auxRouteAllowed('GET', '/notebookx')).toBe(false);
  });
});
