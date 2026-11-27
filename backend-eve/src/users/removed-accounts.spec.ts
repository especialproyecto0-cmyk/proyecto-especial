import { describe, expect, it, vi } from 'vitest';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { RemovedAccountsService } from './removed-accounts.service.js';
import {
  RECOVERABLE_ROLES,
  accessUntilOf,
  assignedText,
  didText,
  goneText,
  isRecoverable,
  nameKey,
  rolesOf,
  splitSaved,
} from './removed-accounts.rules.js';
import { UsersService } from './users.service.js';

// «Eliminados» (punto 49, ADR 0013): recuperar una cuenta de staff con su mismo usuario e historial

describe('Eliminados · qué cuentas se guardan', () => {
  it('solo las de staff sin cédula real: nunca líderes, coordinadores, Admin ni encargado de punto', () => {
    for (const role of ['reviewer', 'pedagogo', 'pedagogo_afiliados', 'supervisor', 'viewer', 'visor_aux', 'llamador', 'digitador', 'ayudante'])
      expect(isRecoverable(role), role).toBe(true);
    for (const role of ['leader', 'coordinator', 'admin', 'encargado_punto', undefined]) expect(isRecoverable(role), String(role)).toBe(false);
    expect(RECOVERABLE_ROLES).toHaveLength(9);
  });

  it('Credenciales ve las suyas y Digitadores las del equipo de digitación', () => {
    expect(rolesOf('credentials')).not.toContain('digitador');
    expect(rolesOf('team')).toEqual(['digitador', 'ayudante']);
  });
});

describe('Eliminados · «Ya existió»: el mismo nombre aunque se escriba distinto', () => {
  it('sin tildes, en mayúsculas y con un solo espacio', () => {
    expect(nameKey('María ', ' Gómez  Ruiz')).toBe('MARIA GOMEZ RUIZ');
    expect(nameKey('MARIA', 'GOMEZ')).toBe(nameKey('maría', 'gómez'));
    expect(nameKey('Peña', '')).toBe('PENA');
    expect(nameKey(undefined, null)).toBe('');
  });
});

describe('Eliminados · lo que hizo y lo que tiene', () => {
  it('cada rol cuenta lo suyo, en español y con plural', () => {
    expect(didText('pedagogo', { visits: 42 })).toEqual(['42 visitas']);
    expect(didText('pedagogo', { visits: 1 })).toEqual(['1 visita']);
    expect(didText('llamador', { calls: 1310 })).toEqual(['1.310 llamadas']);
    expect(didText('pedagogo_afiliados', { photos: 95 })).toEqual(['95 fotos']);
    expect(didText('reviewer', { reviews: 3 })).toEqual(['3 fotos revisadas']);
    expect(didText('digitador', { typed: 20 })).toEqual(['20 personas digitadas']);
    expect(didText('viewer', {})).toEqual(['Solo consultaba']);
    expect(didText('viewer', { notes: 2 })).toEqual(['2 notas en su libreta']);
    expect(didText('supervisor', { visits: 9 })).toEqual([]);
    expect(didText('pedagogo', {})).toEqual([]);
  });

  it('lo asignado: coordinadores y líderes', () => {
    expect(assignedText({ coordinators: 3, leaders: 1 })).toEqual(['3 coordinadores', '1 líder']);
    expect(assignedText({})).toEqual([]);
  });

  it('al digitador le vuelve lo que todavía existe, y se dice lo que ya no está', () => {
    const split = splitSaved(
      { coordinators: ['C1', 'C2', 'C1'], leaders: ['L1', 'L2', 'L3', 7] },
      { coordinators: new Set(['C1']), leaders: new Set(['L1', 'L3']) },
    );
    expect(split).toEqual({ coordinators: ['C1'], leaders: ['L1', 'L3'], goneCoordinators: 1, goneLeaders: 1 });
    expect(goneText(split)).toEqual(['1 coordinador ya no está en la campaña', '1 líder ya no está en la campaña']);
    expect(goneText({ goneCoordinators: 0, goneLeaders: 2 })).toEqual(['2 líderes ya no están en la campaña']);
    expect(splitSaved(null, { coordinators: new Set(), leaders: new Set() })).toEqual({ coordinators: [], leaders: [], goneCoordinators: 0, goneLeaders: 0 });
  });
});

