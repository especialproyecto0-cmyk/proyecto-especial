import { ForbiddenException } from '@nestjs/common';
import { resolveMapScope, scopeFilter } from './map-scope.js';

describe('resolveMapScope', () => {
  it('líder: siempre su propia cédula', () => {
    expect(resolveMapScope({ role: 'leader', personCedula: 'L1' }, {})).toEqual({ leaderCedula: 'L1' });
    expect(resolveMapScope({ role: 'leader', personCedula: 'L1' }, { leaderCedula: 'L1' })).toEqual({ leaderCedula: 'L1' });
  });

  it('líder pidiendo otro líder -> 403', () => {
    expect(() => resolveMapScope({ role: 'leader', personCedula: 'L1' }, { leaderCedula: 'L2' })).toThrow(ForbiddenException);
  });

  it('coordinador: su cédula fija, líder opcional', () => {
    expect(resolveMapScope({ role: 'coordinator', personCedula: 'C1' }, { coordinatorCedula: 'C2', leaderCedula: 'L1' })).toEqual({
      coordinatorCedula: 'C1',
      leaderCedula: 'L1',
    });
    expect(resolveMapScope({ role: 'coordinator', personCedula: 'C1' }, {})).toEqual({ coordinatorCedula: 'C1' });
  });

  it('admin: filtros libres', () => {
    expect(resolveMapScope({ role: 'admin', personCedula: 'A' }, { coordinatorCedula: 'C1' })).toEqual({ coordinatorCedula: 'C1' });
    expect(resolveMapScope({ role: 'admin', personCedula: 'A' }, {})).toEqual({});
  });

  it('ignora filtros vacíos', () => {
    expect(resolveMapScope({ role: 'admin', personCedula: 'A' }, { coordinatorCedula: '', leaderCedula: '' })).toEqual({});
  });
});

describe('scopeFilter', () => {
  it('sin alcance no filtra nada — es el admin viendo todo', () => {
    expect(scopeFilter({})).toEqual({ sql: '', params: [], needsLeaderJoin: false });
  });

  it('filtra por líder directo sobre affiliates, sin join', () => {
    const f = scopeFilter({ leaderCedula: 'L1' });
    expect(f.sql).toBe(' AND a."leaderCedula" = $1');
    expect(f.params).toEqual(['L1']);
    expect(f.needsLeaderJoin).toBe(false);
  });

  it('filtra por coordinador a través de leaders, y pide el join', () => {
    const f = scopeFilter({ coordinatorCedula: 'C1' });
    expect(f.sql).toBe(' AND l."coordinatorCedula" = $1');
    expect(f.params).toEqual(['C1']);
    expect(f.needsLeaderJoin).toBe(true);
  });

  it('combina coordinador y líder — un coordinador mirando a uno de los suyos', () => {
    const f = scopeFilter({ coordinatorCedula: 'C1', leaderCedula: 'L1' });
    expect(f.sql).toBe(' AND l."coordinatorCedula" = $1 AND a."leaderCedula" = $2');
    expect(f.params).toEqual(['C1', 'L1']);
    expect(f.needsLeaderJoin).toBe(true);
  });

  it('respeta el desplazamiento cuando ya hay parámetros antes', () => {
    const f = scopeFilter({ leaderCedula: 'L1' }, 3);
    expect(f.sql).toBe(' AND a."leaderCedula" = $4');
  });
});
