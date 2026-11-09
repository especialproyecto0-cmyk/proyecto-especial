import { describe, it, expect } from 'vitest';
import {
  cleanGroups,
  cleanGuest,
  cleanMarks,
  cleanMeetingInput,
  cleanMeetingPatch,
  cleanNoteInput,
  cleanNotePatch,
  colombiaDayRange,
  colombiaToday,
  daysFilter,
  hasAnyGroup,
  detailOf,
  listSummary,
  MAX_MARKS,
  MAX_PICKS,
  mergeCandidates,
  pageOf,
  PRIORITY,
  type Candidate,
} from './notebook.rules.js';

// Sábado 8 nov 2026, 10 p. m. en Colombia (ya es domingo en UTC)
const NOW = new Date('2026-11-09T03:00:00Z');

describe('El día de Colombia', () => {
  it('a las 10 p. m. de Colombia sigue siendo el mismo día, aunque en UTC ya sea el siguiente', () => {
    expect(colombiaToday(NOW)).toBe('2026-11-08');
    expect(colombiaToday(new Date('2026-11-09T05:00:00Z'))).toBe('2026-11-09');
  });

  it('el día va de las 5 a. m. UTC a las 5 a. m. UTC del siguiente', () => {
    const { from, to } = colombiaDayRange('2026-11-08');
    expect(from.toISOString()).toBe('2026-11-08T05:00:00.000Z');
    expect(to.toISOString()).toBe('2026-11-09T05:00:00.000Z');
  });
});

describe('Anotar', () => {
  it('pide el texto y lo limpia', () => {
    expect(cleanNoteInput({ text: '   ' }, NOW)).toEqual({ error: 'Escribe la nota' });
    expect(cleanNoteInput({ text: '  Llamarlo \r\n mañana ' }, NOW)).toEqual({ personCedula: null, text: 'Llamarlo \n mañana', remindOn: null });
  });

  it('una nota muy larga se corta en 2.000 letras', () => {
    const out = cleanNoteInput({ text: 'a'.repeat(2500) }, NOW);
    expect('text' in out && out.text.length).toBe(2000);
  });

  it('la persona tiene que ser una cédula válida', () => {
    expect(cleanNoteInput({ text: 'x', personCedula: "1' OR 1=1" }, NOW)).toEqual({ error: 'La persona no es válida' });
    expect(cleanNoteInput({ text: 'x', personCedula: '1045678912' }, NOW)).toMatchObject({ personCedula: '1045678912' });
  });

  it('«¿Te lo recuerdo?»: de hoy en adelante y hasta 2 años', () => {
    expect(cleanNoteInput({ text: 'x', remindOn: '2026-11-08' }, NOW)).toMatchObject({ remindOn: '2026-11-08' });
    expect(cleanNoteInput({ text: 'x', remindOn: '2026-11-07' }, NOW)).toEqual({ error: 'Escoge un día de hoy en adelante para recordarte' });
    expect(cleanNoteInput({ text: 'x', remindOn: '2029-01-01' }, NOW)).toEqual({ error: 'Escoge un día dentro de los próximos 2 años' });
    expect(cleanNoteInput({ text: 'x', remindOn: '2026-02-30' }, NOW)).toEqual({ error: 'La fecha para recordarte no es válida' });
    expect(cleanNoteInput({ text: 'x', remindOn: '' }, NOW)).toMatchObject({ remindOn: null });
  });

  it('cambiar la fecha del recordatorio lo vuelve a poner pendiente', () => {
    expect(cleanNotePatch({ remindOn: '2026-11-15' }, NOW)).toEqual({ remindOn: '2026-11-15', remindDone: false });
    expect(cleanNotePatch({ remindDone: true }, NOW)).toEqual({ remindDone: true });
    expect(cleanNotePatch({ remindDone: 'sí' }, NOW)).toEqual({ error: 'Dato inválido' });
    expect(cleanNotePatch({}, NOW)).toEqual({ error: 'No hay nada para cambiar' });
    expect(cleanNotePatch({ text: '' }, NOW)).toEqual({ error: 'Escribe la nota' });
  });
});

