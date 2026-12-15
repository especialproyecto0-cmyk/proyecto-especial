import { BadRequestException, Controller, INestApplication, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HEAVY_FILE, readSheet, UNREADABLE_FILE, workerEnv } from './spreadsheet-reader.js';
import { TOO_MANY_FIELDS_TEXT, tooBigText, UPLOAD_DIR, UPLOAD_MAX_MB, UploadFile } from './upload-file.js';

// Hallazgo n.º 19: los archivos que se suben van a un temporal en disco (no a la memoria del
// servidor), con tope de tamaño y aviso en español, y el temporal se borra siempre.

const seen: Array<{ path?: string; size?: number }> = [];

@Controller('prueba')
class UploadTestController {
  @Post('leer')
  @UseInterceptors(UploadFile('file', 1))
  async read(@UploadedFile() file: { path?: string; size?: number }) {
    seen.push({ path: file?.path, size: file?.size });
    const { rows } = await readSheet(file);
    return { rows, exists: !!file?.path && existsSync(file.path) };
  }

  @Post('falla')
  @UseInterceptors(UploadFile('file', 1))
  fail(@UploadedFile() file: { path?: string }) {
    seen.push({ path: file?.path });
    throw new BadRequestException('No sirve');
  }
}

let app: INestApplication;
let base = '';

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ controllers: [UploadTestController] }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.listen(0);
  base = await app.getUrl();
  base = base.replace('[::1]', '127.0.0.1');
});
afterAll(async () => {
  await app?.close();
});

function send(path: string, bytes: Buffer | string, name = 'lista.csv') {
  const form = new FormData();
  form.append('file', new Blob([bytes]), name);
  return fetch(`${base}${path}`, { method: 'POST', body: form });
}

// El temporal se borra justo después de responder
async function gone(path: string | undefined) {
  for (let i = 0; i < 50 && path && existsSync(path); i++) await new Promise((r) => setTimeout(r, 10));
  return !path || !existsSync(path);
}

describe('UploadFile: las cargas llegan a un temporal en disco, con tope', () => {
  it('el archivo queda en disco con otro nombre, se lee desde ahí y se borra al responder', async () => {
    const csv = 'CEDULA,NOMBRES\n123,ANA\n';
    const res = await send('/prueba/leer', csv, '../../cedulas.csv');
    expect(res.status).toBe(201);
    const body = (await res.json()) as { rows: unknown[]; exists: boolean };
    expect(body.rows).toEqual([{ CEDULA: 123, NOMBRES: 'ANA', __rowNum__: 1 }]);
    expect(body.exists).toBe(true);
    const { path, size } = seen.at(-1)!;
    // En la carpeta de las cargas y con un nombre al azar (nunca el que mandaron)
    expect(path?.startsWith(UPLOAD_DIR)).toBe(true);
    expect(path).toMatch(/[0-9a-f-]{36}\.carga$/);
    expect(size).toBe(Buffer.byteLength(csv));
    expect(await gone(path)).toBe(true);
  });

  it('si la ruta falla, el temporal también se borra', async () => {
    const res = await send('/prueba/falla', 'CEDULA\n1\n');
    expect(res.status).toBe(400);
    expect(await gone(seen.at(-1)!.path)).toBe(true);
  });

  it('más del tope: 413 con el aviso en español, y no queda nada en disco', async () => {
    const before = readdirSync(UPLOAD_DIR).length;
    const calls = seen.length;
    const res = await send('/prueba/leer', Buffer.alloc(2 * 1024 * 1024, 0x41));
    expect(res.status).toBe(413);
    expect(((await res.json()) as { message: string }).message).toBe(tooBigText(1));
    expect(seen.length).toBe(calls);
    expect(readdirSync(UPLOAD_DIR).length).toBe(before);
  });

  it('el aviso', () => {
    expect(UPLOAD_MAX_MB).toBe(500);
    expect(tooBigText(500)).toBe('El archivo pesa más de 500 MB. Pártelo en varios y súbelos por separado.');
  });
});

