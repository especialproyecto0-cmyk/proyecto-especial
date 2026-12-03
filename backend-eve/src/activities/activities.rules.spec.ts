import { describe, expect, it } from 'vitest';
import {
  cleanActivityInput,
  cleanClientId,
  cleanDeliveredAt,
  cleanFieldView,
  cleanFieldViewsChange,
  cleanHandoutChange,
  cleanNote,
  cleanReason,
  fieldViewOf,
  isErr,
  officeCedula,
  parseCoordinatorsQuery,
  parseHandoutQuery,
  parseLeadersQuery,
  storedFieldView,
  targetOf,
  toCoordinatorExportRow,
  toExportRow,
  whoOf,
} from './activities.rules.js';

describe('Actividades: lo que manda «Nueva actividad»', () => {
  it('se crea con nombre, quién la entrega y a qué líderes', () => {
    expect(cleanActivityInput({ name: '  Anchetas   diciembre ', who: 'both', scope: 'all', deadline: '2026-12-20' })).toEqual({
      target: 'leaders',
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

  it('qué ve el pedagogo en el celular: sin tocar, «Solo Visitas» (punto 87)', () => {
    expect(fieldViewOf(null)).toBe('visits');
    expect(fieldViewOf('both')).toBe('both');
    expect(fieldViewOf('activities')).toBe('activities');
    expect(fieldViewOf('otra')).toBe('visits');
    expect(storedFieldView('visits')).toBeNull();
    expect(storedFieldView('both')).toBe('both');
    expect(cleanFieldView('visits')).toBe('visits');
    expect(cleanFieldView('todo')).toEqual({ error: 'Elige qué ve en el celular' });
  });

  it('cambiar a varios pedagogos de una vez', () => {
    expect(cleanFieldViewsChange({ userIds: [3, '4', 3, -1, 'x'], view: 'both' })).toEqual({ userIds: [3, 4], view: 'both' });
    expect(cleanFieldViewsChange({ userIds: [], view: 'both' })).toEqual({ error: 'Escoge al menos un pedagogo' });
    expect(cleanFieldViewsChange({ userIds: [3], view: 'todo' })).toEqual({ error: 'Elige qué ve en el celular' });
    expect(isErr(cleanFieldViewsChange({ userIds: Array.from({ length: 2001 }, (_, i) => i + 1), view: 'visits' }))).toBe(true);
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

describe('Actividades para coordinadores (punto 87)', () => {
  it('al crearla se escoge a quién va; para coordinadores, si cada uno la registra él mismo', () => {
    expect(cleanActivityInput({ name: 'Kit de campaña', to: 'coordinators', self: true, scope: 'all' })).toEqual({
      target: 'coordinators',
      name: 'Kit de campaña',
      description: null,
      deadline: null,
      forCoordinators: true,
      forPedagogos: false,
      coordinatorCedulas: null,
    });
    // Sin «él mismo»: solo por reparto u oficina; no pide «quién la entrega»
    expect(cleanActivityInput({ name: 'Kit', to: 'coordinators', scope: 'some', coordinators: ['10'] })).toMatchObject({
      target: 'coordinators',
      forCoordinators: false,
      coordinatorCedulas: ['10'],
    });
    expect(cleanActivityInput({ name: 'Kit', to: 'coordinators' })).toEqual({ error: 'Elige a qué coordinadores va' });
    expect(cleanActivityInput({ name: 'Kit', to: 'otros', scope: 'all' })).toEqual({ error: 'Elige a quién va' });
    expect(cleanActivityInput({ name: 'Kit', to: 'coordinators', self: 'sí', scope: 'all' })).toMatchObject({ error: expect.any(String) });
  });

  it('«Editar» no cambia a quién va: solo lo que trae', () => {
    expect(cleanActivityInput({ self: false }, true, 'coordinators')).toEqual({ forCoordinators: false, forPedagogos: false });
    expect(cleanActivityInput({ to: 'leaders', name: 'Otra' }, true, 'coordinators')).toEqual({ name: 'Otra' });
    // En una de líderes, «self» no hace nada
    expect(cleanActivityInput({ self: true }, true, 'leaders')).toEqual({});
    expect(targetOf({ target: 'coordinators' })).toBe('coordinators');
    expect(targetOf({ target: null })).toBe('leaders');
  });

  it('«Repartir»: los filtros y a quién se le cambia la pedagoga', () => {
    expect(parseHandoutQuery({})).toEqual({ state: 'all', group: null, pedagogo: null, search: '', limit: 50, offset: 0 });
    expect(parseHandoutQuery({ state: 'unassigned', group: ' N1 ', pedagogo: 'P-1', limit: '500', search: ' ana ' })).toMatchObject({
      state: 'unassigned',
      group: 'N1',
      pedagogo: 'P-1',
      limit: 100,
      search: 'ana',
    });
    expect(parseHandoutQuery({ state: 'raro', pedagogo: '../x' })).toMatchObject({ state: 'all', pedagogo: null });
    expect(cleanHandoutChange({ coordinators: ['10', '10', ' 20 ', '../x'], pedagogo: 'PED-1' })).toEqual({ coordinators: ['10', '20'], pedagogo: 'PED-1' });
    expect(cleanHandoutChange({ coordinators: ['10'], pedagogo: null })).toEqual({ coordinators: ['10'], pedagogo: null });
    expect(cleanHandoutChange({ coordinators: [], pedagogo: 'PED-1' })).toEqual({ error: 'Escoge al menos un coordinador' });
    expect(cleanHandoutChange({ coordinators: ['10'], pedagogo: 'a b' })).toEqual({ error: 'Escoge la pedagoga' });
  });

  it('el Excel dice quién la registró, también desde la oficina', () => {
    expect(
      toCoordinatorExportRow({
        coordinatorName: 'JAIME ROJAS',
        coordinatorCedula: '10',
        groupName: 'Norte',
        state: 'delivered',
        pedagogoName: 'SANDRA MOLINA',
        deliveredByName: 'ADMIN CAMPAÑA',
        deliveredByRole: 'admin',
        deliveredAt: '2026-12-02T21:10:00Z',
        note: null,
      }),
    ).toMatchObject({ Estado: 'Registrada', 'Pedagoga repartida': 'SANDRA MOLINA', 'Rol de quien la registró': 'desde la oficina', Fecha: expect.stringContaining('2026') });
    expect(toCoordinatorExportRow({ coordinatorName: null, coordinatorCedula: '11', groupName: null, state: 'former', pedagogoName: null, deliveredByName: null, deliveredByRole: null, deliveredAt: null, note: null })).toMatchObject({
      Estado: 'Ya no es coordinador',
      Fecha: '',
    });
    expect(officeCedula(7)).toBe('admin-7');
  });
});
