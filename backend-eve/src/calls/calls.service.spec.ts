import { describe, it, expect, vi } from 'vitest';
import { In } from 'typeorm';
import { CallsService } from './calls.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { CallLog } from './call-log.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';

function buildService(securityCode = '654321') {
  const callsRepository = mockRepository<CallLog>();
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