describe('Nueva reunión', () => {
  it('pide nombre y fecha; el lugar es opcional', () => {
    expect(cleanMeetingInput({ startsAt: NOW.toISOString() }, NOW)).toEqual({ error: 'Escribe el nombre de la reunión' });
    expect(cleanMeetingInput({ name: 'Sur', startsAt: 'mañana' }, NOW)).toEqual({ error: 'Escoge el día y la hora de la reunión' });
    expect(cleanMeetingInput({ name: ' Líderes del sur ', place: ' Sonalis ', startsAt: '2026-11-08T20:00:00Z' }, NOW)).toEqual({
      name: 'Líderes del sur',
      place: 'Sonalis',
      startsAt: new Date('2026-11-08T20:00:00Z'),
    });
    expect(cleanMeetingInput({ name: 'Sur', startsAt: '2040-01-01T00:00:00Z' }, NOW)).toEqual({ error: 'La fecha de la reunión no es válida' });
  });

  it('terminar y seguir pasando lista', () => {
    expect(cleanMeetingPatch({ finished: true }, NOW)).toEqual({ finished: true });
    expect(cleanMeetingPatch({ finished: 'ya' }, NOW)).toEqual({ error: 'Dato inválido' });
    expect(cleanMeetingPatch({ place: '' }, NOW)).toEqual({ place: '' });
  });
});

describe('¿A quién esperas?', () => {
  it('sin grupos: la lista empieza vacía', () => {
    expect(cleanGroups(undefined)).toEqual({ coordinators: [], allCoordinators: false, leadersOf: [], withCoordinator: true, people: [], copyFrom: null });
  });

  it('quita repetidos y no acepta cédulas raras', () => {
    expect(cleanGroups({ leadersOf: ['1', '1', '2'], withCoordinator: false })).toMatchObject({ leadersOf: ['1', '2'], withCoordinator: false });
    expect(cleanGroups({ people: ['1', 'x y'] })).toEqual({ error: 'La lista de personas no es válida' });
    expect(cleanGroups({ coordinators: 'todos' })).toEqual({ error: 'La lista de coordinadores no es válida' });
    expect(cleanGroups({ copyFrom: -3 })).toEqual({ error: 'La reunión para copiar no es válida' });
    expect(cleanGroups([])).toEqual({ error: 'La lista no es válida' });
  });

  it('hasta 500 de cada uno', () => {
    const many = Array.from({ length: MAX_PICKS + 1 }, (_, i) => String(i + 1));
    expect(cleanGroups({ people: many })).toEqual({ error: `Escoge hasta ${MAX_PICKS} personas` });
  });

  const candidate = (cedula: string, priority: number, groupCedula: string | null = null): Candidate => ({
    personCedula: cedula,
    name: cedula,
    phone: null,
    role: 'leader',
    detail: '',
    groupCedula,
    groupName: null,
    coordinatorName: null,
    priority,
  });

  it('si alguien queda en dos grupos cuenta una vez, en el de «Líderes de…»', () => {
    const merged = mergeCandidates([candidate('7', PRIORITY.people), candidate('7', PRIORITY.leadersOf, '100'), candidate('8', PRIORITY.copy)]);
    expect(merged).toHaveLength(2);
    expect(merged.find((c) => c.personCedula === '7')?.groupCedula).toBe('100');
  });

  it('cuántos de cada rol', () => {
    expect(listSummary([{ role: 'coordinator' }, { role: 'leader' }, { role: 'leader' }, { role: 'affiliate' }])).toEqual({
      total: 4,
      coordinators: 1,
      leaders: 2,
      affiliates: 1,
      others: 0,
    });
  });

  it('lo que sale debajo del nombre', () => {
    expect(detailOf('coordinator', { leaders: 12 })).toBe('12 líderes');
    expect(detailOf('coordinator', { leaders: 1 })).toBe('1 líder');
    expect(detailOf('leader', { affiliates: 1250 })).toBe('1.250 afiliados');
    expect(detailOf('affiliate', { leaderName: 'Carlos Ruiz' })).toBe('de Carlos Ruiz');
    expect(detailOf('affiliate', {})).toBe('');
  });
});

