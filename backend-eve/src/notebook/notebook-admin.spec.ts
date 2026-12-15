import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NotebookAdminService } from './notebook-admin.service.js';
import { NotebookAdminController } from './notebook-admin.controller.js';
import { InMemoryLoginAttempts } from '../auth/login-attempts.service.js';

// Una tabla de accesos en memoria, con lo que usa el servicio (find, findOne, update con until > ahora, save, count)
function accessTable() {
  const rows: any[] = [];
  const matches = (r: any, where: any) =>
    Object.entries(where).every(([k, v]: [string, any]) => {
      if (v && typeof v === 'object' && v._type === 'moreThan') return r[k] > v._value;
      if (v && typeof v === 'object' && v._type === 'isNull') return r[k] === null || r[k] === undefined;
      if (v && typeof v === 'object' && v._type) throw new Error(`operador sin probar: ${v._type}`);
      return r[k] === v;
    });
  return {
    rows,
    repo: {
      query: vi.fn().mockResolvedValue([{ total: 14, pending: 3, lastAt: null }]),
      find: vi.fn(async ({ where }: any) => rows.filter((r) => matches(r, where))),
      findOne: vi.fn(async ({ where }: any) => rows.filter((r) => matches(r, where)).sort((a, b) => b.until - a.until)[0] ?? null),
      count: vi.fn(async ({ where }: any) => rows.filter((r) => matches(r, where)).length),
      update: vi.fn(async (where: any, patch: any) => {
        for (const r of rows.filter((x) => matches(x, where))) Object.assign(r, patch);
        return { affected: 1 };
      }),
      create: vi.fn((x: object) => x),
      save: vi.fn(async (x: any) => {
        const row = { id: rows.length + 1, openedAt: new Date(), ...x };
        rows.push(row);
        return row;
      }),
    } as any,
  };
}

const VISOR = { id: 7, username: 'visor', name: 'VICTOR VISOR', suspended: false, meetings: 2, notes: 14 };
const ADMIN = { userId: 1, username: 'admin', sessionId: 's1' };
const NOW = new Date('2026-11-09T20:00:00Z');

function setup({ visors = [VISOR] } = {}) {
  const users = { query: vi.fn(async (_sql: string, params: unknown[]) => (params.length ? visors.filter((v) => v.id === params[0]) : visors)) } as any;
  const access = accessTable();
  const notebook = {
    notes: vi.fn().mockResolvedValue({ rows: [{ id: 1, text: 'secreto' }], total: 1 }),
    notesByPerson: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    personNotesPage: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    personSummary: vi.fn().mockResolvedValue({
      notes: { total: 2, pending: [{ text: 'secreto' }], latest: [{ text: 'secreto' }] },
      meetings: { total: 4, went: 3 },
      photos: { total: 1 },
      leaders: null,
    }),
    personMeetings: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    personPhotos: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
  } as any;
  const meetings = {
    list: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    detail: vi.fn().mockResolvedValue({ meeting: { id: 3 } }),
    pick: vi.fn().mockResolvedValue([]),
  } as any;
  const tenancy = { currentSecurityCode: () => '482913', currentCampaignId: () => 5 } as any;
  const service = new NotebookAdminService(users, access.repo, notebook, meetings, new InMemoryLoginAttempts() as any, tenancy);
  return { service, access, notebook, meetings };
}

describe('Libreta del Visor (Admin): las reuniones para mirar', () => {
  it('lista y detalle van con el Visor que se escogió', async () => {
    const { service, meetings } = setup();
    await service.meetingsList(7, { search: 'sur' });
    await service.meeting(7, 3);
    expect(meetings.list).toHaveBeenCalledWith(7, { search: 'sur' });
    expect(meetings.detail).toHaveBeenCalledWith(7, 3);
  });

  it('un usuario que no es Visor: «no se encontró»', async () => {
    const { service, meetings } = setup();
    await expect(service.meetingsList(99, {})).rejects.toBeInstanceOf(NotFoundException);
    expect(meetings.list).not.toHaveBeenCalled();
  });

  it('en la ficha: las reuniones y solo cuántas notas (sin el texto)', async () => {
    const { service } = setup();
    const out = await service.personSummary(ADMIN, '123', NOW);
    expect(out.visors).toHaveLength(1);
    expect(out.visors[0].notes).toEqual({ total: 2 });
    expect(JSON.stringify(out)).not.toContain('secreto');
  });
});