describe('Eliminados · «Acceso hasta» al recuperar', () => {
  const now = new Date('2026-11-17T12:00:00Z');
  it('sin plazo, o por lo menos 1 hora desde ahora', () => {
    expect(accessUntilOf(undefined, now)).toBeNull();
    expect(accessUntilOf('', now)).toBeNull();
    expect(accessUntilOf('2026-11-20T12:00:00Z', now)).toEqual(new Date('2026-11-20T12:00:00Z'));
    expect(() => accessUntilOf('2026-11-17T12:30:00Z', now)).toThrow('1 hora');
    expect(() => accessUntilOf('mañana', now)).toThrow('no es válida');
  });
});

describe('Eliminados · eliminar una cuenta', () => {
  it('la de staff queda en Eliminados; la de un líder se borra como siempre', async () => {
    const archive = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue(undefined);
    const users = { findOneBy: vi.fn() };
    const service = new UsersService({ ...users, remove } as never, {} as never, undefined, undefined, { archive } as never);

    users.findOneBy.mockResolvedValueOnce({ id: 4, personCedula: 'PED-1', role: 'pedagogo' });
    await expect(service.deleteByPersonCedula('PED-1')).resolves.toEqual({ deleted: true, personCedula: 'PED-1', recoverable: true });
    expect(archive).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();

    users.findOneBy.mockResolvedValueOnce({ id: 5, personCedula: '1002000001', role: 'leader' });
    await expect(service.deleteByPersonCedula('1002000001')).resolves.toEqual({ deleted: true, personCedula: '1002000001', recoverable: false });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(archive).toHaveBeenCalledTimes(1);
  });

  it('«Borrar TODAS las credenciales» deja las de staff en Eliminados', async () => {
    const archiveAllButAdmins = vi.fn().mockResolvedValue({ deleted: 40, recoverable: 6 });
    const service = new UsersService({} as never, {} as never, undefined, undefined, { archiveAllButAdmins } as never);
    await expect(service.deleteAllAccess()).resolves.toEqual({ deleted: 40, recoverable: 6 });
  });
});

