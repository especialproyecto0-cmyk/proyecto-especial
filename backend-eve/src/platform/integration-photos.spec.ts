import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import type { DataSource } from 'typeorm';
import { setPhotoStorageForTests, thumbKeyOf } from '../storage/photo-storage.js';
import { copyIntegrationPhotos, type PhotoToCopy } from './integration-photos.js';

// Amazon de mentira: guarda llaves; copiar exige que exista la de origen.
function fakeStorage(objects: string[]) {
  const store = new Set(objects);
  const client = new S3Client({ region: 'us-east-2', credentials: { accessKeyId: 'AKIAPRUEBA', secretAccessKey: 'secreta' } });
  const send = vi.fn(async (cmd: { constructor: { name: string }; input: Record<string, any> }) => {
    const op = cmd.constructor.name;
    if (op === 'CopyObjectCommand') {
      const from = String(cmd.input.CopySource).replace(/^eve-imagenes\//, '');
      if (!store.has(from)) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
      store.add(cmd.input.Key);
      return {};
    }
    if (op === 'DeleteObjectsCommand') {
      for (const o of cmd.input.Delete.Objects) store.delete(o.Key);
      return {};
    }
    throw new Error(`No esperado: ${op}`);
  });
  (client as unknown as { send: typeof send }).send = send;
  setPhotoStorageForTests({ client, bucket: 'eve-imagenes' });
  return { store, send };
}

// La base de mentira: quién del destino sigue sin foto (el UPDATE solo pisa si está vacía)
function fakeMain(withoutPhoto: string[]) {
  const empty = new Set(withoutPhoto);
  const updates: unknown[][] = [];
  const query = vi.fn(async (_sql: string, params: unknown[]) => {
    updates.push(params);
    const cedula = String(params[0]);
    if (!empty.has(cedula)) return [[], 0];
    empty.delete(cedula);
    return [[], 1];
  });
  return { main: { query } as unknown as DataSource, updates };
}

const photo = (cedula: string, photoPath: string): PhotoToCopy => ({
  cedula,
  photoPath,
  photoAt: new Date('2026-10-30T15:00:00Z'),
  photoByName: 'ANA GOMEZ',
  photoByRole: 'admin',
  photoByCedula: '900',
});

afterEach(() => setPhotoStorageForTests(null));

describe('Integrar: la foto de la persona pasa a la otra campaña', () => {
  it('se copia con un camino de la campaña destino (foto y miniatura) y se anota con quién la puso', async () => {
    const src = 'c5/personas/111/abc.jpg';
    const { store } = fakeStorage([src, thumbKeyOf(src)]);
    const { main, updates } = fakeMain(['111']);
    const out = await copyIntegrationPhotos(main, 9, [photo('111', src)]);
    expect(out).toEqual({ copied: 1, missing: 0, failed: 0 });
    const copied = [...store].filter((k) => k.startsWith('c9/personas/111/'));
    expect(copied).toHaveLength(1);
    expect(store.has(thumbKeyOf(copied[0]))).toBe(true);
    // El original sigue en el origen
    expect(store.has(src)).toBe(true);
    expect(updates[0]).toEqual(['111', copied[0], new Date('2026-10-30T15:00:00Z'), 'ANA GOMEZ', 'admin', '900']);
  });

  it('la foto de registro del origen también pasa, como foto de la persona en el destino', async () => {
    const src = 'c5/planillas/registro-77.jpg';
    const { store } = fakeStorage([src]);
    const { main } = fakeMain(['222']);
    const out = await copyIntegrationPhotos(main, 9, [photo('222', src)]);
    expect(out.copied).toBe(1);
    expect([...store].some((k) => /^c9\/personas\/222\/[\w-]+\.jpg$/.test(k))).toBe(true);
  });

  it('si mientras tanto le pusieron foto en el destino, se deja esa y se borra la copia', async () => {
    const src = 'c5/personas/333/abc.jpg';
    const { store } = fakeStorage([src]);
    const { main } = fakeMain([]);
    const out = await copyIntegrationPhotos(main, 9, [photo('333', src)]);
    expect(out.copied).toBe(0);
    expect([...store].some((k) => k.startsWith('c9/'))).toBe(false);
  });

  it('si la foto ya no está en Amazon, no se anota nada y sigue con las demás', async () => {
    const ok = 'c5/personas/444/abc.jpg';
    fakeStorage([ok]);
    const { main, updates } = fakeMain(['444', '555']);
    const out = await copyIntegrationPhotos(main, 9, [photo('555', 'c5/personas/555/no-esta.jpg'), photo('444', ok)]);
    expect(out).toEqual({ copied: 1, missing: 1, failed: 0 });
    expect(updates.map((u) => u[0])).toEqual(['444']);
  });

  it('muchas a la vez: todas, de a varias', async () => {
    const list = Array.from({ length: 25 }, (_, i) => photo(String(1000 + i), `c5/personas/${1000 + i}/f.jpg`));
    fakeStorage(list.map((p) => p.photoPath));
    const { main } = fakeMain(list.map((p) => p.cedula));
    expect((await copyIntegrationPhotos(main, 9, list)).copied).toBe(25);
  });
});

// Por validar n.º 9 de la fase 4: si copiar una foto falla, el registro del servidor no lleva la cédula ni el camino de
// la foto (que la lleva), como pide el hallazgo n.º 14
describe('Integrar: el registro del servidor cuando falla copiar una foto', () => {
  it('dice a qué campaña y por qué, sin la cédula de la persona', async () => {
    const cedula = '1098765432';
    const src = `c5/personas/${cedula}/abc.jpg`;
    const { send } = fakeStorage([src]);
    send.mockRejectedValueOnce(new Error(`Access Denied copiando ${src}`));
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { main } = fakeMain([cedula]);
    const out = await copyIntegrationPhotos(main, 9, [photo(cedula, src)]);
    expect(out.failed).toBe(1);
    const lines = warn.mock.calls.map((c) => String(c[0]));
    warn.mockRestore();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('campaña 9');
    expect(lines[0], 'sin la cédula').not.toContain(cedula);
    expect(lines[0], 'sin números largos').not.toMatch(/\d{6,}/);
  });
});