describe('Libreta del Visor (Admin): las notas con el código', () => {
  it('sin abrirlas no sale ninguna nota (403), y el número sí', async () => {
    const { service, notebook } = setup();
    await expect(service.notes(ADMIN, 7, {}, NOW)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.notesByPerson(ADMIN, 7, {}, NOW)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.personNotes(ADMIN, 7, '123', {}, NOW)).rejects.toBeInstanceOf(ForbiddenException);
    expect(notebook.notes).not.toHaveBeenCalled();
    const status = await service.notesStatus(ADMIN, 7, NOW);
    expect(status).toMatchObject({ total: 14, pending: 3, open: false });
  });

  it('código malo: 400 (no 401, que lo sacaría de EVE) con cuántos le quedan, y no queda anotado', async () => {
    const { service, access } = setup();
    const err = await service.openNotes(ADMIN, 7, '000000', NOW).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse()).toMatchObject({ message: 'Código de seguridad incorrecto', attemptsLeft: 4 });
    expect(access.rows).toHaveLength(0);
  });

  it('al 5.º código malo: espera de 15 minutos (429), aunque después ponga el bueno', async () => {
    const { service } = setup();
    for (let i = 0; i < 4; i++) await expect(service.openNotes(ADMIN, 7, 'x', NOW)).rejects.toBeInstanceOf(BadRequestException);
    const fifth = await service.openNotes(ADMIN, 7, 'x', NOW).catch((e) => e);
    expect(fifth).toBeInstanceOf(HttpException);
    expect(fifth.getStatus()).toBe(429);
    const good = await service.openNotes(ADMIN, 7, '482913', NOW).catch((e) => e);
    expect(good.getStatus()).toBe(429);
  });

  it('código bueno: abiertas para ese Admin en esa sesión, y queda anotado (solo lo ve el Admin)', async () => {
    const { service, access, notebook } = setup();
    expect(await service.openNotes(ADMIN, 7, ' 482913 ', NOW)).toEqual({ open: true });
    expect(access.rows).toHaveLength(1);
    expect(access.rows[0]).toMatchObject({ ownerUserId: 7, openedByUserId: 1, openedByName: 'admin', sessionId: 's1' });

    // Horas después, en la misma sesión, siguen abiertas
    await service.notes(ADMIN, 7, { search: 'x' }, new Date(NOW.getTime() + 3 * 3_600_000));
    expect(notebook.notes).toHaveBeenCalledWith(7, { search: 'x' }, expect.any(Date));
    expect(await service.notesStatus(ADMIN, 7, NOW)).toMatchObject({ open: true, log: [{ by: 'admin' }] });
    // Otra sesión del mismo Admin (entró de nuevo): pide el código otra vez
    await expect(service.notes({ ...ADMIN, sessionId: 's2' }, 7, {}, NOW)).rejects.toBeInstanceOf(ForbiddenException);
    // Otro Admin no las tiene abiertas
    await expect(service.notes({ userId: 2, username: 'otro', sessionId: 's1' }, 7, {}, NOW)).rejects.toBeInstanceOf(ForbiddenException);
    // A las 8 horas (se vence el pase) se cierran
    await expect(service.notes(ADMIN, 7, {}, new Date(NOW.getTime() + 8 * 3_600_000 + 1))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('el soporte del Super Admin (sin sesión) las abre solo para sí', async () => {
    const { service } = setup();
    const support = { userId: 1, username: 'Soporte de EVE', sessionId: null };
    await service.openNotes(support, 7, '482913', NOW);
    await service.notes(support, 7, {}, NOW);
    await expect(service.notes(ADMIN, 7, {}, NOW)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('«Cerrar las notas»: ya no se leen', async () => {
    const { service } = setup();
    await service.openNotes(ADMIN, 7, '482913', NOW);
    await service.closeNotes(ADMIN, 7, new Date(NOW.getTime() + 1000));
    await expect(service.notes(ADMIN, 7, {}, new Date(NOW.getTime() + 2000))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('abrir otra vez: queda una sola abierta, y cada vez anotada', async () => {
    const { service, access } = setup();
    await service.openNotes(ADMIN, 7, '482913', NOW);
    await service.openNotes(ADMIN, 7, '482913', new Date(NOW.getTime() + 60_000));
    expect(access.rows).toHaveLength(2);
    expect(access.rows.filter((r) => r.until > new Date(NOW.getTime() + 60_000))).toHaveLength(1);
  });

  it('el Visor no tiene cómo ver quién abrió sus notas (no hay ruta suya para eso)', async () => {
    const { NotebookController } = await import('./notebook.controller.js');
    const names = Object.getOwnPropertyNames(NotebookController.prototype);
    expect(names.some((n) => /access/i.test(n))).toBe(false);
  });
});

describe('Libreta del Visor (Admin): buscar coordinador y fotos de reuniones en la ficha', () => {
  it('las fotos son de cualquier Visor (sin dueño), de a 24', async () => {
    const { service, notebook } = setup();
    await service.personPhotos('123', { offset: '24' });
    expect(notebook.personPhotos).toHaveBeenCalledWith(null, '123', { limit: 24, offset: '24' });
  });

  it('buscar coordinador usa la misma búsqueda de la libreta', async () => {
    const { service, meetings } = setup();
    await service.pick({ kind: 'coordinator', q: 'ana' });
    expect(meetings.pick).toHaveBeenCalledWith({ kind: 'coordinator', q: 'ana' });
  });
});

// Si una ruta se queda sin @Roles, la abriría cualquiera que haya entrado
describe('Libreta del Visor: todas las rutas solo para el Admin, y ninguna cambia nada', () => {
  const reflector = new Reflector();
  const routes = Object.getOwnPropertyNames(NotebookAdminController.prototype).filter((name) => name !== 'constructor');

  it('cada ruta lleva @Roles("admin")', () => {
    expect(routes.length).toBeGreaterThanOrEqual(10);
    for (const name of routes) {
      const handler = (NotebookAdminController.prototype as any)[name];
      expect(reflector.get('roles', handler), name).toEqual(['admin']);
    }
  });

  it('solo GET, más abrir y cerrar las notas', () => {
    for (const name of routes) {
      const method = reflector.get('method', (NotebookAdminController.prototype as any)[name]);
      if (method !== 0) expect(['openNotes', 'closeNotes'], name).toContain(name); // 0 = GET
    }
  });
});

// Hallazgo n.º 113: lo que hace el Super Admin dando soporte se ve en la campaña como «Soporte de EVE», nunca con su
// usuario (tampoco en «Quién las ha abierto»)
describe('Libreta del Visor: el soporte del Super Admin en «Quién las ha abierto»', () => {
  it('al abrirlas como soporte queda «Soporte de EVE», sin su usuario', async () => {
    const { service, access } = setup();
    const controller = new NotebookAdminController(service);
    const req = { user: { userId: 1, username: 'admin', impersonatedBy: 'sa-prueba', sessionId: null } };
    await controller.openNotes(req, 7, '482913');
    expect(access.rows.map((r) => r.openedByName)).toEqual(['Soporte de EVE']);
    const status = await service.notesStatus({ userId: 2, username: 'otro', sessionId: 's9' }, 7, new Date());
    expect(JSON.stringify(status)).not.toContain('sa-prueba');
  });

  it('lo guardado antes con el usuario del Super Admin también sale como «Soporte de EVE»', async () => {
    const { service, access } = setup();
    access.rows.push({ id: 1, ownerUserId: 7, openedByUserId: 1, openedByName: 'sa-prueba (como admin)', sessionId: null, openedAt: new Date(), until: new Date(0) });
    const status = await service.notesStatus({ userId: 2, username: 'otro', sessionId: 's9' }, 7, new Date());
    expect(status.log.map((l: { by: string }) => l.by)).toEqual(['Soporte de EVE']);
  });
});
