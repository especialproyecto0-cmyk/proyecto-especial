import { describe, it, expect, vi } from 'vitest';
import { In } from 'typeorm';
import { CallsService } from './calls.service.js';
import { parseCallsHistoryQuery } from './calls-history.js';
import { mockRepository } from '../../test/mock-repository.js';
import { CallLog } from './call-log.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';

function buildService(securityCode = '654321') {
  const callsRepository = mockRepository<CallLog>();
  // Las consultas a mano del historial (ver calls-history.ts)
  (callsRepository as unknown as { query: unknown }).query = vi.fn();
  const affiliatesRepository = mockRepository<Affiliate>();
  const tenancy = {
    currentSecurityCode: () => securityCode,
  } as unknown as TenancyService;
  const service = new CallsService(
    callsRepository,
    affiliatesRepository,
    tenancy,
  );
  return { service, callsRepository, affiliatesRepository };
}

describe('CallsService.removeMany — borrar llamadas en bloque', () => {
  it('con el código de la campaña borra exactamente las llamadas pedidas (sin repetidas)', async () => {
    const { service, callsRepository } = buildService();
    vi.mocked(callsRepository.delete).mockResolvedValue({
      affected: 3,
      raw: [],
    });
    const result = await service.removeMany([4, 7, 7, 9], '654321');
    expect(result).toEqual({ deleted: 3 });
    expect(callsRepository.delete).toHaveBeenCalledWith({ id: In([4, 7, 9]) });
  });

  it('muchas llamadas se borran por partes', async () => {
    const { service, callsRepository } = buildService();
    vi.mocked(callsRepository.delete).mockImplementation(
      async (where: any) => ({ affected: where.id.value.length, raw: [] }),
    );
    const ids = Array.from({ length: 12_000 }, (_, i) => i + 1);
    expect(await service.removeMany(ids, '654321')).toEqual({
      deleted: 12_000,
    });
    expect(callsRepository.delete).toHaveBeenCalledTimes(3);
  });

  it('con el código equivocado no borra nada', async () => {
    const { service, callsRepository } = buildService();
    await expect(service.removeMany([1, 2], '000000')).rejects.toThrow(
      'Código de seguridad incorrecto',
    );
    expect(callsRepository.delete).not.toHaveBeenCalled();
  });

  it('una lista vacía o con basura no borra nada', async () => {
    const { service, callsRepository } = buildService();
    await expect(service.removeMany([], '654321')).rejects.toThrow(
      'No hay llamadas para borrar',
    );
    await expect(
      service.removeMany(['x', -1, 1.5, null], '654321'),
    ).rejects.toThrow('No hay llamadas para borrar');
    await expect(service.removeMany('1,2', '654321')).rejects.toThrow(
      'No hay llamadas para borrar',
    );
    expect(callsRepository.delete).not.toHaveBeenCalled();
  });
});

describe('CallsService.removeByFilter — «Borrar todas las filtradas» (punto 58)', () => {
  const q = parseCallsHistoryQuery({ result: 'buzon' });

  it('si ya no son las que veía, no borra nada y lo dice', async () => {
    const { service, callsRepository } = buildService();
    vi.mocked(callsRepository.query).mockResolvedValueOnce([{ total: 12, last: 90 }]);
    await expect(service.removeByFilter(q, 10, '654321')).rejects.toThrow('Ahora son 12 llamadas con esos filtros, no 10');
    expect(callsRepository.delete).not.toHaveBeenCalled();
  });

  it('con el código equivocado no mira ni borra nada', async () => {
    const { service, callsRepository } = buildService();
    await expect(service.removeByFilter(q, 10, '000000')).rejects.toThrow('Código de seguridad incorrecto');
    expect(callsRepository.query).not.toHaveBeenCalled();
    expect(callsRepository.delete).not.toHaveBeenCalled();
  });

  it('borra de a partes, solo las del filtro y hasta la última que se veía', async () => {
    const { service, callsRepository } = buildService();
    const query = vi.mocked(callsRepository.query);
    query.mockResolvedValueOnce([{ total: 7_000, last: 9_999 }]);
    query.mockResolvedValueOnce(Array.from({ length: 5_000 }, (_, i) => ({ id: i + 1 })));
    query.mockResolvedValueOnce(Array.from({ length: 2_000 }, (_, i) => ({ id: 5_001 + i })));
    vi.mocked(callsRepository.delete).mockImplementation(async (where: any) => ({ affected: where.id.value.length, raw: [] }));
    expect(await service.removeByFilter(q, 7_000, '654321')).toEqual({ deleted: 7_000 });
    const [pick, params] = query.mock.calls[1] as [string, unknown[]];
    expect(pick).toContain('WHERE c.result = $1 AND c.id <= $2 LIMIT 5000');
    expect(params).toEqual(['buzon', 9_999]);
    expect(query.mock.calls[2][0]).toContain('LIMIT 2000');
    expect(callsRepository.delete).toHaveBeenCalledTimes(2);
  });
});

describe('CallsService.bulkImport — carga de llamadas desde Excel', () => {
  it('guarda de a 2.000 por consulta, y lo que no se reconoce no entra', async () => {
    const { service, callsRepository, affiliatesRepository } = buildService();
    vi.mocked(affiliatesRepository.find).mockImplementation(
      async (options: any) =>
        options.where.personCedula.value.map((personCedula: string) => ({
          personCedula,
          person: { firstName: 'ANA', lastName: 'PRUEBA' },
        })) as Affiliate[],
    );
    vi.mocked(callsRepository.create).mockImplementation(
      (data: any) => data as CallLog,
    );
    const rows = Array.from({ length: 4_500 }, (_, i) => ({
      personCedula: String(i),
      resultRaw: 'No contestó',
    }));
    rows.push({ personCedula: '9', resultRaw: 'Quién sabe' });

    const results = await service.bulkImport(rows, '777');

    expect(results.filter((r) => r.success)).toHaveLength(4_500);
    expect(results.at(-1)).toMatchObject({ success: false });
    const parts = vi
      .mocked(callsRepository.insert)
      .mock.calls.map(([part]) => (part as CallLog[]).length);
    expect(parts).toEqual([2_000, 2_000, 500]);
    expect(
      (vi.mocked(callsRepository.insert).mock.calls[0][0] as CallLog[])[0],
    ).toMatchObject({ personCedula: '0', callerCedula: '777', result: 'no_contesta' });
  });
});

// Tanda A2, hallazgo n.º 164: la nota de una llamada con tope, y el historial de un afiliado con las más nuevas
describe('CallsService: tope de las notas y del historial', () => {
  it('una nota de más de 500 letras no se guarda', async () => {
    const { service, callsRepository, affiliatesRepository } = buildService();
    vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({ personCedula: '1' } as Affiliate);
    await expect(service.registerCall('1', '2', 'no_contesta', 'x'.repeat(501), null)).rejects.toThrow('hasta 500 letras');
    expect(callsRepository.save).not.toHaveBeenCalled();
  });
  it('el historial de un afiliado trae como mucho las 100 más nuevas', async () => {
    const { service, callsRepository } = buildService();
    vi.mocked(callsRepository.find).mockResolvedValue([]);
    await service.getHistory('1');
    expect(callsRepository.find).toHaveBeenCalledWith(expect.objectContaining({ take: 100, order: { calledAt: 'DESC' } }));
  });
});
