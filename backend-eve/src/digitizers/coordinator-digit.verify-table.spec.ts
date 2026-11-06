import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { CoordinatorDigitService } from './coordinator-digit.service.js';
import { mockRepository } from '../../test/mock-repository.js';

// «Verificar» lo de los coordinadores, en la «Tabla»: decidir varios a la vez,
// corregir en la celda (con «Deshacer») y deshacer la decisión dejando todo
// como estaba. El verificador es el admin (no hace falta buscar su permiso).
const admin = { username: 'admin', role: 'admin' } as any;

function build() {
  const drafts = mockRepository();
  const sheets = { closeIfDone: vi.fn().mockResolvedValue(undefined) };
  const r = mockRepository();
  const service = new CoordinatorDigitService(r as any, r as any, r as any, r as any, r as any, r as any, drafts as any, r as any, sheets as any, {} as any, {} as any, {} as any);
  (drafts as any).query = vi.fn();
  vi.mocked(drafts.update).mockResolvedValue({ affected: 1 } as any);
  return { service, drafts, sheets, query: (drafts as any).query as ReturnType<typeof vi.fn> };
}

const draft = (over: Record<string, unknown> = {}) => ({
  id: 7,
  sheetId: 3,
  fromCoordinator: 'C1',
  personCedula: '1045000001',
  firstName: 'ANA',
  lastName: 'PEREZ',
  phone: '3001112233',
  address: 'CALLE 1 #2-3',
  neighborhood: null,
  municipality: null,
  pending: true,
  verifyStatus: 'pending',
  verifiedBy: null,
  typedFirstName: null,
  typedLastName: null,
  verifierFixes: null,
  sheetStatus: 'open',
  ...over,
});

describe('Decidir varios a la vez', () => {
  it('solo lo que sigue por verificar de sus coordinadores, por partes, y anota la actividad', async () => {
    const { service, query } = build();
    query.mockResolvedValueOnce([[{ id: 1, sheetId: 3, coordinator: 'C1' }, { id: 2, sheetId: 3, coordinator: 'C1' }], 2]);
    query.mockResolvedValue([]);
    const out = await service.decideMany(admin, { ids: [1, 2, 2, 'x'], decision: 'ok' });
    expect(out).toEqual({ decided: 2, decision: 'ok' });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain(`d.pending AND d."verifyStatus" = 'pending' AND d.id = ANY($1)`);
    expect(sql).not.toContain('pending = false');
    expect(params[0]).toEqual([1, 2]);
    // la actividad del verificador: 2 aprobados de C1
    expect(String(query.mock.calls[1][0])).toContain('coordinator_activity');
  });

  it('✗ con su motivo: sale de lo pendiente y la planilla se cierra si ya no queda nada', async () => {
    const { service, query, sheets } = build();
    query.mockResolvedValueOnce([[{ id: 1, sheetId: 3, coordinator: 'C1' }], 1]);
    query.mockResolvedValue([]);
    await service.decideMany(admin, { ids: [1], decision: 'rejected', reason: 'deceased' });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain(`pending = false, result = 'rejected'`);
    expect(params[7]).toBe('Fallecido');
    expect(sheets.closeIfDone).toHaveBeenCalledWith(3, 'admin', expect.any(Date));
  });

  it('sin motivo o sin registros no se decide; si otro llegó primero, lo dice', async () => {
    const { service, query } = build();
    await expect(service.decideMany(admin, { ids: [1], decision: 'rejected' })).rejects.toThrow('Escoge el motivo');
    await expect(service.decideMany(admin, { ids: [], decision: 'ok' })).rejects.toThrow(BadRequestException);
    query.mockResolvedValueOnce([[], 0]);
    query.mockResolvedValueOnce([{ verifyStatus: 'ok', verifiedBy: 'laura', verifiedByName: 'LAURA TORRES' }]);
    await expect(service.decideMany(admin, { ids: [9], decision: 'ok' })).rejects.toThrow('Este ya lo verificó Laura Torres');
  });
});

