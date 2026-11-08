import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { NotebookService } from './notebook.service.js';
import { MeetingsService } from './meetings.service.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

const repo = (overrides: Record<string, unknown> = {}) =>
  ({
    query: vi.fn().mockResolvedValue([]),
    findOne: vi.fn().mockResolvedValue(null),
    find: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    update: vi.fn().mockResolvedValue({ affected: 0 }),
    delete: vi.fn().mockResolvedValue({ affected: 0 }),
    save: vi.fn(async (x: object) => ({ id: 9, ...x })),
    create: vi.fn((x: object) => x),
    ...overrides,
  }) as any;

describe('Notas: cada uno solo lo suyo', () => {
  it('la lista y la búsqueda van siempre con el usuario', async () => {
    const notes = repo({ query: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0 }]) });
    const service = new NotebookService(notes, repo());
    await service.notes(7, { search: '50%' });
    const [sql, params] = notes.query.mock.calls[0];
    expect(sql).toContain('n."ownerUserId" = $1');
    expect(params).toEqual([7, '%50\\%%']);
  });

  it('una nota de otra persona o que no existe: «ya no está»', async () => {
    const service = new NotebookService(repo(), repo());
    await expect(service.updateNote(7, 3, { text: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.removeNote(7, 3)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('anotar sobre alguien que no está en la campaña', async () => {
    const service = new NotebookService(repo(), repo());
    await expect(service.createNote(7, { text: 'hola', personCedula: '123' })).rejects.toThrow('No encontramos a esa persona en la campaña');
  });

  it('anotar guarda el nombre que tenía ese día', async () => {
    const saved: any[] = [];
    const notes = repo({
      query: vi
        .fn()
        .mockResolvedValueOnce([{ firstName: 'CARLOS', lastName: 'RUIZ' }])
        .mockResolvedValueOnce([{ id: 9, text: 'hola', personName: 'CARLOS RUIZ' }]),
      save: vi.fn(async (x: object) => {
        saved.push(x);
        return { id: 9, ...x };
      }),
    });
    const service = new NotebookService(notes, repo());
    const out = await service.createNote(7, { text: 'hola', personCedula: '123' }, new Date('2026-11-08T15:00:00Z'));
    expect(saved[0]).toMatchObject({ ownerUserId: 7, personCedula: '123', personName: 'CARLOS RUIZ', text: 'hola', remindOn: null });
    expect(out).toMatchObject({ id: 9 });
  });

  it('en la ficha: «no llegó» solo de las reuniones que ya pasaron', async () => {
    const meetings = repo({
      query: vi.fn().mockResolvedValue([
        { id: 1, name: 'Ayer', startsAt: new Date('2026-11-07T20:00:00Z'), arrivedAt: null },
        { id: 2, name: 'Mañana', startsAt: new Date('2026-11-09T20:00:00Z'), arrivedAt: null },
        { id: 3, name: 'Sonalis', startsAt: new Date('2026-11-08T20:00:00Z'), arrivedAt: new Date('2026-11-08T20:10:00Z') },
      ]),
    });
    const service = new NotebookService(repo(), meetings);
    const out = await service.personHistory(7, '123', new Date('2026-11-08T22:00:00Z'));
    expect(out.attended.map((m) => m.id)).toEqual([3]);
    expect(out.missed.map((m) => m.id)).toEqual([1]);
  });
});

describe('Reuniones: cada uno solo las suyas', () => {
  const service = (meetings = repo(), attendees = repo()) => new MeetingsService(meetings, attendees, repo(), repo());

  it('pasar lista en una reunión ajena: «ya no está», sin tocar nada', async () => {
    const attendees = repo();
    const s = service(repo(), attendees);
    await expect(s.mark(7, 5, [{ cedula: '1', here: true }])).rejects.toBeInstanceOf(NotFoundException);
    expect(attendees.query).not.toHaveBeenCalled();
  });

  it('marcas inválidas no llegan a la base', async () => {
    const meetings = repo({ findOne: vi.fn().mockResolvedValue({ id: 5, ownerUserId: 7 }) });
    await expect(service(meetings).mark(7, 5, 'todos')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('las marcas van juntas en una sola consulta y gana la más nueva', async () => {
    const meetings = repo({ findOne: vi.fn().mockResolvedValue({ id: 5, ownerUserId: 7 }) });
    const attendees = repo({ query: vi.fn().mockResolvedValueOnce([[], 2]).mockResolvedValueOnce([{ total: 27, here: 18 }]) });
    const out = await service(meetings, attendees).mark(
      7,
      5,
      [
        { cedula: '1', here: true, at: '2026-11-08T20:10:00Z' },
        { cedula: '2', here: false, at: '2026-11-08T20:11:00Z' },
      ],
      new Date('2026-11-08T22:00:00Z'),
    );
    const [sql, params] = attendees.query.mock.calls[0];
    expect(sql).toContain('a."markedAt" IS NULL OR a."markedAt" <= m.at');
    expect(params).toEqual([5, ['1', '2'], [true, false], ['2026-11-08T20:10:00.000Z', '2026-11-08T20:11:00.000Z']]);
    expect(out).toEqual({ saved: 2, total: 27, here: 18 });
  });

  it('copiar la lista de una reunión ajena no se puede', async () => {
    const s = service();
    await expect(s.preview(7, { copyFrom: 99 })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('una foto que no es de esa reunión no se guarda', async () => {
    const meetings = repo({ findOne: vi.fn().mockResolvedValue({ id: 5, ownerUserId: 7 }) });
    const s = service(meetings);
    await tenantStorage.run({ campaignId: 1, dataSource: {} as any }, async () => {
      await expect(s.savePhoto(7, 5, 'c1/libreta/reunion-6/abc.jpg')).rejects.toThrow('Foto inválida');
      await expect(s.savePhoto(7, 5, 'c2/libreta/reunion-5/abc.jpg')).rejects.toThrow('Foto inválida');
      await expect(s.savePhoto(7, 5, '../c1/personas/1/x.jpg')).rejects.toThrow('Foto inválida');
    });
  });
});
