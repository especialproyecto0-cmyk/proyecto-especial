import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { NotebookService, meetingState } from './notebook.service.js';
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
    const notes = repo({
      query: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ all: 0 }])
        .mockResolvedValueOnce([{}])
        .mockResolvedValueOnce([]),
    });
    const service = new NotebookService(notes, repo());
    await service.notes(7, { search: '50%' }, new Date('2026-11-09T15:00:00Z'));
    const [sql, params] = notes.query.mock.calls[0];
    expect(sql).toContain('n."ownerUserId" = $1');
    expect(params).toEqual([7, '2026-11-09', '%50\\%%']);
  });

  // El Auxiliar del Visor (punto 60): en la libreta de su Visor, solo las notas que escribió él
  it('el auxiliar: la libreta de su Visor y solo sus notas', async () => {
    const notes = repo({
      query: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ all: 0 }])
        .mockResolvedValueOnce([{}]),
    });
    const service = new NotebookService(notes, repo());
    const result = await service.notes({ owner: 7, author: 12 }, {}, new Date('2026-11-09T15:00:00Z'));
    const [sql, params] = notes.query.mock.calls[0];
    expect(sql).toContain('n."ownerUserId" = $1 AND n."authorUserId" = $3');
    expect(params).toEqual([7, '2026-11-09', 12]);
    // No ve quién más escribe en la libreta
    expect(result.authors).toEqual([]);
    expect(notes.query).toHaveBeenCalledTimes(3);
  });

  it('el auxiliar cambia y borra solo sus notas; la nota nueva lleva su nombre', async () => {
    const notes = repo({ query: vi.fn().mockResolvedValue([{ id: 5, text: 'x' }]) });
    const service = new NotebookService(notes, repo());
    await expect(service.updateNote({ owner: 7, author: 12 }, 3, { text: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    expect(notes.update).toHaveBeenCalledWith({ id: 3, ownerUserId: 7, authorUserId: 12 }, expect.anything());
    await expect(service.removeNote({ owner: 7, author: 12 }, 3)).rejects.toBeInstanceOf(NotFoundException);
    expect(notes.delete).toHaveBeenCalledWith({ id: 3, ownerUserId: 7, authorUserId: 12 });
    // El Visor: todas las de su libreta
    await expect(service.removeNote(7, 3)).rejects.toBeInstanceOf(NotFoundException);
    expect(notes.delete).toHaveBeenLastCalledWith({ id: 3, ownerUserId: 7 });
    await service.createNote({ owner: 7, author: 12 }, { text: 'hola' }, new Date('2026-11-09T15:00:00Z'), {
      owner: 7,
      userId: 12,
      name: 'Ana Rojas',
      ownerName: 'Carlos Pérez',
      aux: true,
    });
    expect(notes.create).toHaveBeenCalledWith(expect.objectContaining({ ownerUserId: 7, authorUserId: 12, authorName: 'Ana Rojas' }));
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

// Hallazgo n.º 112: el auxiliar volvía a guardar la llave de una foto del Visor como suya y, al borrar su copia,
// se borraba el archivo del Visor. Cada foto se guarda una sola vez y el archivo se borra solo si nadie lo usa.
describe('Fotos de reunión: una sola vez cada una', () => {
  const KEY = 'c1/libreta/reunion-5/visor-foto.jpg';
  const inCampaign1 = <T>(fn: () => Promise<T>) => tenantStorage.run({ campaignId: 1, dataSource: {} as any }, fn);
  const aux = { owner: 7, userId: 12, name: 'Ana Rojas', ownerName: 'Carlos Pérez', aux: true };
  const meetings = () => repo({ findOne: vi.fn().mockResolvedValue({ id: 5, ownerUserId: 7, authorUserId: null }) });

  it('la llave de una foto que ya está en la reunión no se vuelve a guardar', async () => {
    const photos = repo({ count: vi.fn(async ({ where }: any) => (where.photoPath === KEY ? 1 : 0)) });
    const s = new MeetingsService(meetings(), repo(), repo(), photos);
    await inCampaign1(async () => {
      await expect(s.savePhoto(7, 5, KEY, aux)).rejects.toThrow('ya está guardada');
    });
    expect(photos.save).not.toHaveBeenCalled();
  });

  it('borrar una foto repetida (de antes) quita la fila pero no el archivo que otra sigue usando', async () => {
    const files = vi.spyOn(MeetingsService.prototype as any, 'removePhotoFiles').mockResolvedValue(undefined);
    const own = { id: 40, meetingId: 5, photoPath: KEY, authorUserId: 12 };
    const still = repo({ findOne: vi.fn().mockResolvedValue(own), count: vi.fn().mockResolvedValue(1) });
    await new MeetingsService(meetings(), repo(), repo(), still).removePhoto(7, 5, 40, aux);
    expect(still.delete).toHaveBeenCalledWith({ id: 40 });
    expect(files).not.toHaveBeenCalled();
    // Si ya nadie la usa, sí se borra
    const alone = repo({ findOne: vi.fn().mockResolvedValue(own), count: vi.fn().mockResolvedValue(0) });
    await new MeetingsService(meetings(), repo(), repo(), alone).removePhoto(7, 5, 40, aux);
    expect(files).toHaveBeenCalledWith(KEY);
    files.mockRestore();
  });
});

describe('«+ Agregar» dentro de la reunión', () => {
  const service = (meetings = repo(), attendees = repo()) => new MeetingsService(meetings, attendees, repo(), repo());
  const mine = () => repo({ findOne: vi.fn().mockResolvedValue({ id: 5, ownerUserId: 7, groups: {} }) });

  it('sin grupos, o copiando la misma reunión: no', async () => {
    await expect(service(mine()).addPreview(7, 5, {})).rejects.toThrow('Escoge a quién agregar');
    await expect(service(mine()).addPreview(7, 5, { copyFrom: 5 })).rejects.toThrow('Esa es esta misma reunión');
  });

  it('los que ya estaban no cuentan, y el coordinador entra en el grupo de sus líderes', async () => {
    const meetings = mine();
    // «Coordinadores»: dos, uno de ellos ya tiene su grupo en la reunión
    meetings.query = vi.fn().mockResolvedValueOnce([
      { cedula: 'c1', firstName: 'ANA', lastName: 'PEREZ', isCoordinator: true, leaders: 3 },
      { cedula: 'c2', firstName: 'LUIS', lastName: 'GOMEZ', isCoordinator: true, leaders: 2 },
    ]);
    const attendees = repo({
      query: vi
        .fn()
        .mockResolvedValueOnce([{ cedula: 'c2' }]) // ya estaban
        .mockResolvedValueOnce([{ total: 10 }]) // cuántos hay
        .mockResolvedValueOnce([{ groupCedula: 'c1', groupName: 'ANA PEREZ' }]), // grupos de la reunión
    });
    const out = await service(meetings, attendees).addPreview(7, 5, { coordinators: ['c1', 'c2'] });
    expect(out).toMatchObject({ total: 1, coordinators: 1, already: 1, after: 11 });
  });

  it('no deja pasar de 5.000 en la lista', async () => {
    const meetings = mine();
    meetings.query = vi.fn().mockResolvedValueOnce([{ cedula: 'c1', firstName: 'ANA', lastName: 'PEREZ', isCoordinator: true, leaders: 3 }]);
    const attendees = repo({ query: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 5000 }]).mockResolvedValueOnce([]) });
    await expect(service(meetings, attendees).addPreview(7, 5, { coordinators: ['c1'] })).rejects.toThrow('el máximo es 5.000');
  });

  it('«Quitar este grupo» borra solo a los de ese grupo que no han llegado', async () => {
    const attendees = repo({ delete: vi.fn().mockResolvedValue({ affected: 3 }) });
    const out = await service(mine(), attendees).removeGroup(7, 5, 'c1');
    expect(out).toEqual({ removed: 3 });
    const [where] = attendees.delete.mock.calls[0];
    expect(where).toMatchObject({ meetingId: 5, groupCedula: 'c1' });
    expect(where.arrivedAt).toBeDefined();
    await expect(service(mine(), attendees).removeGroup(7, 5, 'a b')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('La ficha y las caras', () => {
  it('las caras: solo personas válidas y de a 100', async () => {
    const service = new NotebookService(repo(), repo());
    await expect(service.faces(['x y'])).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.faces(Array.from({ length: 101 }, (_, i) => String(i)))).rejects.toThrow('Pide hasta 100');
    expect(await service.faces([])).toEqual({ faces: [] });
  });

  it('cómo le fue: fue, no llegó (día pasado) o próxima (hoy o después)', () => {
    const today = new Date('2026-11-09T05:00:00Z');
    expect(meetingState({ arrivedAt: new Date(), startsAt: new Date('2026-11-01T20:00:00Z') }, today)).toBe('went');
    expect(meetingState({ arrivedAt: null, startsAt: new Date('2026-11-08T20:00:00Z') }, today)).toBe('missed');
    expect(meetingState({ arrivedAt: null, startsAt: new Date('2026-11-09T12:00:00Z') }, today)).toBe('next');
  });

  it('«Ver las reuniones» siempre usa los tres datos de la consulta (filtro «Fue» incluido)', async () => {
    const meetings = repo({
      query: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ all: 4, went: 2, missed: 1, next: 1 }]),
    });
    const service = new NotebookService(repo(), meetings);
    const out = await service.personMeetings(7, '123', { filter: 'went' }, new Date('2026-11-09T15:00:00Z'));
    const [sql, params] = meetings.query.mock.calls[0];
    expect(sql).toContain('$3::timestamptz IS NOT NULL');
    expect(sql).toContain('a."arrivedAt" IS NOT NULL');
    expect(params).toHaveLength(3);
    expect(out.total).toBe(2);
  });

  it('sus líderes: «Nunca han ido» y «Faltan mucho» no se cruzan', async () => {
    const meetings = repo({ query: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ all: 3, never: 1, low: 1, wentAny: 2, shown: 1 }]) });
    const service = new NotebookService(repo(), meetings);
    const out = await service.personLeaders(7, '123', { filter: 'low' });
    const [sql] = meetings.query.mock.calls[0];
    expect(sql).toContain('s.went > 0 AND s.went * 2 < s.invited');
    expect(out).toEqual({ rows: [], counts: { all: 3, never: 1, low: 1, wentAny: 2 }, total: 1 });
  });
});