describe('Corregir en la celda', () => {
  it('guarda el dato limpio y cómo estaba (para «Deshacer»)', async () => {
    const { service, query, drafts } = build();
    query.mockResolvedValueOnce([draft()]);
    const out = await service.fixDraft(admin, 7, { field: 'phone', value: '300 999 8877' });
    expect(out).toEqual({ field: 'phone', value: '3009998877', fixed: { phone: '3001112233' } });
    expect(drafts.update).toHaveBeenCalledWith(
      { id: 7, pending: true, verifyStatus: 'pending' },
      { phone: '3009998877', verifierFixes: { phone: '3001112233' } },
    );
  });

  it('los nombres: recuerda cómo los escribió el coordinador', async () => {
    const { service, query, drafts } = build();
    query.mockResolvedValueOnce([draft()]);
    await service.fixDraft(admin, 7, { field: 'firstName', value: 'ana maria' });
    expect(drafts.update).toHaveBeenCalledWith(
      { id: 7, pending: true, verifyStatus: 'pending' },
      { firstName: 'ANA MARIA', verifierFixes: { firstName: 'ANA' }, typedFirstName: 'ANA', typedLastName: 'PEREZ' },
    );
  });

  it('la cédula no se corrige aquí; los nombres no quedan vacíos; lo ya decidido no se toca', async () => {
    const { service, query } = build();
    await expect(service.fixDraft(admin, 7, { field: 'cedula', value: '1' })).rejects.toThrow('Ese dato no se corrige aquí');
    query.mockResolvedValueOnce([draft()]);
    await expect(service.fixDraft(admin, 7, { field: 'lastName', value: '  ' })).rejects.toThrow('Faltan los nombres o los apellidos');
    query.mockResolvedValueOnce([draft({ verifyStatus: 'ok', verifiedBy: 'admin' })]);
    await expect(service.fixDraft(admin, 7, { field: 'phone', value: '3009998877' })).rejects.toThrow(ConflictException);
  });

  it('«Deshacer» la celda: vuelve a como estaba y, con los nombres de vuelta, ya no hay nombres aparte', async () => {
    const { service, query, drafts } = build();
    query.mockResolvedValueOnce([
      draft({ firstName: 'ANA MARIA', typedFirstName: 'ANA', typedLastName: 'PEREZ', verifierFixes: { firstName: 'ANA', phone: '3001112233' } }),
    ]);
    const out = await service.unfixDraft(admin, 7, { field: 'firstName' });
    expect(out).toEqual({ field: 'firstName', value: 'ANA', fixed: { phone: '3001112233' } });
    expect(drafts.update).toHaveBeenCalledWith(
      { id: 7, pending: true, verifyStatus: 'pending' },
      { firstName: 'ANA', verifierFixes: { phone: '3001112233' }, typedFirstName: null, typedLastName: null },
    );
  });
});

describe('Deshacer la decisión', () => {
  it('lo deja como estaba antes de tocarlo: lo corregido y los nombres como los escribió el coordinador', async () => {
    const { service, query, drafts } = build();
    query.mockResolvedValueOnce([
      draft({
        verifyStatus: 'ok',
        verifiedBy: 'admin',
        verifiedAt: new Date(),
        firstName: 'ANA MARIA',
        phone: '3009998877',
        typedFirstName: 'ANA',
        typedLastName: 'PEREZ',
        verifierFixes: { phone: '3001112233', firstName: 'ANA' },
      }),
    ]);
    query.mockResolvedValue([]);
    vi.mocked(drafts.update).mockResolvedValue({ affected: 1 } as any);
    (service as any).sheetsRepository = { update: vi.fn().mockResolvedValue({ affected: 0 }) };
    await service.undo(admin, 7);
    expect(drafts.update).toHaveBeenCalledWith(
      { id: 7, verifyStatus: 'ok' },
      expect.objectContaining({ verifyStatus: 'pending', phone: '3001112233', firstName: 'ANA', lastName: 'PEREZ', verifierFixes: null }),
    );
  });
});

describe('Las fotos de la tabla', () => {
  it('solo las de las filas que se ven (hasta 100), de sus coordinadores', async () => {
    const { service, query } = build();
    query.mockResolvedValueOnce([]);
    const ids = Array.from({ length: 150 }, (_, i) => i + 1).join(',');
    expect(await service.photosOf(admin, ids)).toEqual({ photos: {} });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('d.id = ANY($2)');
    expect(params[1]).toHaveLength(100);
    expect(await service.photosOf(admin, '')).toEqual({ photos: {} });
    expect(query).toHaveBeenCalledTimes(1);
  });
});
