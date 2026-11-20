import { describe, expect, it } from 'vitest';
import {
  cleanActivityInput,
  cleanClientId,
  cleanDeliveredAt,
  cleanFieldView,
  cleanNote,
  cleanReason,
  fieldViewOf,
  isErr,
  parseCoordinatorsQuery,
  parseLeadersQuery,
  toExportRow,
  whoOf,
} from './activities.rules.js';

describe('Actividades: lo que manda «Nueva actividad»', () => {
  it('se crea con nombre, quién la entrega y a qué líderes', () => {
    expect(cleanActivityInput({ name: '  Anchetas   diciembre ', who: 'both', scope: 'all', deadline: '2026-12-20' })).toEqual({
      name: 'Anchetas diciembre',
      description: null,
      deadline: '2026-12-20',
      forCoordinators: true,
      forPedagogos: true,
      coordinatorCedulas: null,
    });
    expect(cleanActivityInput({ name: 'Bonos', who: 'pedagogos', scope: 'some', coordinators: ['10', '10', ' 20 ', ''] })).toMatchObject({
      forCoordinators: false,
      forPedagogos: true,
      coordinatorCedulas: ['10', '20'],
    });
    expect(cleanActivityInput({ name: 'Bonos', who: 'coordinators', scope: 'all' })).toMatchObject({ forCoordinators: true, forPedagogos: false });
  });

  it('dice qué falta, en palabras de quien la crea', () => {
    expect(cleanActivityInput({ who: 'both', scope: 'all' })).toEqual({ error: 'Escribe el nombre de la actividad' });
    expect(cleanActivityInput({ name: 'x'.repeat(81), who: 'both', scope: 'all' })).toMatchObject({ error: expect.stringContaining('muy largo') });
    expect(cleanActivityInput({ name: 'Anchetas', scope: 'all' })).toEqual({ error: 'Elige quién la entrega' });
    expect(cleanActivityInput({ name: 'Anchetas', who: 'both' })).toEqual({ error: 'Elige a qué líderes va' });
    expect(cleanActivityInput({ name: 'Anchetas', who: 'both', scope: 'some', coordinators: [] })).toEqual({ error: 'Elige al menos un coordinador' });
    expect(cleanActivityInput({ name: 'Anchetas', who: 'both', scope: 'all', deadline: '2026-02-30' })).toEqual({ error: 'La fecha límite no es válida' });
  });

  it('«Editar» cambia solo lo que trae', () => {
    expect(cleanActivityInput({ deadline: null }, true)).toEqual({ deadline: null });
    expect(cleanActivityInput({ name: 'Otra' }, true)).toEqual({ name: 'Otra' });
    expect(cleanActivityInput({ scope: 'all' }, true)).toEqual({ coordinatorCedulas: null });
  });

  it('quién la entrega, para la pantalla', () => {
    expect(whoOf({ forCoordinators: true, forPedagogos: true })).toBe('both');
    expect(whoOf({ forCoordinators: false, forPedagogos: true })).toBe('pedagogos');
    expect(whoOf({ forCoordinators: true, forPedagogos: false })).toBe('coordinators');
  });
});

describe('Actividades: lo que manda el celular', () => {
  it('el id del celular, la nota y la hora', () => {
    expect(cleanClientId('abc')).toEqual({ error: 'Falta el id del celular' });
    expect(cleanClientId('a1b2c3d4e5')).toBe('a1b2c3d4e5');
    expect(cleanClientId('../../x/y1234')).toMatchObject({ error: expect.any(String) });
    expect(cleanNote('  La recibió la esposa ')).toBe('La recibió la esposa');
    expect(cleanNote('')).toBeNull();
    expect(isErr(cleanNote('x'.repeat(301)))).toBe(true);
    const now = new Date('2026-12-12T20:00:00Z');
    expect(cleanDeliveredAt('2026-12-12T15:00:00Z', now)).toEqual(new Date('2026-12-12T15:00:00Z'));
    // En el futuro o de hace más de un mes: la hora del servidor
    expect(cleanDeliveredAt('2027-01-01T00:00:00Z', now)).toBe(now);
    expect(cleanDeliveredAt('2026-10-01T00:00:00Z', now)).toBe(now);
    expect(cleanDeliveredAt('no', now)).toBe(now);
  });

  it('borrar una entrega pide el motivo', () => {
    expect(cleanReason('')).toEqual({ error: 'Escribe por qué la borras' });
    expect(cleanReason('  Marcaron a otro líder ')).toBe('Marcaron a otro líder');
  });

  it('qué ve el pedagogo en el celular', () => {
    expect(fieldViewOf(null)).toBe('both');
    expect(fieldViewOf('activities')).toBe('activities');
    expect(fieldViewOf('otra')).toBe('both');
    expect(cleanFieldView('visits')).toBe('visits');
    expect(cleanFieldView('todo')).toEqual({ error: 'Elige qué ve en el celular' });
  });
});

describe('Actividades: los filtros de las listas', () => {
  it('lo que no se entiende queda en lo de siempre, con topes', () => {
    expect(parseLeadersQuery({})).toEqual({
      state: 'delivered',
      coordinator: null,
      byRole: null,
      by: null,
      from: null,
      to: null,
      search: '',
      limit: 30,
      offset: 0,
    });
    expect(
      parseLeadersQuery({ state: 'missing', coordinator: '10', byRole: 'pedagogo', by: 'PED-1', from: '2026-12-01', to: 'mañana', limit: '5000', offset: '-3' }),
    ).toMatchObject({ state: 'missing', coordinator: '10', byRole: 'pedagogo', by: 'PED-1', from: '2026-12-01', to: null, limit: 100, offset: 0 });
    // Una cédula con caracteres raros no entra como filtro
    expect(parseLeadersQuery({ coordinator: "1' OR '1'='1" }).coordinator).toBeNull();
    expect(parseCoordinatorsQuery({ order: 'progress', search: 'x'.repeat(100) })).toMatchObject({ order: 'progress', search: 'x'.repeat(60) });
  });

  it('la fila del Excel', () => {
    expect(
      toExportRow({
        leaderName: 'LUIS GOMEZ',
        leaderCedula: '100',
        coordinatorName: 'CARLOS PEREZ',
        state: 'delivered',
        deliveredByName: 'ANA RUIZ',
        deliveredByRole: 'pedagogo',
        deliveredAt: '2026-12-12T21:35:00Z',
        note: null,
      }),
    ).toMatchObject({ Líder: 'LUIS GOMEZ', Estado: 'Entregada', 'Rol de quien entregó': 'pedagogo de líderes', Nota: '' });
    expect(
      toExportRow({
        leaderName: null,
        leaderCedula: '200',
        coordinatorName: null,
        state: 'missing',
        deliveredByName: null,
        deliveredByRole: null,
        deliveredAt: null,
        note: null,
      }),
    ).toMatchObject({ Estado: 'Falta', 'Fecha de entrega': '', 'La entregó': '' });
  });
});
