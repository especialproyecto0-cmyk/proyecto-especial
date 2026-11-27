import { describe, expect, it, vi } from 'vitest';
import {
  DigitizerSheetsService,
  LEFT_OUT,
  LEFT_OUT_TEXT,
  cleanIds,
} from './digitizer-sheets.service.js';
import { mockRepository } from '../../test/mock-repository.js';

// Punto 77: al integrar, los que ya se habían eliminado no entran salvo que el Admin los marque; y el modo
// planilla queda por defecto al prenderlo, con el código de seguridad para pasar a directo.

function service({
  sheet = {
    id: 7,
    status: 'open',
    fromCoordinator: null as string | null,
    enteredBy: 'carla',
    enteredByName: 'CARLA',
  },
  drafts = [] as Array<Record<string, any>>,
  removed = [] as string[],
  campaign = {
    id: 1,
    digitizerSheetsEnabled: true,
    digitizerMode: 'sheets',
  } as Record<string, any>,
  codeOk = true,
} = {}) {
  const sheets = mockRepository<any>();
  vi.mocked(sheets.findOneBy).mockResolvedValue(sheet);
  vi.mocked(sheets.update).mockResolvedValue({ affected: 1 } as any);
  const draftsRepo = mockRepository<any>();
  vi.mocked(draftsRepo.find).mockResolvedValue(drafts);
  vi.mocked(draftsRepo.update).mockResolvedValue({ affected: 1 } as any);
  (draftsRepo as any).countBy = vi.fn().mockResolvedValue(0);
  vi.mocked(draftsRepo.manager.query).mockResolvedValue([{ person: false }]);
  const affiliates = {
    create: vi.fn().mockResolvedValue({ isNew: true }),
  } as any;
  const tenancy = {
    currentCampaignId: () => 1,
    findCampaign: () => campaign,
    updateCampaign: vi.fn(async (_id: number, patch: Record<string, unknown>) =>
      Object.assign(campaign, patch),
    ),
  } as any;
  const removals = {
    openFor: vi.fn(
      async (cedulas: string[]) =>
        new Map(
          cedulas
            .filter((c) => removed.includes(c))
            .map((c) => [c, { personCedula: c }]),
        ),
    ),
  } as any;
  const codes = {
    assert: vi.fn(async () =>
      codeOk
        ? undefined
        : Promise.reject(new Error('Código de seguridad incorrecto')),
    ),
  } as any;
  const s = new DigitizerSheetsService(
    sheets,
    draftsRepo,
    affiliates,
    tenancy,
    removals,
    undefined,
    codes,
  );
  return { s, draftsRepo, affiliates, tenancy, codes, campaign };
}

const draft = (
  id: number,
  cedula: string,
  extra: Record<string, any> = {},
) => ({
  id,
  personCedula: cedula,
  firstName: 'A',
  lastName: 'B',
  leaderCedula: '9',
  pending: true,
  createdAt: new Date(),
  ...extra,
});

describe('Integrar: los que ya se habían eliminado', () => {
  it('sin marcar no entran: quedan «No entró» sin el porqué para quien digitó', async () => {
    const { s, draftsRepo, affiliates } = service({
      drafts: [draft(1, '111'), draft(2, '222')],
      removed: ['222'],
    });
    const r = await s.integrate(7, 'admin', new Date());
    expect(r).toMatchObject({ new: 1, leftOut: 1 });
    expect(affiliates.create).toHaveBeenCalledTimes(1);
    expect(draftsRepo.update).toHaveBeenCalledWith(
      { id: 2 },
      { result: LEFT_OUT, resultMessage: LEFT_OUT_TEXT },
    );
  });

  it('los marcados «Que entre igual» entran', async () => {
    const { s, affiliates } = service({
      drafts: [draft(1, '111'), draft(2, '222')],
      removed: ['222'],
    });
    const r = await s.integrate(7, 'admin', new Date(), [2]);
    expect(r).toMatchObject({ new: 2, leftOut: 0 });
    expect(affiliates.create.mock.calls[1][1]).toMatchObject({
      seenByAdmin: true,
      returnHow: 'planilla',
    });
  });

  it('de un coordinador: lo que aprobó el mismo Admin entra; lo que aprobó otro verificador, no', async () => {
    const { s, affiliates } = service({
      sheet: {
        id: 7,
        status: 'open',
        fromCoordinator: '555',
        enteredBy: 'mario',
        enteredByName: 'MARIO',
      },
      drafts: [
        draft(1, '111', { verifyStatus: 'ok', verifiedBy: 'admin' }),
        draft(2, '222', { verifyStatus: 'ok', verifiedBy: 'ana' }),
      ],
      removed: ['111', '222'],
    });
    const r = await s.integrate(7, 'admin', new Date());
    expect(r).toMatchObject({ new: 1, leftOut: 1 });
    expect(affiliates.create.mock.calls[0][0]).toMatchObject({ cedula: '111' });
    expect(affiliates.create.mock.calls[0][1]).toMatchObject({
      returnHow: 'coordinador',
    });
  });

  it('la lista de ids: solo enteros, sin repetidos y con tope', () => {
    expect(cleanIds([3, '3', 'x', -1, 4.5, 8])).toEqual([3, 8]);
    expect(cleanIds(undefined)).toEqual([]);
    expect(() => cleanIds('1,2')).toThrow('La lista no es válida');
    expect(() =>
      cleanIds(Array.from({ length: 5001 }, (_, i) => i + 1)),
    ).toThrow('demasiado larga');
  });
});

describe('Modo planilla', () => {
  it('al prenderlo el Super Admin queda «En planilla»; al apagarlo, directo', async () => {
    const { s, tenancy } = service({
      campaign: {
        id: 1,
        digitizerSheetsEnabled: false,
        digitizerMode: 'direct',
      },
    });
    expect(await s.setEnabled(1, true)).toEqual({
      sheetsEnabled: true,
      mode: 'sheets',
    });
    expect(tenancy.updateCampaign).toHaveBeenLastCalledWith(1, {
      digitizerSheetsEnabled: true,
      digitizerMode: 'sheets',
    });
    expect(await s.setEnabled(1, false)).toEqual({
      sheetsEnabled: false,
      mode: 'direct',
    });
  });

  it('pasar a «Directo a la base» pide el código; volver a planilla no', async () => {
    const { s, codes, tenancy } = service();
    await s.setMode('direct', '123456');
    expect(codes.assert).toHaveBeenCalledWith('123456');
    expect(tenancy.updateCampaign).toHaveBeenLastCalledWith(1, {
      digitizerMode: 'direct',
    });
    codes.assert.mockClear();
    await s.setMode('sheets');
    expect(codes.assert).not.toHaveBeenCalled();
  });

  it('con el código malo no cambia', async () => {
    const { s, tenancy } = service({ codeOk: false });
    await expect(s.setMode('direct', '000000')).rejects.toThrow(
      'Código de seguridad incorrecto',
    );
    expect(tenancy.updateCampaign).not.toHaveBeenCalled();
  });
});
