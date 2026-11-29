import { describe, it, expect, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { AutoCrossService } from './auto-cross.service.js';
import type { CensusService } from './census.service.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';

// El cruce solo de las Edil después de cada carga
describe('AutoCrossService', () => {
  function build(cross: () => Promise<unknown>) {
    const census = { crossAffiliates: vi.fn(cross), crossDone: vi.fn(async () => undefined) };
    const tenancy = {
      findCampaign: vi.fn(() => ({ id: 7, type: 'edil', censusEnabled: true })),
      run: vi.fn((_id: number, fn: () => Promise<unknown>) => fn()),
    };
    const service = new AutoCrossService(tenancy as unknown as TenancyService, census as unknown as CensusService);
    return { service, census };
  }

  // n.º 61: el Admin o el Super Admin ya la estaba cruzando
  it('si la campaña ya se está cruzando, espera a que termine y la cruza otra vez (lo recién cargado no se pierde)', async () => {
    const answers: Array<() => Promise<unknown>> = [
      () => Promise.reject(new ConflictException('Ya se está cruzando el censo de esta campaña.')),
      () => Promise.resolve({ total: 3, found: 2, notFound: 1, extraApplied: 0 }),
    ];
    const { service, census } = build(() => answers.shift()!());
    service.schedule(7);
    await vi.waitFor(() => expect(census.crossAffiliates).toHaveBeenCalledTimes(2));
    expect(census.crossDone).toHaveBeenCalledWith(7);
    expect(answers).toHaveLength(0);
  });

  it('si falla por otra cosa (sin censo, sin divipol), no insiste', async () => {
    const { service, census } = build(() => Promise.reject(new Error('Falta el archivo divipol.DBF. Súbelo primero.')));
    service.schedule(7);
    await vi.waitFor(() => expect(census.crossAffiliates).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(census.crossAffiliates).toHaveBeenCalledTimes(1);
    expect(census.crossDone).not.toHaveBeenCalled();
  });
});
