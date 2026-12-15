import { afterEach, describe, expect, it, vi } from 'vitest';
import { Not, type DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { ensurePlatformAdmin } from './tenancy.bootstrap.js';

// Hallazgo n.º 73: si se cambiaba en Railway el usuario del Super Admin (por ejemplo, después de una filtración), el
// de antes seguía con su clave, sus dos pasos y sus sesiones, y podía seguir entrando como Super Admin.
describe('el Super Admin al arrancar', () => {
  const saved = {
    username: process.env.SUPERADMIN_USERNAME,
    password: process.env.SUPERADMIN_PASSWORD,
  };
  afterEach(() => {
    process.env.SUPERADMIN_USERNAME = saved.username;
    process.env.SUPERADMIN_PASSWORD = saved.password;
    if (saved.username === undefined) delete process.env.SUPERADMIN_USERNAME;
    if (saved.password === undefined) delete process.env.SUPERADMIN_PASSWORD;
  });

  function db(existing: object | null, removed: number) {
    const repo = {
      findOneBy: vi.fn().mockResolvedValue(existing),
      create: vi.fn((row: object) => row),
      save: vi.fn(async (row: object) => row),
      delete: vi.fn().mockResolvedValue({ affected: removed, raw: [] }),
    };
    const query = vi.fn(async (sql: string) =>
      /SELECT "campaignId"/.test(sql) ? [{ c: 0 }] : [],
    );
    const main = {
      getRepository: () => repo,
      query,
      transaction: async (work: (m: unknown) => unknown) => work({ query }),
    };
    return { repo, main: main as unknown as DataSource };
  }

  it('el usuario de antes deja de existir: solo queda el de SUPERADMIN_USERNAME', async () => {
    process.env.SUPERADMIN_USERNAME = ' nuevo.super ';
    process.env.SUPERADMIN_PASSWORD = 'clave-de-prueba';
    const { repo, main } = db(null, 1);
    await ensurePlatformAdmin(main);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'nuevo.super' }),
    );
    expect(repo.delete).toHaveBeenCalledWith({ username: Not('nuevo.super') });
  });

  it('con el mismo usuario de siempre no quita a nadie más que a los viejos', async () => {
    process.env.SUPERADMIN_USERNAME = 'super';
    process.env.SUPERADMIN_PASSWORD = 'clave-de-prueba';
    const passwordHash = await bcrypt.hash('clave-de-prueba', 4);
    const { repo, main } = db({ id: 1, username: 'super', passwordHash }, 0);
    await ensurePlatformAdmin(main);
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.delete).toHaveBeenCalledWith({ username: Not('super') });
  });

  it('sin la variable no toca nada (no deja la plataforma sin Super Admin)', async () => {
    delete process.env.SUPERADMIN_USERNAME;
    const { repo, main } = db(null, 0);
    await ensurePlatformAdmin(main);
    expect(repo.delete).not.toHaveBeenCalled();
  });
});