describe('Eliminados · qué impide recuperar', () => {
  const row = (over: Record<string, unknown>) => ({
    id: 9,
    userId: 31,
    personCedula: 'DIG-1',
    username: 'ana.digitador',
    role: 'digitador',
    firstName: 'ANA',
    lastName: 'TORRES',
    digitizerScope: 'affiliates',
    helperOf: null,
    sessionVersion: 0,
    assignments: { coordinators: ['C1'], leaders: ['L1', 'L2'] },
    removedAt: new Date('2026-10-03T15:00:00Z'),
    removedBy: 'qa.admin',
    removedByName: 'ADMIN DE PRUEBA',
    via: 'una',
    ...over,
  });
  const make = (found: Record<string, unknown>, opts: { digitadores?: number; quota?: number; coordinatorExists?: boolean; active?: boolean } = {}) => {
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM coordinators WHERE "personCedula" = ANY')) return (params[0] as string[]).map((c) => ({ c }));
      if (sql.includes('FROM leaders WHERE "personCedula" = ANY')) return (params[0] as string[]).filter((l) => l !== 'L2').map((c) => ({ c }));
      if (sql.includes('SELECT 1 FROM coordinators')) return opts.coordinatorExists ? [{}] : [];
      if (sql.includes('FROM persons')) return [{ cedula: 'C9', firstName: 'LUIS', lastName: 'CASTRO' }];
      return [];
    });
    const removed = { findOneBy: vi.fn().mockResolvedValue(found), manager: { query } };
    const users = { count: vi.fn().mockResolvedValue(opts.digitadores ?? 0) };
    const tenancy = { findCampaign: () => ({ digitizerQuota: opts.quota ?? 0 }), isUsernameActive: vi.fn().mockResolvedValue(!!opts.active) };
    return new RemovedAccountsService(users as never, removed as never, tenancy as never);
  };
  const inCampaign = <T>(fn: () => Promise<T>) => tenantStorage.run({ campaignId: 1, dataSource: {} as never }, fn);

  it('un digitador con el cupo lleno no se puede recuperar; lo que ya no existe se dice', async () => {
    const full = await inCampaign(() => make(row({}), { digitadores: 2, quota: 2 }).preview('team', 9));
    expect(full.blocked).toContain('Ya tienes los 2 digitadores del cupo');
    expect(full.back).toEqual(['1 coordinador', '1 líder']);
    expect(full.notBack).toEqual(['1 líder ya no está en la campaña']);

    const ok = await inCampaign(() => make(row({}), { digitadores: 1, quota: 2 }).preview('team', 9));
    expect(ok.blocked).toBeNull();
  });

  it('un ayudante sin su coordinador, no; con él, vuelve como su ayudante', async () => {
    const helper = row({ role: 'ayudante', personCedula: 'AYU-1', helperOf: 'C9', assignments: null, username: 'luis.castro.ay1' });
    const gone = await inCampaign(() => make(helper, { coordinatorExists: false }).preview('team', 9));
    expect(gone.blocked).toBe('Su coordinador ya no está en la campaña.');
    const there = await inCampaign(() => make(helper, { coordinatorExists: true }).preview('team', 9));
    expect(there.blocked).toBeNull();
    expect(there.back).toEqual(['Ayudante de LUIS CASTRO']);
  });

  it('si su usuario ya lo tiene otra cuenta, no se recupera (nunca dos con el mismo)', async () => {
    const taken = await inCampaign(() => make(row({ role: 'pedagogo', assignments: null }), { active: true }).preview('credentials', 9));
    expect(taken.blocked).toContain('ya lo tiene otra cuenta');
    await expect(inCampaign(() => make(row({ role: 'pedagogo', assignments: null }), { active: true }).recover('credentials', 9))).rejects.toThrow(
      'ya lo tiene otra cuenta',
    );
  });

  it('recuperar un Visor pide el código de seguridad (con su contraseña nueva se leen sus notas)', async () => {
    const visor = row({ role: 'viewer', personCedula: 'VIS-1', assignments: null, username: 'vera.visor' });
    const pre = await inCampaign(() => make(visor).preview('credentials', 9));
    expect(pre.needsCode).toBe(true);
    // Sin el servicio del código no se recupera nunca
    await expect(inCampaign(() => make(visor).recover('credentials', 9, {}))).rejects.toThrow('Falta el código de seguridad');
    const codes = { assert: vi.fn().mockRejectedValue(new Error('Código de seguridad incorrecto')) };
    const service = make(visor);
    (service as unknown as { securityCodes: unknown }).securityCodes = codes;
    await expect(inCampaign(() => service.recover('credentials', 9, { specialCode: 'malo' }))).rejects.toThrow('Código de seguridad incorrecto');
    expect(codes.assert).toHaveBeenCalledWith('malo');
    // Las demás no lo piden
    const other = await inCampaign(() => make(row({ role: 'pedagogo', assignments: null })).preview('credentials', 9));
    expect(other.needsCode).toBe(false);
  });

  it('una que ya no está en Eliminados avisa claro', async () => {
    await expect(inCampaign(() => make(null as never).preview('credentials', 9))).rejects.toThrow('ya no está en Eliminados');
    await expect(inCampaign(() => make(null as never).preview('credentials', 'x'))).rejects.toThrow('ya no está en Eliminados');
  });
});
