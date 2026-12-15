import { describe, it, expect, vi } from 'vitest';
import { DataSource } from 'typeorm';
import {
  NeighborhoodsService,
  NEW_PER_CAMPAIGN,
} from './neighborhoods.service.js';

type Row = {
  id: number;
  key: string;
  name: string;
  status: 'ok' | 'new' | 'alias';
  aliasOf: number | null;
  campaignId: number | null;
};

function serviceWith(
  rows: Row[],
  current?: number,
  people: Array<{ key: string; n: number }> = [],
) {
  const inserted: unknown[] = [];
  const builder = {
    insert: () => builder,
    values: (v: unknown) => {
      inserted.push(v);
      return builder;
    },
    orIgnore: () => builder,
    execute: async () => ({}),
  };
  const repo = {
    find: vi.fn(async () => rows),
    createQueryBuilder: () => builder,
  };
  const main = { query: vi.fn(async () => people) } as unknown as DataSource;
  const tenancy = {
    currentCampaignId: () => current,
    listCampaigns: () => [{ id: 1, name: 'Uno' }],
  };
  const service = new NeighborhoodsService(
    repo as never,
    main,
    tenancy as never,
    {} as never,
  );
  return { service, inserted, repo };
}

describe('barrios por revisar: cada campaña ve los suyos y tiene tope (n.º 85)', () => {
  const rows: Row[] = [
    {
      id: 1,
      key: 'EL HIPODROMO',
      name: 'EL HIPODROMO',
      status: 'ok',
      aliasOf: null,
      campaignId: null,
    },
    {
      id: 2,
      key: 'HIPODROMO',
      name: 'HIPODROMO',
      status: 'alias',
      aliasOf: 1,
      campaignId: 5,
    },
    {
      id: 3,
      key: 'NUEVO DE LA 5',
      name: 'NUEVO DE LA 5',
      status: 'new',
      aliasOf: null,
      campaignId: 5,
    },
    {
      id: 4,
      key: 'NUEVO DE LA 7',
      name: 'NUEVO DE LA 7',
      status: 'new',
      aliasOf: null,
      campaignId: 7,
    },
  ];

  it('al escoger, los de la lista y los nuevos de la propia campaña; los nuevos de otra no', async () => {
    const { service } = serviceWith(rows, 5);
    const out = await service.names();
    expect(out.names).toEqual(['EL HIPODROMO', 'NUEVO DE LA 5']);
    expect(out.aliases).toEqual({ HIPODROMO: 'EL HIPODROMO' });
  });

  it('una campaña con el tope lleno no agrega más a la lista (la persona se guarda igual)', async () => {
    const many: Row[] = Array.from({ length: NEW_PER_CAMPAIGN }, (_, i) => ({
      id: 100 + i,
      key: `FALSO ${i}`,
      name: `FALSO ${i}`,
      status: 'new',
      aliasOf: null,
      campaignId: 9,
    }));
    const { service, inserted } = serviceWith(many);
    await service.refresh();
    const entry = (campaignId: number) => ({
      name: 'OTRO',
      key: 'OTRO',
      source: 'form' as const,
      campaignId,
      username: null,
      role: null,
    });
    const insertNew = (
      service as unknown as { insertNew: (e: unknown) => Promise<boolean> }
    ).insertNew.bind(service);
    expect(await insertNew(entry(9))).toBe(false);
    expect(inserted).toHaveLength(0);
    // Otra campaña sí
    expect(await insertNew(entry(2))).toBe(true);
    expect(inserted).toHaveLength(1);
  });
});

describe('«Cargar una lista» con muchos barrios no frena el servidor (n.º 172)', () => {
  it('la vista previa con 40 mil barrios y correcciones tarda poco', async () => {
    const rows: Row[] = [];
    for (let i = 0; i < 40_000; i++)
      rows.push({
        id: i + 1,
        key: `B ${i}`,
        name: `B ${i}`,
        status: i % 4 === 0 ? 'alias' : 'new',
        aliasOf: i % 4 === 0 ? i + 2 : null,
        campaignId: 3,
      });
    const { service } = serviceWith(rows, undefined, [
      { key: 'B 1', n: 4 },
      { key: 'B 0', n: 2 },
    ]);
    const started = Date.now();
    const plan = await service.replacePlan(['B 5']);
    expect(Date.now() - started).toBeLessThan(2000);
    // B 1 tiene a sus 4 y a los 2 de su corrección (B 0)
    expect(plan.remove[0]).toEqual({ id: 2, name: 'B 1', people: 6 });
  });
});
