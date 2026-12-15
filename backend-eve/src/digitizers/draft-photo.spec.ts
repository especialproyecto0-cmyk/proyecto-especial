import { afterEach, describe, expect, it, vi } from 'vitest';
import { S3Client } from '@aws-sdk/client-s3';
import { CoordinatorDigitService } from './coordinator-digit.service.js';
import { DigitizerSheetsService } from './digitizer-sheets.service.js';
import {
  draftPhotoKey,
  draftUploadKey,
  isRegistryPhotoKey,
  setPhotoStorageForTests,
} from '../storage/photo-storage.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

// Hallazgo n.º 103: el permiso de la foto de un registro apuntaba a la misma llave que guardaba el registro, y con
// uno pedido antes de que el verificador decidiera (o de que el Admin integrara la planilla) se cambiaba la foto ya
// revisada. Ahora el permiso apunta a un camino de subida que ningún registro usa y el servidor, al guardarla, la
// copia a una llave propia (con su marca) a la que no apunta ningún permiso.

// Amazon de mentira con lo que hay en cada llave: copiar exige que exista el origen
function amazon(objects: Record<string, string>) {
  const store = new Map(Object.entries(objects));
  const client = new S3Client({
    region: 'us-east-2',
    credentials: { accessKeyId: 'AKIAPRUEBA', secretAccessKey: 'secreta' },
  });
  const send = vi.fn(
    async (cmd: {
      constructor: { name: string };
      input: Record<string, any>;
    }) => {
      const op = cmd.constructor.name;
      if (op === 'CopyObjectCommand') {
        const from = String(cmd.input.CopySource).replace(
          /^eve-imagenes\//,
          '',
        );
        if (!store.has(from))
          throw Object.assign(new Error('NoSuchKey'), {
            name: 'NoSuchKey',
            $metadata: { httpStatusCode: 404 },
          });
        store.set(cmd.input.Key, store.get(from)!);
        return {};
      }
      if (op === 'DeleteObjectsCommand') {
        for (const o of cmd.input.Delete.Objects) store.delete(o.Key);
        return {};
      }
      throw new Error(`No esperado: ${op}`);
    },
  );
  (client as unknown as { send: typeof send }).send = send;
  setPhotoStorageForTests({ client, bucket: 'eve-imagenes' });
  return store;
}

const inCampaign1 = <T>(fn: () => Promise<T>) =>
  tenantStorage.run({ campaignId: 1, dataSource: {} as never }, fn);
const ID = 41;
const UP = 'c1/planillas/subidas/registro-41.jpg';

// Los dos caminos que guardan la foto de un registro: el coordinador (o su ayudante) y el digitador en modo planilla
const cases = [
  {
    who: 'el coordinador',
    build: (draft: object, affected: number) => {
      const s = Object.create(CoordinatorDigitService.prototype) as any;
      s.draftsRepository = { update: vi.fn(async () => ({ affected })) };
      s.myEditableDraft = vi.fn(async () => draft);
      return {
        update: s.draftsRepository.update,
        ticket: () => s.photoTicket({}, ID),
        save: (key: unknown) => s.savePhoto({}, ID, key),
      };
    },
  },
  {
    who: 'el digitador (modo planilla)',
    build: (draft: object, affected: number) => {
      const s = Object.create(DigitizerSheetsService.prototype) as any;
      s.draftsRepository = { update: vi.fn(async () => ({ affected })) };
      s.myPendingDraft = vi.fn(async () => draft);
      return {
        update: s.draftsRepository.update,
        ticket: () => s.draftPhotoTicket('dig', ID),
        save: (key: unknown) => s.saveDraftPhoto('dig', ID, key),
      };
    },
  },
];

describe.each(cases)(
  'La foto del registro de $who (hallazgo n.º 103)',
  ({ build }) => {
    afterEach(() => setPhotoStorageForTests(null));

    it('el permiso es para el camino de subida, que ningún registro usa', async () => {
      amazon({});
      const t = await inCampaign1(() =>
        build({ id: ID, photoPath: null }, 1).ticket(),
      );
      expect(t.key).toBe(draftUploadKey(ID, 1));
      expect(isRegistryPhotoKey(t.key)).toBe(false);
    });

    it('al guardarla, la copia a su propia llave, borra la subida y la copia de antes', async () => {
      const before = 'c1/planillas/registro-41-viejo.jpg';
      const store = amazon({ [UP]: 'foto-2', [before]: 'foto-1' });
      const s = build({ id: ID, photoPath: before }, 1);
      await inCampaign1(() => s.save(UP));
      const [, set] = s.update.mock.calls[0] as unknown as [
        unknown,
        { photoPath: string },
      ];
      expect(isRegistryPhotoKey(set.photoPath)).toBe(true);
      expect(set.photoPath).not.toBe(UP);
      expect(set.photoPath).toMatch(
        /^c1\/planillas\/registro-41-[A-Za-z0-9_-]+\.jpg$/,
      );
      expect(store.get(set.photoPath)).toBe('foto-2');
      expect(store.has(UP)).toBe(false);
      expect(store.has(before)).toBe(false);
      // Un permiso viejo escribe otra vez en el camino de subida: la guardada no cambia
      store.set(UP, 'foto-3');
      expect(store.get(set.photoPath)).toBe('foto-2');
    });

    it('solo el camino de subida de ese registro; la llave de antes (la que guardaba el registro) no', async () => {
      amazon({});
      const s = build({ id: ID, photoPath: null }, 1);
      for (const bad of [
        draftPhotoKey(ID, 1),
        'c1/planillas/subidas/registro-42.jpg',
        'c2/planillas/subidas/registro-41.jpg',
        '',
      ])
        await expect(inCampaign1(() => s.save(bad))).rejects.toThrow(
          'Foto inválida',
        );
      expect(s.update).not.toHaveBeenCalled();
    });

    it('si se decidió mientras tanto, no se guarda y la copia se borra', async () => {
      const store = amazon({ [UP]: 'foto-2' });
      const s = build({ id: ID, photoPath: null }, 0);
      await expect(inCampaign1(() => s.save(UP))).rejects.toThrow(
        'ya se revisó',
      );
      expect([...store.keys()]).toEqual([]);
    });

    it('si la foto no llegó a Amazon, no se guarda nada', async () => {
      amazon({});
      const s = build({ id: ID, photoPath: null }, 1);
      await expect(inCampaign1(() => s.save(UP))).rejects.toThrow('no llegó');
      expect(s.update).not.toHaveBeenCalled();
    });
  },
);