describe('Pasar lista', () => {
  it('la misma persona dos veces: queda la marca más nueva', () => {
    const out = cleanMarks(
      [
        { cedula: '1', here: true, at: '2026-11-08T20:10:00Z' },
        { cedula: '1', here: false, at: '2026-11-08T20:12:00Z' },
        { cedula: '2', here: true, at: '2026-11-08T20:11:00Z' },
      ],
      NOW,
    );
    expect('marks' in out && out.marks).toEqual([
      { personCedula: '1', here: false, at: new Date('2026-11-08T20:12:00Z') },
      { personCedula: '2', here: true, at: new Date('2026-11-08T20:11:00Z') },
    ]);
  });

  it('una hora del futuro (reloj adelantado) se toma como ahora', () => {
    const out = cleanMarks([{ cedula: '1', here: true, at: '2027-01-01T00:00:00Z' }], NOW);
    expect('marks' in out && out.marks[0].at).toEqual(NOW);
  });

  it('marcas inválidas o demasiadas', () => {
    expect(cleanMarks([], NOW)).toEqual({ error: 'No hay marcas para guardar' });
    expect(cleanMarks([{ cedula: '1', here: 'sí' }], NOW)).toEqual({ error: 'Una de las marcas no es válida' });
    expect(cleanMarks([{ cedula: '1', here: true, at: 'ayer' }], NOW)).toEqual({ error: 'Una de las marcas no es válida' });
    const many = Array.from({ length: MAX_MARKS + 1 }, (_, i) => ({ cedula: String(i + 1), here: true }));
    expect(cleanMarks(many, NOW)).toEqual({ error: 'Manda hasta 5.000 marcas a la vez' });
  });

  it('alguien que no está en EVE: nombre obligatorio, celular solo con números', () => {
    expect(cleanGuest({ clientId: 'abc123', name: ' ' })).toEqual({ error: 'Escribe el nombre' });
    expect(cleanGuest({ clientId: 'x', name: 'Ana' })).toEqual({ error: 'Dato inválido' });
    expect(cleanGuest({ clientId: 'abc123', name: 'Ana', phone: '300-abc' })).toEqual({ error: 'El celular solo lleva números' });
    expect(cleanGuest({ clientId: 'abc123', name: ' Óscar Pájaro ', phone: '300 222 1100', note: '' })).toEqual({
      clientId: 'abc123',
      name: 'Óscar Pájaro',
      phone: '300 222 1100',
      note: null,
    });
  });
});

describe('Páginas', () => {
  it('30 por defecto, hasta 100', () => {
    expect(pageOf({})).toEqual({ search: '', limit: 30, offset: 0 });
    expect(pageOf({ limit: '500', offset: '-4', search: '  sur ' })).toEqual({ search: 'sur', limit: 100, offset: 0 });
  });
});

describe('Filtros por fechas y grupos para agregar', () => {
  const now = new Date('2026-11-09T15:00:00Z');
  it('hoy, últimos 7 días y este mes, en días de Colombia', () => {
    expect(daysFilter({ when: 'today' }, now)).toEqual({ from: new Date('2026-11-09T05:00:00Z'), to: new Date('2026-11-10T05:00:00Z') });
    expect(daysFilter({ when: 'week' }, now).from).toEqual(new Date('2026-11-03T05:00:00Z'));
    expect(daysFilter({ when: 'month' }, now).from).toEqual(new Date('2026-11-01T05:00:00Z'));
  });

  it('desde–hasta: el hasta entra, al revés se voltea, y una fecha mala no cuenta', () => {
    expect(daysFilter({ from: '2026-11-08', to: '2026-11-03' }, now)).toEqual({
      from: new Date('2026-11-03T05:00:00Z'),
      to: new Date('2026-11-09T05:00:00Z'),
    });
    expect(daysFilter({ from: '2026-02-30', to: 'ayer' }, now)).toEqual({ from: null, to: null });
  });

  it('para agregar a una reunión hace falta al menos un grupo', () => {
    const g = cleanGroups({});
    if ('error' in g) throw new Error(g.error);
    expect(hasAnyGroup(g)).toBe(false);
    expect(hasAnyGroup({ ...g, allCoordinators: true })).toBe(true);
    expect(hasAnyGroup({ ...g, copyFrom: 3 })).toBe(true);
  });
});
