import { ForbiddenException } from '@nestjs/common';
import { resolveMapScope } from './map-scope.js';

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
