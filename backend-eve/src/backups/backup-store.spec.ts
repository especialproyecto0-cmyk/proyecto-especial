import { describe, it, expect, vi } from 'vitest';
import type { S3Client } from '@aws-sdk/client-s3';
import { S3BackupStore } from './backup-store.js';
import { BackupMeta } from './backup-format.js';

// Un S3 de mentira, en memoria: lo justo de su API que usa el store.
function fakeS3(opts: { pageSize?: number; failPutOf?: string } = {}) {
  const files = new Map<string, Buffer>();
  const send = vi.fn(
    async (cmd: {
      constructor: { name: string };
      input: Record<string, any>;
    }) => {
      const { input } = cmd;
      switch (cmd.constructor.name) {
        case 'PutObjectCommand':
          if (opts.failPutOf && input.Key.endsWith(opts.failPutOf))
            throw new Error('sin espacio');
          files.set(input.Key, Buffer.from(input.Body));
          return {};
        case 'ListObjectsV2Command': {
          const all = [...files.keys()]
            .filter((k) => k.startsWith(input.Prefix ?? ''))
            .sort();
          const size = opts.pageSize ?? 1000;
          const start = Number(input.ContinuationToken ?? 0);
          const page = all.slice(start, start + size);
          const more = start + size < all.length;
          return {
            Contents: page.map((Key) => ({ Key })),
            IsTruncated: more,
            NextContinuationToken: more ? String(start + size) : undefined,
          };
        }
        case 'GetObjectCommand': {
          const data = files.get(input.Key);
          if (!data)
            throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
          return {
            Body: {
              transformToString: async () => data.toString(),
              transformToByteArray: async () => new Uint8Array(data),
            },
          };
        }
        case 'DeleteObjectsCommand':
          for (const o of input.Delete.Objects) files.delete(o.Key);
          return {};
      }
      throw new Error(`no esperado: ${cmd.constructor.name}`);
    },
  );
  return { client: { send } as unknown as S3Client, files, send };
}

const meta = (id: string): BackupMeta => ({
  id,
  kind: 'auto',
  createdAt: '2026-10-05T08:00:00Z',
  reason: null,
  by: null,
  campaigns: [{ id: 1, name: 'Campaña principal', affiliates: 10 }],
  bytes: 0,
  parts: 1,
});

describe('respaldos en Amazon S3', () => {
  it('se guarda en su carpeta (datos y respaldo) y vuelve entero', async () => {
    const s3 = fakeS3();
    const store = new S3BackupStore(s3.client, 'eve-backup-db');
    const data = Buffer.alloc(20 * 1024 * 1024, 7);
    const saved = await store.save(meta('20261005-080000-auto-ab12'), data);
    expect(saved).toMatchObject({ bytes: data.length, parts: 1 });
    expect([...s3.files.keys()]).toEqual([
      '20261005-080000-auto-ab12/respaldo.gz',
      '20261005-080000-auto-ab12/datos.json',
    ]);
    expect((await store.read(saved)).equals(data)).toBe(true);
    expect((await store.list()).map((m) => m.id)).toEqual([
      '20261005-080000-auto-ab12',
    ]);
  });

  it('la lista pasa de página y no ofrece uno a medio subir', async () => {
    const s3 = fakeS3({ pageSize: 1 });
    const store = new S3BackupStore(s3.client, 'eve-backup-db');
    await store.save(meta('20261005-080000-auto-ab12'), Buffer.from('a'));
    await store.save(meta('20261006-080000-auto-cd34'), Buffer.from('b'));
    s3.files.set('20261007-080000-auto-ef56/respaldo.gz', Buffer.from('c')); // sin datos.json
    s3.files.set('otra-cosa/datos.json', Buffer.from('{}'));
    expect((await store.list()).map((m) => m.id).sort()).toEqual([
      '20261005-080000-auto-ab12',
      '20261006-080000-auto-cd34',
    ]);
  });

  it('si falla la subida, no deja nada', async () => {
    const s3 = fakeS3({ failPutOf: 'datos.json' });
    const store = new S3BackupStore(s3.client, 'eve-backup-db');
    await expect(
      store.save(meta('20261005-080000-auto-ab12'), Buffer.from('a')),
    ).rejects.toThrow(/Amazon no recibió el respaldo/);
    expect(s3.files.size).toBe(0);
  });

  it('borrar quita los dos archivos; un id raro no se toca', async () => {
    const s3 = fakeS3();
    const store = new S3BackupStore(s3.client, 'eve-backup-db');
    const saved = await store.save(
      meta('20261005-080000-auto-ab12'),
      Buffer.from('a'),
    );
    await store.remove(saved);
    expect(s3.files.size).toBe(0);
    await expect(store.remove(meta('../../otro'))).rejects.toThrow(
      /Respaldo inválido/,
    );
  });
});

describe('los respaldos subidos desde el computador', () => {
  it('van aparte en el mismo bucket (subidos/<id>/) y no salen en la lista principal', async () => {
    const { client, files } = fakeS3();
    const main = new S3BackupStore(client, 'eve-backup-db');
    const uploads = main.child('subidos');
    await main.save(meta('20261005-080000-auto-ab12'), Buffer.from('noche'));
    await uploads.save(meta('20261005-090000-subido-cd34'), Buffer.from('subido'));
    expect([...files.keys()].filter((k) => k.startsWith('subidos/'))).toEqual([
      'subidos/20261005-090000-subido-cd34/respaldo.gz',
      'subidos/20261005-090000-subido-cd34/datos.json',
    ]);
    expect((await main.list()).map((m) => m.id)).toEqual([
      '20261005-080000-auto-ab12',
    ]);
    expect((await uploads.list()).map((m) => m.id)).toEqual([
      '20261005-090000-subido-cd34',
    ]);
    const [up] = await uploads.list();
    expect((await uploads.read(up)).toString()).toBe('subido');
    await uploads.remove(up);
    expect(await uploads.list()).toEqual([]);
    expect(await main.list()).toHaveLength(1);
  });
});
