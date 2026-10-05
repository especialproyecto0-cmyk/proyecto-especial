import { describe, it, expect, vi, afterEach } from 'vitest';
import { CloudinaryBackupStore } from './backup-store.js';
import { BackupMeta } from './backup-format.js';

// Un Cloudinary de mentira, en memoria: lo justo de su SDK que usa el store.
function fakeCloudinary(
  opts: { pageSize?: number; failUploadOf?: string } = {},
) {
  const files = new Map<
    string,
    { data: Buffer; context?: Record<string, string> }
  >();
  const sdk = {
    uploader: {
      upload_stream: (
        o: { public_id: string; context?: Record<string, string> },
        cb: (err?: { message: string }) => void,
      ) => ({
        end: (data: Buffer) => {
          if (opts.failUploadOf && o.public_id.endsWith(opts.failUploadOf))
            return cb({ message: 'sin espacio' });
          files.set(o.public_id, {
            data: Buffer.from(data),
            context: o.context,
          });
          cb();
        },
      }),
    },
    api: {
      resources: async (o: { prefix: string; next_cursor?: string }) => {
        const all = [...files.entries()].filter(([id]) =>
          id.startsWith(o.prefix),
        );
        const size = opts.pageSize ?? 500;
        const start = Number(o.next_cursor ?? 0);
        const page = all.slice(start, start + size);
        return {
          resources: page.map(([public_id, f]) => ({
            public_id,
            bytes: f.data.length,
            ...(f.context ? { context: { custom: f.context } } : {}),
          })),
          ...(start + size < all.length
            ? { next_cursor: String(start + size) }
            : {}),
        };
      },
      delete_resources_by_prefix: async (prefix: string) => {
        for (const id of files.keys())
          if (id.startsWith(prefix)) files.delete(id);
        return {};
      },
    },
    utils: {
      private_download_url: (id: string) => `https://api.fake/download/${id}`,
    },
    url: (id: string) => `https://res.fake/${id}`,
  };
  return { sdk, files };
}

const meta = (id: string): BackupMeta => ({
  id,
  createdAt: '2026-10-05T08:00:00.000Z',
  kind: 'auto',
  reason: null,
  by: null,
  scope: 'all',
  campaigns: [{ id: 1, name: 'Principal', affiliates: 10 }],
  bytes: 0,
  parts: 1,
});

afterEach(() => vi.unstubAllGlobals());

describe('respaldos en Cloudinary', () => {
  it('un archivo de 20 MB va en 3 partes privadas y vuelve entero', async () => {
    const { sdk, files } = fakeCloudinary({ pageSize: 2 });
    const store = new CloudinaryBackupStore(sdk as never);
    const data = Buffer.alloc(20 * 1024 * 1024, 7);
    data[0] = 1;
    data[data.length - 1] = 9;
    const saved = await store.save(meta('20261005-080000-auto-ab12'), data);
    expect(saved.parts).toBe(3);
    expect(saved.bytes).toBe(data.length);
    expect([...files.keys()].sort()).toEqual([
      'eve-respaldos/20261005-080000-auto-ab12/parte-001',
      'eve-respaldos/20261005-080000-auto-ab12/parte-002',
      'eve-respaldos/20261005-080000-auto-ab12/parte-003',
    ]);
    // Solo la primera parte lleva los datos para la lista.
    expect(
      files.get('eve-respaldos/20261005-080000-auto-ab12/parte-001')!.context
        ?.eve,
    ).toContain('"parts":3');
    expect(
      files.get('eve-respaldos/20261005-080000-auto-ab12/parte-002')!.context,
    ).toBeUndefined();

    const listed = await store.list(); // con páginas de a 2: tiene que seguir el cursor
    expect(listed.map((m) => [m.id, m.parts])).toEqual([
      ['20261005-080000-auto-ab12', 3],
    ]);

    vi.stubGlobal('fetch', async (url: string) => {
      const id = url.replace('https://api.fake/download/', '');
      const f = files.get(id);
      return f
        ? new Response(new Uint8Array(f.data))
        : new Response('no', { status: 404 });
    });
    const back = await store.read(listed[0]);
    expect(back.equals(data)).toBe(true);

    await store.remove(listed[0]);
    expect(files.size).toBe(0);
  });

  it('si la descarga por la API falla, prueba con la URL firmada', async () => {
    const { sdk, files } = fakeCloudinary();
    const store = new CloudinaryBackupStore(sdk as never);
    await store.save(meta('20261005-080000-auto-ab12'), Buffer.from('hola'));
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      seen.push(url);
      if (url.startsWith('https://api.fake/'))
        return new Response('no', { status: 401 });
      return new Response(
        new Uint8Array(files.get(url.replace('https://res.fake/', ''))!.data),
      );
    });
    const [m] = await store.list();
    expect((await store.read(m)).toString()).toBe('hola');
    expect(seen).toHaveLength(2);
  });

  it('un respaldo a medio subir no queda (ni aparece en la lista)', async () => {
    const { sdk, files } = fakeCloudinary({ failUploadOf: 'parte-001' });
    const store = new CloudinaryBackupStore(sdk as never);
    await expect(
      store.save(
        meta('20261005-080000-auto-ab12'),
        Buffer.alloc(10 * 1024 * 1024),
      ),
    ).rejects.toThrow('sin espacio');
    expect(files.size).toBe(0);
    expect(await store.list()).toEqual([]);
  });

  it('si le falta una parte, no se ofrece', async () => {
    const { sdk, files } = fakeCloudinary();
    const store = new CloudinaryBackupStore(sdk as never);
    await store.save(
      meta('20261005-080000-auto-ab12'),
      Buffer.alloc(10 * 1024 * 1024),
    );
    files.delete('eve-respaldos/20261005-080000-auto-ab12/parte-002');
    expect(await store.list()).toEqual([]);
  });
});
