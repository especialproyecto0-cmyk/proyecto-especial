import { afterEach, describe, expect, it, vi } from 'vitest';
import { S3Client } from '@aws-sdk/client-s3';
import {
  affiliatePhotoKey,
  affiliateUploadKey,
  approvedKeyFor,
  draftSavedKey,
  draftUploadKey,
  isAffiliateUploadKey,
  isRegistryPhotoKey,
  campaignPhotoPrefix,
  deletePhoto,
  deletePhotoPrefix,
  existingPhotoKeys,
  leaderVisitPhotoKey,
  photoThumbUrl,
  photoUploadTicket,
  photoViewUrl,
  roundPhotoKey,
  setPhotoStorageForTests,
  thumbKeyOf,
} from './photo-storage.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

// Firmar es un cálculo local: un cliente con llaves de mentira alcanza. Lo que
// sí va a Amazon (listar, preguntar, borrar) lo atiende `send` de mentira.
function fakeStorage(objects: string[] = []) {
  const store = new Set(objects);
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
      if (op === 'HeadObjectCommand') {
        if (store.has(cmd.input.Key)) return {};
        throw Object.assign(new Error('NotFound'), {
          $metadata: { httpStatusCode: 404 },
        });
      }
      if (op === 'ListObjectsV2Command') {
        // de a 2 por página, para probar la paginación; como en Amazon, la
        // página siguiente sigue después de la última llave entregada
        const after = cmd.input.ContinuationToken ?? '';
        const all = [...store]
          .filter((k) => k.startsWith(cmd.input.Prefix) && k > after)
          .sort();
        const page = all.slice(0, 2);
        const more = all.length > 2;
        return {
          Contents: page.map((Key) => ({ Key })),
          IsTruncated: more,
          NextContinuationToken: more ? page[1] : undefined,
        };
      }
      if (op === 'DeleteObjectsCommand') {
        for (const o of cmd.input.Delete.Objects) store.delete(o.Key);
        return {};
      }
      throw new Error(`no esperado: ${op}`);
    },
  );
  (client as unknown as { send: typeof send }).send = send;
  setPhotoStorageForTests({ client, bucket: 'eve-imagenes' });
  return { store, send };
}

afterEach(() => {
  setPhotoStorageForTests(null);
  vi.useRealTimers();
});

describe('fotos en Amazon — dónde va cada una', () => {
  it('por campaña, tipo y cédula; la miniatura en el mismo camino', () => {
    expect(affiliatePhotoKey('1001', 1)).toBe('c1/afiliados/1001.jpg');
    // la campaña sale de la petición si no se dice
    expect(
      tenantStorage.run({ campaignId: 7, dataSource: {} as any }, () =>
        affiliatePhotoKey('1001'),
      ),
    ).toBe('c7/afiliados/1001.jpg');
    expect(() => affiliatePhotoKey('1001')).toThrow(
      'No hay una campaña activa',
    );
    // 11 oct 2026 a las 2 a. m. UTC todavía es 10 de octubre en Colombia
    expect(
      leaderVisitPhotoKey(
        { id: 55, leaderCedula: '2002', createdAt: '2026-10-11T02:00:00Z' },
        'house',
        3,
      ),
    ).toBe('c3/pedagogia-lideres/2002/2026-10-10_visita-55_casa.jpg');
    expect(roundPhotoKey(4, 'PEDA-37/../x', 1)).toBe(
      'c1/pedagogia-afiliados/ronda-4/PEDA-37____x.jpg',
    );
    expect(thumbKeyOf('c1/afiliados/1001.jpg')).toBe(
      'c1/miniaturas/afiliados/1001.jpg',
    );
    expect(campaignPhotoPrefix(12)).toBe('c12/');
  });
});

describe('fotos en Amazon — subir y ver', () => {
  it('el permiso de subida es solo para esa llave y su miniatura, JPEG y con tope', async () => {
    fakeStorage();
    const t = await photoUploadTicket('c1/afiliados/1001.jpg');
    expect(t.key).toBe('c1/afiliados/1001.jpg');
    expect(t.photo.fields.key).toBe('c1/afiliados/1001.jpg');
    expect(t.thumb.fields.key).toBe('c1/miniaturas/afiliados/1001.jpg');
    expect(t.photo.fields['Content-Type']).toBe('image/jpeg');
    const policy = (f: Record<string, string>) =>
      JSON.parse(Buffer.from(f.Policy, 'base64').toString());
    expect(policy(t.photo.fields).conditions).toContainEqual([
      'content-length-range',
      1,
      3 * 1024 * 1024,
    ]);
    expect(policy(t.thumb.fields).conditions).toContainEqual([
      'content-length-range',
      1,
      300 * 1024,
    ]);
    expect(policy(t.photo.fields).conditions).toContainEqual([
      'eq',
      '$Content-Type',
      'image/jpeg',
    ]);
    // atado a esa llave y ese bucket: no sirve para subir otra foto
    expect(policy(t.photo.fields).conditions).toContainEqual({
      key: 'c1/afiliados/1001.jpg',
    });
    expect(policy(t.thumb.fields).conditions).toContainEqual({
      key: 'c1/miniaturas/afiliados/1001.jpg',
    });
    expect(policy(t.photo.fields).conditions).toContainEqual({
      bucket: 'eve-imagenes',
    });
  });

  it('la dirección para ver es la misma durante la hora y cambia si la foto se reemplaza', async () => {
    fakeStorage();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-11T15:10:00Z'));
    const key = 'c1/afiliados/1001.jpg';
    const subida = '2026-10-01T08:00:00Z';
    const a = await photoViewUrl(key, subida);
    vi.setSystemTime(new Date('2026-10-11T15:50:00Z'));
    expect(await photoViewUrl(key, subida)).toBe(a);
    // reemplazada a las 15:40: dirección nueva (el navegador no muestra la vieja)
    const nueva = await photoViewUrl(key, '2026-10-11T15:40:00Z');
    expect(nueva).not.toBe(a);
    expect(nueva).toContain('X-Amz-Date=20261011T154000Z');
    vi.setSystemTime(new Date('2026-10-11T16:05:00Z'));
    expect(await photoViewUrl(key, subida)).not.toBe(a);
    expect(a).toContain('/c1/afiliados/1001.jpg?');
    expect(a).toContain('X-Amz-Expires=7200');
    expect(await photoThumbUrl(key, subida)).toContain(
      '/c1/miniaturas/afiliados/1001.jpg?',
    );
  });

  it('lo que no es una foto de Amazon no se firma', async () => {
    fakeStorage();
    for (const old of [
      'eve-afiliados/1001',
      'https://res.cloudinary.com/x/1001.jpg',
      'c1/../c2/afiliados/1.jpg',
      null,
    ]) {
      expect(await photoViewUrl(old, null)).toBeNull();
      expect(await photoThumbUrl(old, null)).toBeNull();
    }
  });
});

