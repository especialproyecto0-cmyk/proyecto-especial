import { describe, it, expect } from 'vitest';
import { toMapAffiliate, toMapResponse, toPlaceSummary, AffiliateSqlRow, PlaceCountRow } from './map-rows.js';

const row = (over: Partial<AffiliateSqlRow> = {}): AffiliateSqlRow => ({
  cedula: '1',
  firstName: 'ANA',
  lastName: 'PEREZ',
  phone: '3001112233',
  mesa: 4,
  photoStatus: 'approved',
  uploadedAt: null,
  leaderCedula: 'L1',
  leaderFirstName: 'LIDER',
  leaderLastName: 'UNO',
  coordinatorCedula: 'C1',
  coordinatorFirstName: 'COORD',
  coordinatorLastName: 'UNO',
  ...over,
});

describe('toMapAffiliate', () => {
  it('arma el afiliado con su mesa, líder y coordinador', () => {
    expect(toMapAffiliate(row())).toEqual({
      cedula: '1',
      firstName: 'ANA',
      lastName: 'PEREZ',
      phone: '3001112233',
      mesa: 4,
      photoStatus: 'approved',
      uploadedAt: null,
      leader: { cedula: 'L1', name: 'LIDER UNO' },
      coordinator: { cedula: 'C1', name: 'COORD UNO' },
    });
  });

  it('convierte uploadedAt a texto ISO, para que viaje bien en JSON', () => {
    const a = toMapAffiliate(row({ uploadedAt: new Date('2026-01-15T10:00:00.000Z') }));
    expect(a.uploadedAt).toBe('2026-01-15T10:00:00.000Z');
  });

  it('deja el coordinador en null cuando el líder no tiene uno', () => {
    expect(toMapAffiliate(row({ coordinatorCedula: null, coordinatorFirstName: null, coordinatorLastName: null })).coordinator).toBeNull();
  });

  it('deja el líder en null cuando el afiliado no tiene', () => {
    expect(toMapAffiliate(row({ leaderCedula: null, leaderFirstName: null, leaderLastName: null })).leader).toBeNull();
  });

  it('normaliza teléfono y mesa ausentes a null', () => {
    const a = toMapAffiliate(row({ phone: null, mesa: null }));
    expect(a.phone).toBeNull();
    expect(a.mesa).toBeNull();
  });

  it('no deja espacios sueltos si falta el apellido', () => {
    expect(toMapAffiliate(row({ leaderLastName: null })).leader).toEqual({ cedula: 'L1', name: 'LIDER' });
  });
});

// Una fila por puesto, como sale de la consulta de una sola pasada (punto 56)
const place = (over: Partial<PlaceCountRow> = {}): PlaceCountRow => ({
  key: 'BARRANQUILLA|01|COL. SAN JOSÉ',
  name: 'COL. SAN JOSÉ',
  address: 'CRA 1 # 2-3',
  municipality: 'BARRANQUILLA',
  locality: null,
  lat: 10.98,
  lng: -74.8,
  precision: 'rooftop',
  covered: false,
  coveredBy: null,
  coveredAt: null,
  note: null,
  noteBy: null,
  noteAt: null,
  registeredVoters: 400,
  count: 40,
  approved: 10,
  uploaded: 25,
  recentUploads: 3,
  ...over,
});

describe('toMapResponse', () => {
  it('pinta los puestos con coordenadas, con sus conteos y la cobertura', () => {
    const map = toMapResponse([place()]);
    expect(map.places).toEqual([
      {
        key: 'BARRANQUILLA|01|COL. SAN JOSÉ',
        name: 'COL. SAN JOSÉ',
        address: 'CRA 1 # 2-3',
        municipality: 'BARRANQUILLA',
        locality: null,
        lat: 10.98,
        lng: -74.8,
        precision: 'rooftop',
        covered: false,
        coveredBy: null,
        coveredAt: null,
        note: null,
        noteBy: null,
        noteAt: null,
        count: 40,
        approved: 10,
        uploaded: 25,
        recentUploads: 3,
        registeredVoters: 400,
        coveragePercent: 10,
      },
    ]);
  });

  it('saca los totales de las mismas filas: sin censo, sin coordenadas y ubicados', () => {
    const map = toMapResponse([
      place({ key: 'A', count: 40, covered: true }),
      place({ key: 'B', count: '7' }),
      place({ key: 'C', lat: null, lng: null, count: 5 }),
      place({ key: null, name: null, address: null, municipality: null, lat: null, lng: null, count: 12 }),
    ]);
    expect(map.places.map((p) => [p.key, p.count])).toEqual([
      ['A', 40],
      ['B', 7],
    ]);
    expect(map.unlocated).toEqual({ noCensus: 12, noCoordinates: 5 });
    expect(map.summary).toEqual({ total: 64, located: 47, noCensus: 12, noCoordinates: 5, places: 2, covered: 1 });
  });

  it('un puesto solo por la calle no se pinta: va con los sin ubicar (punto 80); puesto a mano o por Google, sí', () => {
    const map = toMapResponse([
      place({ key: 'A', count: 40 }),
      place({ key: 'CALLE', precision: 'calle', count: 9 }),
      place({ key: 'MANO', precision: 'manual', count: 3 }),
      place({ key: 'GOOGLE', precision: 'exacto', count: 2 }),
    ]);
    expect(map.places.map((p) => p.key)).toEqual(['A', 'MANO', 'GOOGLE']);
    expect(map.unlocated).toEqual({ noCensus: 0, noCoordinates: 9 });
    expect(map.summary).toMatchObject({ total: 54, located: 45, noCoordinates: 9, places: 3 });
  });

  it('sin votantes del censo, la cobertura queda en null; los números que llegan como texto se vuelven números', () => {
    const [p] = toMapResponse([place({ registeredVoters: null, count: '3', approved: '1', uploaded: '2', recentUploads: '0' })]).places;
    expect(p).toMatchObject({ count: 3, approved: 1, uploaded: 2, recentUploads: 0, registeredVoters: null, coveragePercent: null });
  });

  it('sin afiliados, todo en cero', () => {
    expect(toMapResponse([])).toEqual({
      places: [],
      unlocated: { noCensus: 0, noCoordinates: 0 },
      summary: { total: 0, located: 0, noCensus: 0, noCoordinates: 0, places: 0, covered: 0 },
    });
  });
});

describe('toPlaceSummary', () => {
  it('lleva quién lo marcó, cuándo y la nota del puesto, con las fechas en texto ISO', () => {
    const p = toPlaceSummary(
      place({
        covered: true,
        coveredBy: 'ANA PÉREZ',
        coveredAt: new Date('2026-11-12T21:10:00Z'),
        note: 'Entrar por la 54',
        noteBy: 'CARLOS RUIZ',
        noteAt: '2026-11-10T15:00:00Z',
      }),
    );
    expect(p).toMatchObject({
      covered: true,
      coveredBy: 'ANA PÉREZ',
      coveredAt: '2026-11-12T21:10:00.000Z',
      note: 'Entrar por la 54',
      noteBy: 'CARLOS RUIZ',
      noteAt: '2026-11-10T15:00:00.000Z',
    });
  });
});
