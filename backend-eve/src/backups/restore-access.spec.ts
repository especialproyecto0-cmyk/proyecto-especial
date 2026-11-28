import { describe, expect, it, vi } from 'vitest';
import { putBackAccessOfToday, saveAccessOfToday } from './restore-access.js';

// Por validar n.º 4 de la fase 4: al restaurar, lo de entrar se queda como está hoy. La prueba de verdad (contra
// Postgres) está en qa/escribe/e2e/79-respaldos-restaurar.spec.mjs; aquí, lo que se le pide a la base.
describe('Restaurar: lo de entrar de hoy', () => {
  const runner = () => {
    const sql: string[] = [];
    return {
      sql,
      qr: {
        query: vi.fn(
          async (q: string) => (sql.push(q.replace(/\s+/g, ' ')), []),
        ),
      },
    };
  };

  it('guarda, antes de vaciar, las contraseñas, suspensiones, plazos y dos pasos de hoy de cada campaña', async () => {
    const { sql, qr } = runner();
    await saveAccessOfToday(qr as never, [3, 8]);
    expect(
      sql
        .filter((q) => q.startsWith('CREATE TEMP TABLE'))
        .every((q) => q.includes('ON COMMIT DROP')),
    ).toBe(true);
    const saved = sql.filter((q) => q.startsWith('INSERT INTO restore_access'));
    expect(saved.map((q) => q.match(/FROM "(campaign_\d+)"/)?.[1])).toEqual([
      'campaign_3',
      'campaign_8',
    ]);
    for (const col of [
      '"passwordHash"',
      '"helperSecret"',
      '"sessionVersion"',
      '"suspendedAt"',
      '"accessUntil"',
    ])
      expect(saved[0]).toContain(col);
    expect(
      sql.filter((q) => q.startsWith('INSERT INTO restore_two_factor')),
    ).toHaveLength(2);
  });

  it('después de cargar: las de hoy con lo de hoy, las que hoy no están suspendidas (menos el Admin) y los dos pasos de hoy', async () => {
    const { sql, qr } = runner();
    await putBackAccessOfToday(qr as never, 3);
    const [today, gone, drop2fa, put2fa] = sql;
    expect(today).toContain(
      'UPDATE "campaign_3".users u SET "passwordHash" = k."passwordHash"',
    );
    expect(today).toContain('GREATEST(u."sessionVersion", k."sessionVersion")');
    expect(gone).toContain(
      `CASE WHEN u.role = 'admin' THEN u."suspendedAt" ELSE COALESCE(u."suspendedAt", now()) END`,
    );
    expect(gone).toContain('WHERE NOT EXISTS');
    expect(drop2fa).toContain('DELETE FROM "campaign_3".admin_two_factor');
    expect(put2fa).toContain('INSERT INTO "campaign_3".admin_two_factor');
  });

  it('un número de campaña raro no llega a la base', async () => {
    const { qr } = runner();
    await expect(putBackAccessOfToday(qr as never, 0)).rejects.toThrow(
      'Campaña inválida',
    );
  });
});
