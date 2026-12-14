import { describe, it, expect, vi } from 'vitest';
import { DEFAULT_CHOICE } from '../tenancy/neutral-words.js';
import { LOOK_OFF } from '../tenancy/look.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { SecurityCodeGuard } from '../tenancy/security-code.guard.js';

describe('UsersController', () => {
  it('should be defined', () => {
    const controller = new UsersController({} as unknown as UsersService, {} as never, {} as never, {} as never);
    expect(controller).toBeDefined();
  });

  // Modo discreto (docs/adr/0011 y 0015): el «sigo aquí» trae cómo debe verse la app,
  // así quien está adentro ve el cambio del Super Admin sin volver a entrar
  it('el «sigo aquí» responde el plazo y el modo discreto de toda la app', async () => {
    const users = { touchLastSeen: vi.fn().mockResolvedValue(undefined) };
    const tenancy = {
      findCampaign: () => ({ id: 3, name: 'Edil', type: 'edil', discreet: false, discreetName: null }),
      look: () => ({ discreet: true, discreetName: null, neutralHost: 'registro.com', bare: false, icon: null, iconBase: null }),
    };
    const controller = new UsersController(users as never, {} as never, {} as never, tenancy as never);
    const res = await controller.heartbeat({ user: { personCedula: '1', campaignId: 3, accessUntil: null } }, {});
    expect(res).toEqual({
      ok: true,
      accessUntil: null,
      campaign: {
        id: 3,
        name: 'Edil',
        type: 'edil',
        censusEnabled: true,
        discreet: true,
        discreetName: 'Registro',
        neutralHost: 'registro.com',
        discreetBare: false,
        discreetIcon: null,
        discreetPhrase: null,
        discreetColor: null,
        discreetBackground: null,
        neutralWords: null,
        neutralWordsOn: false,
        neutralWordsPlan: null,
      },
    });
  });

  // Punto 94: las palabras neutras llegan con el «sigo aquí», solo a los roles marcados
  it('el «sigo aquí» trae las palabras neutras solo a los roles marcados', async () => {
    const users = { touchLastSeen: vi.fn().mockResolvedValue(undefined) };
    const words = { on: true, choice: DEFAULT_CHOICE, roles: ['leader'] };
    const tenancy = {
      findCampaign: () => ({ id: 3, name: 'Edil', type: 'edil' }),
      look: () => ({ ...LOOK_OFF, words }),
    };
    const controller = new UsersController(users as never, {} as never, {} as never, tenancy as never);
    const leader = await controller.heartbeat({ user: { personCedula: '1', campaignId: 3, role: 'leader' } }, {});
    expect(leader.campaign).toMatchObject({ neutralWords: { leader: 'promotor', coordinator: 'gestor' }, neutralWordsOn: true });
    const admin = await controller.heartbeat({ user: { personCedula: '2', campaignId: 3, role: 'admin' } }, {});
    expect(admin.campaign).toMatchObject({ neutralWords: null, neutralWordsOn: true });
    // El Admin sabe qué palabras ve la gente de calle y quiénes (la línea de Configuración); los demás no
    expect(admin.campaign.neutralWordsPlan).toMatchObject({ words: { leader: 'promotor' } });
    expect(leader.campaign.neutralWordsPlan).toBeNull();
  });

  // Dando soporte, el Super Admin entra como el Admin: el Admin no queda «en línea» (punto 50)
  it('el «sigo aquí» de una sesión de soporte no marca al Admin en línea', async () => {
    const users = { touchLastSeen: vi.fn().mockResolvedValue(undefined) };
    const tenancy = { findCampaign: () => ({ id: 3, name: 'Concejo', type: 'concejal' }), look: () => undefined };
    const controller = new UsersController(users as never, {} as never, {} as never, tenancy as never);
    const res = await controller.heartbeat({ user: { personCedula: '1', campaignId: 3, accessUntil: null, impersonatedBy: 'super' } }, {});
    expect(res.ok).toBe(true);
    expect(users.touchLastSeen).not.toHaveBeenCalled();
    await controller.heartbeat({ user: { personCedula: '1', campaignId: 3, accessUntil: null, impersonatedBy: null } }, {});
    expect(users.touchLastSeen).toHaveBeenCalledTimes(1);
  });

  // «BORRAR CREDENCIALES»: como los demás borrados grandes
  it('borrar todas las credenciales pide el código de seguridad y deja un respaldo antes', () => {
    const handler = UsersController.prototype.deleteAllAccess;
    expect(Reflect.getMetadata('__guards__', handler)).toContain(SecurityCodeGuard);
    expect(Reflect.getMetadata('eve:backup-before', handler)).toBe('Borrar credenciales');
    expect(Reflect.getMetadata('roles', handler)).toEqual(['admin']);
  });

  it('borra todas las cuentas menos las de Admin en una sola orden y dice cuántas', async () => {
    const execute = vi.fn().mockResolvedValue({ affected: 916 });
    const where = vi.fn().mockReturnValue({ execute });
    const qb = { delete: () => ({ from: () => ({ where }) }) };
    const service = new UsersService({ createQueryBuilder: () => qb } as never, {} as never);
    await expect(service.deleteAllAccess()).resolves.toEqual({ deleted: 916, recoverable: 0 });
    expect(where).toHaveBeenCalledWith('role <> :admin', { admin: 'admin' });
  });
});