// Hallazgo n.º 107: los campos de texto que llegan con el archivo tienen tope (cuántos y de qué tamaño); sin él,
// cientos de campos de 1 MB se guardaban en la memoria del servidor de todas las campañas
describe('UploadFile: tope de campos de texto', () => {
  const withFields = (n: number, size = 10, file = true) => {
    const form = new FormData();
    for (let i = 0; i < n; i++) form.append(`campo${i}`, 'x'.repeat(size));
    if (file) form.append('file', new Blob(['CEDULA\n1\n']), 'lista.csv');
    return fetch(`${base}/prueba/leer`, { method: 'POST', body: form });
  };

  it('el archivo con los campos de siempre (hoja, ciudades y líder) entra como hoy', async () => {
    const form = new FormData();
    form.append('sheetName', 'Hoja1');
    form.append('cityChoices', JSON.stringify({ BARRANQUILLA: 'BARRANQUILLA' }));
    form.append('leaderCedula', '2001');
    form.append('file', new Blob(['CEDULA\n1\n']), 'lista.csv');
    expect((await fetch(`${base}/prueba/leer`, { method: 'POST', body: form })).status).toBe(201);
  });

  it('6 campos (sin archivo) o 200 de 64 KB: 400 en español y la ruta no se llama', async () => {
    const before = seen.length;
    for (const r of [await withFields(6, 10, false), await withFields(200, 64 * 1024)]) {
      expect(r.status).toBe(400);
      expect((await r.json()).message).toBe(TOO_MANY_FIELDS_TEXT);
    }
    expect(seen.length).toBe(before);
  });

  it('un campo de más de 1 MB: 400', async () => {
    const r = await withFields(1, 1024 * 1024 + 1);
    expect(r.status).toBe(400);
  });
});

describe('readSheet desde un archivo en disco', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eve-prueba-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('lee el archivo por partes, igual que un Buffer', async () => {
    const path = join(dir, 'a.carga');
    writeFileSync(path, 'CEDULA\n' + Array.from({ length: 20_000 }, (_, i) => String(i + 1)).join('\n') + '\n');
    const { rows } = await readSheet<{ CEDULA: number }>({ path });
    expect(rows).toHaveLength(20_000);
    expect(rows.at(-1)?.CEDULA).toBe(20_000);
  });

  it('una celda gigante o un archivo de más letras que el tope: «demasiado pesado», sin mandar filas', async () => {
    const giant = join(dir, 'celda.carga');
    writeFileSync(giant, 'CEDULA\n' + 'A'.repeat(200_000) + '\n');
    await expect(readSheet({ path: giant })).rejects.toThrow(HEAVY_FILE);
    await expect(readSheet<unknown[]>({ path: giant }, { header: 'array' })).rejects.toThrow(HEAVY_FILE);
    // Una fila larga pero normal (100 columnas de 50 letras) sí pasa
    const wide = join(dir, 'ancha.carga');
    const cols = Array.from({ length: 100 }, (_, i) => `C${i}`);
    writeFileSync(wide, cols.join(',') + '\n' + cols.map(() => 'x'.repeat(50)).join(',') + '\n');
    expect((await readSheet({ path: wide })).rows).toHaveLength(1);
  });

  it('vacío o que ya no existe: el mensaje de siempre', async () => {
    const empty = join(dir, 'vacio.carga');
    writeFileSync(empty, '');
    await expect(readSheet({ path: empty, size: 0 })).rejects.toThrow(UNREADABLE_FILE);
    await expect(readSheet({ path: join(dir, 'no-existe.carga') })).rejects.toThrow(UNREADABLE_FILE);
  });
});

describe('El proceso que lee los Excel no recibe las llaves del servidor', () => {
  it('solo PATH, la zona horaria, el idioma y NODE_ENV', () => {
    const env = workerEnv({
      PATH: '/usr/bin',
      TZ: 'America/Bogota',
      NODE_ENV: 'production',
      JWT_SECRET: 'x',
      DATABASE_URL: 'postgres://x',
      AWS_SECRET_ACCESS_KEY: 'x',
      SUPERADMIN_2FA_KEY: 'x',
      NODE_OPTIONS: '--require algo',
    });
    expect(env).toEqual({ PATH: '/usr/bin', TZ: 'America/Bogota', NODE_ENV: 'production', NODE_OPTIONS: '' });
  });
});
