import { describe, expect, it, vi } from 'vitest';
import {
  dropMovedPushSubscriptions,
  putBackAccessOfToday,
  saveAccessOfToday,
} from './restore-access.js';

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
      'role::text',
      '"personCedula"',
      '"helperOf"',
      '"transportPointId"',
      '"digitizerScope"',
    ])
      expect(saved[0]).toContain(col);
    expect(
      sql.filter((q) => q.startsWith('INSERT INTO restore_two_factor')),
    ).toHaveLength(2);
    // Hallazgo n.º 179: también qué celulares tienen hoy los avisos de cada campaña
    expect(
      sql.filter((q) => q.startsWith('INSERT INTO restore_push')),
    ).toHaveLength(2);
  });

  it('después de cargar: las de hoy con lo de hoy, las que hoy no están suspendidas y los dos pasos de hoy', async () => {
    const { sql, qr } = runner();
    await putBackAccessOfToday(qr as never, 3);
    const [otherPerson, today, gone, drop2fa, put2fa, push] = sql;
    expect(today).toContain(
      'UPDATE "campaign_3".users u SET "passwordHash" = k."passwordHash"',
    );
    expect(today).toContain('GREATEST(u."sessionVersion", k."sessionVersion")');
    // Hallazgo n.º 72: el rol y a quién maneja cada cuenta salen de hoy, no del archivo
    for (const col of [
      'role = k.role',
      '"helperOf" = k."helperOf"',
      '"transportPointId" = k."transportPointId"',
      '"digitizerScope" = k."digitizerScope"',
    ])
      expect(today).toContain(col);
    // Si en el archivo es de otra persona, vuelve suspendida (menos el Admin)
    expect(otherPerson).toContain(
      `k.role <> 'admin' AND k."personCedula" IS DISTINCT FROM u."personCedula"`,
    );
    // Una cuenta nueva del archivo vuelve suspendida; el Admin también, si la campaña tiene hoy otro Admin activo
    expect(gone).toContain('WHERE NOT EXISTS');
    expect(gone).toContain(
      `WHERE a.role = 'admin' AND a."suspendedAt" IS NULL`,
    );
    expect(drop2fa).toContain('DELETE FROM "campaign_3".admin_two_factor');
    expect(put2fa).toContain('INSERT INTO "campaign_3".admin_two_factor');
    // Hallazgo n.º 179: de los avisos al celular, solo los de los celulares que hoy los tienen en esta campaña
    expect(push).toContain('DELETE FROM "campaign_3".push_subscriptions p WHERE NOT EXISTS');
    expect(push).toContain('k.endpoint = p.endpoint');
  });

  it('una campaña eliminada que vuelve: sin los avisos de los celulares que hoy son de otra campaña', async () => {
    const { sql, qr } = runner();
    await dropMovedPushSubscriptions(qr as never, 3, [1, 3, 5]);
    expect(sql).toHaveLength(2);
    expect(sql[0]).toContain('DELETE FROM "campaign_3".push_subscriptions p WHERE EXISTS');
    expect(sql[0]).toContain('FROM "campaign_1".push_subscriptions o');
    expect(sql[1]).toContain('FROM "campaign_5".push_subscriptions o');
  });

  it('un número de campaña raro no llega a la base', async () => {
    const { qr } = runner();
    await expect(putBackAccessOfToday(qr as never, 0)).rejects.toThrow(
      'Campaña inválida',
    );
  });
});
