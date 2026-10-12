import { describe, it, expect, vi, beforeEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';

// Amazon de mentira: guarda en memoria lo que se le sube.
const fake = vi.hoisted(() => {
  const objects = new Map<string, { body: Buffer; at: Date }>();
  const gets = { count: 0 };
  const client = {
    async send(cmd: { constructor: { name: string }; input: { Bucket: string; Key: string; Body?: NodeJS.ReadableStream } }) {
      const { Bucket, Key } = cmd.input;
      const id = `${Bucket}/${Key}`;
      const missing = (name: string) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: 404 } });
      switch (cmd.constructor.name) {
        case 'PutObjectCommand': {
          const chunks: Buffer[] = [];
          for await (const c of cmd.input.Body as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
          objects.set(id, { body: Buffer.concat(chunks), at: new Date('2026-10-01T12:00:00Z') });
          return {};
        }
        case 'HeadObjectCommand': {
          const o = objects.get(id);
          if (!o) throw missing('NotFound');
          return { ContentLength: o.body.length, LastModified: o.at };
        }
        case 'GetObjectCommand': {
          gets.count++;
          const o = objects.get(id);
          if (!o) throw missing('NoSuchKey');
          return { Body: Readable.from([o.body]) };
        }
      }
      throw new Error('comando inesperado');
    },
  };
  return { objects, client, gets };
});

vi.mock('../storage/s3-settings.js', () => ({
  s3Settings: () => ({ region: 'us-east-2', imagesBucket: 'img', backupsBucket: 'respaldos', missing: [] }),
  createS3Client: () => fake.client,
}));

const { censusFileInfo, ensureCensusFile, saveCensusFile } = await import('./census-files.js');

describe('archivos del censo en Amazon', () => {
  let dir: string;
  beforeEach(() => {
    fake.objects.clear();
    fake.gets.count = 0;
    dir = mkdtempSync(join(tmpdir(), 'censo-'));
  });

  it('lo subido se guarda en Amazon (carpeta censo/ del bucket de respaldos)', async () => {
    const path = join(dir, 'divipol.dbf');
    writeFileSync(path, 'puestos');
    expect(await saveCensusFile(path)).toBe(true);
    expect(fake.objects.get('respaldos/censo/divipol.dbf')?.body.toString()).toBe('puestos');
  });

  it('si el despliegue borró el disco, el estado lo ve en Amazon y al usarlo se baja de nuevo', async () => {
    const path = join(dir, 'divipol.dbf');
    writeFileSync(path, 'puestos');
    await saveCensusFile(path);
    rmSync(path); // nuevo despliegue: disco vacío

    expect(await censusFileInfo(path)).toEqual({ exists: true, size: 7, updatedAt: new Date('2026-10-01T12:00:00Z') });
    expect(existsSync(path)).toBe(false); // ver el estado no lo baja

    expect(await ensureCensusFile(path)).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe('puestos');
    expect(existsSync(`${path}.descargando`)).toBe(false);
  });

  it('dos pedidos a la vez comparten una sola descarga', async () => {
    const path = join(dir, 'censo.dbf');
    writeFileSync(path, 'x'.repeat(1000));
    await saveCensusFile(path);
    rmSync(path);
    const [a, b] = await Promise.all([ensureCensusFile(path), ensureCensusFile(path)]);
    expect([a, b]).toEqual([true, true]);
    expect(fake.gets.count).toBe(1);
  });

  it('si no está en ningún lado, dice que no existe', async () => {
    const path = join(dir, 'censo.dbf');
    expect(await censusFileInfo(path)).toEqual({ exists: false });
    expect(await ensureCensusFile(path)).toBe(false);
  });

  it('con el archivo en disco no le pregunta a Amazon', async () => {
    const path = join(dir, 'divipol.dbf');
    writeFileSync(path, 'abc');
    expect(await ensureCensusFile(path)).toBe(true);
    expect(await censusFileInfo(path)).toMatchObject({ exists: true, size: 3 });
    expect(fake.gets.count).toBe(0);
  });
});
