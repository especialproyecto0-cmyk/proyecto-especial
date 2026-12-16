import { describe, it, expect, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { AuthService } from './auth.service.js';
import { JwtStrategy, LEADER_VIEW_OFF } from './jwt.strategy.js';
import { mockRepository } from '../../test/mock-repository.js';
import type { Leader } from '../leaders/leader.entity.js';
import type { Coordinator } from '../coordinators/coordinator.entity.js';
import type { UsersService } from '../users/users.service.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';
import type { TwoFactorService } from './two-factor.service.js';

// Hallazgo n.º 78: el coordinador que también es líder pasaba a su panel de líder pidiéndolo directo al servidor,
// aunque el Admin le tuviera apagado «Mis Líderes» (la regla estaba solo en la pantalla)
const me = {
  userId: 7,
  username: 'ana.coord',
  personCedula: '500',
  campaignId: 1,
  sessionId: 'sesion-de-este-equipo',
};

function auth(showLeaders: boolean | null, accountRole = 'coordinator') {
  const leaders = mockRepository<Leader>();
  const coordinators = mockRepository<Coordinator>();
  vi.mocked(leaders.existsBy).mockResolvedValue(true);
  vi.mocked(coordinators.existsBy).mockResolvedValue(true);
  vi.mocked(coordinators.findOneBy).mockResolvedValue(
    showLeaders === null
      ? null
      : ({ personCedula: '500', showLeaders } as Coordinator),
  );
  const usersService = {
    findByUsername: vi.fn().mockResolvedValue({
      username: me.username,
      role: accountRole,
      personCedula: '500',
      sessionVersion: 3,
    }),
  } as unknown as UsersService;
  const sign = vi.fn().mockReturnValue('pase');
  const tenancy = {
    findCampaign: () => ({ id: 1, name: 'C', type: 'normal' }),
    look: () => undefined,
  } as unknown as TenancyService;
  const service = new AuthService(
    usersService,
    { sign } as never,
    leaders,
    coordinators,
    tenancy,
    {} as TwoFactorService,
  );
  return { service, sign };
}

describe('cambiar de vista de coordinador a líder', () => {
  it('sin «Mis Líderes» prendido, no', async () => {
    const { service, sign } = auth(false);
    await expect(service.switchRole(me, 'leader')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.switchRole(me, 'leader')).rejects.toThrow(
      LEADER_VIEW_OFF,
    );
    expect(sign).not.toHaveBeenCalled();
  });

  it('con «Mis Líderes», sí, y el pase lleva la misma sesión de este equipo', async () => {
    const { service, sign } = auth(true);
    await expect(service.switchRole(me, 'leader')).resolves.toMatchObject({
      access_token: 'pase',
    });
    expect(sign).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'leader',
        sid: 'sesion-de-este-equipo',
        sv: 3,
      }),
    );
  });

  it('quien entra como líder y vuelve a su vista de líder, sí (no depende de «Mis Líderes»)', async () => {
    const { service } = auth(false, 'leader');
    await expect(service.switchRole(me, 'leader')).resolves.toMatchObject({
      access_token: 'pase',
    });
  });

  it('dando soporte no se cambia de vista (el pase nuevo perdería la marca de soporte)', async () => {
    const { service, sign } = auth(true);
    await expect(
      service.switchRole({ ...me, impersonatedBy: 'jorge.super' }, 'leader'),
    ).rejects.toThrow('Dando soporte');
    expect(sign).not.toHaveBeenCalled();
  });
});

describe('en cada pedido, el pase de líder de una cuenta de coordinador', () => {
  function strategy(
    showLeaders: boolean | undefined,
    accountRole = 'coordinator',
  ) {
    const usersService = {
      sessionState: vi.fn().mockResolvedValue({
        id: 7,
        role: accountRole,
        suspendedAt: null,
        sessionVersion: 3,
      }),
    } as unknown as UsersService;
    const tenancy = {
      currentCampaignId: () => 1,
      findCampaignFresh: () => Promise.resolve({ id: 1, active: true }),
    } as unknown as TenancyService;
    const query = vi
      .fn()
      .mockResolvedValue(showLeaders === undefined ? [] : [{ showLeaders }]);
    const dataSource = { query } as unknown as DataSource;
    return { s: new JwtStrategy(usersService, tenancy, dataSource), query };
  }
  const leaderPass = {
    sub: 7,
    username: 'ana.coord',
    role: 'leader',
    personCedula: '500',
    cid: 1,
    sv: 3,
  };

  it('deja de servir cuando el Admin apaga «Mis Líderes»', async () => {
    const { s } = strategy(false);
    await expect(s.validate(leaderPass)).rejects.toThrow(UnauthorizedException);
    await expect(s.validate(leaderPass)).rejects.toThrow(LEADER_VIEW_OFF);
  });

  it('sirve con «Mis Líderes», y no se revisa para quien es líder de cuenta', async () => {
    await expect(strategy(true).s.validate(leaderPass)).resolves.toMatchObject({
      role: 'leader',
    });
    const leader = strategy(false, 'leader');
    await expect(leader.s.validate(leaderPass)).resolves.toMatchObject({
      role: 'leader',
    });
    expect(leader.query).not.toHaveBeenCalled();
  });
});