describe('fotos en Amazon — buscar y borrar', () => {
  it('dice cuáles fotos ya existen (pocas: una a una; muchas: listando)', async () => {
    const { send } = fakeStorage(['c1/afiliados/1.jpg', 'c1/afiliados/3.jpg']);
    const few = await existingPhotoKeys([
      'c1/afiliados/1.jpg',
      'c1/afiliados/2.jpg',
      'c1/afiliados/3.jpg',
    ]);
    expect([...few].sort()).toEqual([
      'c1/afiliados/1.jpg',
      'c1/afiliados/3.jpg',
    ]);
    expect(send).toHaveBeenCalledTimes(3);

    send.mockClear();
    const many = Array.from({ length: 150 }, (_, i) => `c1/afiliados/${i}.jpg`);
    expect([...(await existingPhotoKeys(many))].sort()).toEqual([
      'c1/afiliados/1.jpg',
      'c1/afiliados/3.jpg',
    ]);
    expect(
      send.mock.calls.every(
        (c) => c[0].constructor.name === 'ListObjectsV2Command',
      ),
    ).toBe(true);
  });

  it('borra una foto y su miniatura (y nada más)', async () => {
    const { store } = fakeStorage([
      'c1/afiliados/1.jpg',
      'c1/miniaturas/afiliados/1.jpg',
      'c1/afiliados/2.jpg',
      'c1/miniaturas/afiliados/2.jpg',
    ]);
    await deletePhoto('c1/afiliados/1.jpg');
    expect([...store].sort()).toEqual([
      'c1/afiliados/2.jpg',
      'c1/miniaturas/afiliados/2.jpg',
    ]);
    for (const bad of ['', 'c1/', '../c1/afiliados/2.jpg', 'eve-afiliados/1'])
      await expect(deletePhoto(bad)).rejects.toThrow('Camino inválido');
  });

  it('borra todas las fotos de una campaña (y solo esas)', async () => {
    const { store } = fakeStorage([
      'c2/afiliados/1.jpg',
      'c2/afiliados/2.jpg',
      'c2/miniaturas/afiliados/1.jpg',
      'c2/pedagogia-afiliados/ronda-1/5.jpg',
      'c20/afiliados/1.jpg',
      'c1/afiliados/1.jpg',
    ]);
    expect(await deletePhotoPrefix('c2/')).toBe(4);
    expect([...store].sort()).toEqual([
      'c1/afiliados/1.jpg',
      'c20/afiliados/1.jpg',
    ]);
    for (const bad of ['', 'c2', 'c2/afiliados/', '/', 'x/'])
      await expect(deletePhotoPrefix(bad)).rejects.toThrow('Camino inválido');
  });
});

// Hallazgos n.º 103 y 104: los permisos de subida apuntan a caminos que ninguna foto guardada usa
describe('fotos en Amazon — caminos de subida', () => {
  it('la del afiliado: un camino nuevo por permiso, que no es la foto vigente ni la aprobada', () => {
    const a = affiliateUploadKey('1001', 'm1', 1);
    expect(a).toBe('c1/afiliados/subidas/1001/m1.jpg');
    expect(affiliateUploadKey('1001', undefined, 1)).not.toBe(affiliateUploadKey('1001', undefined, 1));
    expect(isAffiliateUploadKey(a, '1001', 1)).toBe(true);
    expect(isAffiliateUploadKey(a, '1002', 1)).toBe(false);
    expect(isAffiliateUploadKey(a, '1001', 2)).toBe(false);
    expect(isAffiliateUploadKey(affiliatePhotoKey('1001', 1), '1001', 1)).toBe(false);
    expect(isAffiliateUploadKey('c1/afiliados/subidas/1001/../1002.jpg', '1001', 1)).toBe(false);
    // La aprobada se saca solo de la foto vigente, nunca de una subida
    expect(approvedKeyFor(a)).toBeNull();
  });

  it('la de un registro: se sube a un camino que no es de ningún registro y se guarda una copia con su marca', () => {
    expect(draftUploadKey(41, 1)).toBe('c1/planillas/subidas/registro-41.jpg');
    expect(isRegistryPhotoKey(draftUploadKey(41, 1))).toBe(false);
    expect(draftSavedKey(41, 'm1', 1)).toBe('c1/planillas/registro-41-m1.jpg');
    expect(isRegistryPhotoKey(draftSavedKey(41, undefined, 1))).toBe(true);
  });
});
