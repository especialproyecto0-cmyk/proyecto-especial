import { CensoService, formatVotingPlace } from './censo.service.js';

const censoRepo = { find: vi.fn() };
const placesRepo = { find: vi.fn() };
const affiliatesRepo = { find: vi.fn(), save: vi.fn() };

function makeService() {
  return new CensoService(censoRepo as any, placesRepo as any, affiliatesRepo as any);
}

beforeEach(() => {
  vi.resetAllMocks();
  placesRepo.find.mockResolvedValue([]);
  censoRepo.find.mockResolvedValue([]);
});

describe('formatVotingPlace', () => {
  it('arma "NOMBRE — DIRECCIÓN, MUNICIPIO"', () => {
    expect(formatVotingPlace({ name: 'IE X', address: 'CL 1 # 2-3', municipality: 'BARRANQUILLA' })).toBe(
      'IE X — CL 1 # 2-3, BARRANQUILLA',
    );
  });
});

describe('CensoService.lookup', () => {
  it('consulta en lotes de 500 cédulas', async () => {
    const cedulas = Array.from({ length: 1200 }, (_, i) => String(i));
    await makeService().lookup(cedulas);
    expect(censoRepo.find).toHaveBeenCalledTimes(3);
  });

  it('devuelve un mapa cédula -> { votingPlaceKey, mesa }', async () => {
    censoRepo.find.mockResolvedValue([{ cedula: '1', votingPlaceKey: '03-001-90-01', mesa: 4 }]);
    const result = await makeService().lookup(['1', '2']);
    expect(result.get('1')).toEqual({ votingPlaceKey: '03-001-90-01', mesa: 4 });
    expect(result.has('2')).toBe(false);
  });

  it('no consulta nada con lista vacía', async () => {
    await makeService().lookup([]);
    expect(censoRepo.find).not.toHaveBeenCalled();
  });
});

describe('CensoService.crossAffiliates', () => {
  it('rellena llave, texto y mesa', async () => {
    censoRepo.find.mockResolvedValue([{ cedula: '1', votingPlaceKey: '03-001-90-01', mesa: 4 }]);
    placesRepo.find.mockResolvedValue([
      { key: '03-001-90-01', name: 'IE X', address: 'CL 1', municipality: 'BARRANQUILLA', department: 'ATLANTICO' },
    ]);

    const [affiliate] = await makeService().crossAffiliates([{ personCedula: '1' } as any]);

    expect(affiliate).toMatchObject({
      votingPlaceKey: '03-001-90-01',
      votingDepartment: 'ATLANTICO',
      votingMunicipality: 'BARRANQUILLA',
      votingPlace: 'IE X',
      votingAddress: 'CL 1',
      votingTable: '4',
      crossStatus: 'found',
    });
    expect(affiliate.crossedAt).toBeInstanceOf(Date);
  });

  it('deja los campos en null y crossStatus not_found si la cédula no está en el censo', async () => {
    const [affiliate] = await makeService().crossAffiliates([
      { personCedula: '9', votingPlaceKey: 'viejo', votingPlace: 'viejo', votingTable: '1' } as any,
    ]);
    expect(affiliate).toMatchObject({
      votingPlaceKey: null,
      votingPlace: null,
      votingAddress: null,
      votingMunicipality: null,
      votingTable: null,
      crossStatus: 'not_found',
    });
  });

  it('usa "Puesto {key}" si la llave no existe en voting_places', async () => {
    censoRepo.find.mockResolvedValue([{ cedula: '1', votingPlaceKey: '99-999-99-99', mesa: 2 }]);
    const [affiliate] = await makeService().crossAffiliates([{ personCedula: '1' } as any]);
    expect(affiliate.votingPlace).toBe('Puesto 99-999-99-99');
    expect(affiliate.votingPlaceKey).toBe('99-999-99-99');
  });
});

describe('CensoService.recrossAll', () => {
  it('cruza todos los afiliados y reporta cuántos coincidieron', async () => {
    affiliatesRepo.find.mockResolvedValue([{ personCedula: '1' }, { personCedula: '2' }]);
    censoRepo.find.mockResolvedValue([{ cedula: '2', votingPlaceKey: '03-001-01-01', mesa: 1 }]);
    affiliatesRepo.save.mockResolvedValue([]);

    const result = await makeService().recrossAll();

    expect(result).toEqual({ total: 2, matched: 1 });
    expect(affiliatesRepo.save).toHaveBeenCalled();
  });
});
