import { groupAffiliatesByPlace } from './map-grouping.js';

const person = (cedula: string, firstName: string, lastName = 'Apellido') => ({ cedula, firstName, lastName, phone: '300' });
const leader = {
  personCedula: 'L1',
  person: person('L1', 'Lider', 'Uno'),
  coordinator: { personCedula: 'C1', person: person('C1', 'Coord', 'Uno') },
};
const placeWithCoords = { key: '03-001-90-01', name: 'IE X', address: 'CL 1', municipality: 'BARRANQUILLA', lat: 10.9, lng: -74.8, precision: 'exacto', covered: false };
const placeNoCoords = { key: '03-022-02-02', name: 'IE Y', address: 'CL 2', municipality: 'MALAMBO', lat: null, lng: null, precision: null, covered: false };

const affiliates: any[] = [
  { personCedula: '1', person: person('1', 'Ana'), leader, votingPlaceKey: placeWithCoords.key, votingPlaceRef: placeWithCoords, photoStatus: 'approved' },
  { personCedula: '2', person: person('2', 'Beto'), leader, votingPlaceKey: placeWithCoords.key, votingPlaceRef: placeWithCoords, photoStatus: 'pending' },
  { personCedula: '3', person: person('3', 'Caro'), leader, votingPlaceKey: null, votingPlaceRef: null, photoStatus: 'pending' },
  { personCedula: '4', person: person('4', 'Dani'), leader, votingPlaceKey: placeNoCoords.key, votingPlaceRef: placeNoCoords, photoStatus: 'uploaded' },
];
const mesas = new Map([['1', 4], ['2', 5], ['4', 23]]);

describe('groupAffiliatesByPlace', () => {
  const result = groupAffiliatesByPlace(affiliates, mesas);

  it('agrupa por puesto con coordenadas', () => {
    expect(result.places).toHaveLength(1);
    expect(result.places[0]).toMatchObject({ key: '03-001-90-01', name: 'IE X', lat: 10.9, lng: -74.8, covered: false });
    expect(result.places[0].affiliates.map((a) => a.cedula)).toEqual(['1', '2']);
  });

  it('arma el shape del afiliado con mesa, líder y coordinador', () => {
    expect(result.places[0].affiliates[0]).toEqual({
      cedula: '1',
      firstName: 'Ana',
      lastName: 'Apellido',
      phone: '300',
      mesa: 4,
      photoStatus: 'approved',
      leader: { cedula: 'L1', name: 'Lider Uno' },
      coordinator: { cedula: 'C1', name: 'Coord Uno' },
    });
  });

  it('separa los sin cruce y los sin coordenadas', () => {
    expect(result.unlocated.noCensus.map((a) => a.cedula)).toEqual(['3']);
    expect(result.unlocated.noCoordinates).toHaveLength(1);
    expect(result.unlocated.noCoordinates[0]).toMatchObject({ cedula: '4', mesa: 23, place: { key: '03-022-02-02', name: 'IE Y' } });
  });

  it('calcula el resumen', () => {
    expect(result.summary).toEqual({ total: 4, located: 2, noCensus: 1, noCoordinates: 1, places: 1, covered: 0 });
  });

  it('ordena los puestos por cantidad descendente', () => {
    const other = { ...placeWithCoords, key: '03-001-01-01', name: 'IE Z' };
    const more: any[] = [
      ...affiliates,
      { personCedula: '5', person: person('5', 'Eva'), leader, votingPlaceKey: other.key, votingPlaceRef: other, photoStatus: 'pending' },
      { personCedula: '6', person: person('6', 'Fer'), leader, votingPlaceKey: other.key, votingPlaceRef: other, photoStatus: 'pending' },
      { personCedula: '7', person: person('7', 'Gus'), leader, votingPlaceKey: other.key, votingPlaceRef: other, photoStatus: 'pending' },
    ];
    expect(groupAffiliatesByPlace(more, mesas).places.map((p) => p.key)).toEqual(['03-001-01-01', '03-001-90-01']);
  });
});
