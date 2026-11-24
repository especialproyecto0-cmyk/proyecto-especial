import { beforeEach, describe, expect, it } from 'vitest';
import {
  claimPlatformUsername,
  guardCampaignUsernames,
  isUsernameTakenError,
  REGISTRY_SQL,
  resetUsernameRegistryForTests,
  USERNAME_TAKEN_CONSTRAINT,
} from './username-owners.js';

// Hallazgo n.º 8: el usuario es único de verdad entre campañas (lo cuida la base)
function fakeMain(answers: { conflicts?: number; triggers?: string[]; owner?: number } = {}) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const db = {
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes('count(*)::int AS n')) return [{ n: answers.conflicts ?? 0 }];
      if (sql.includes('pg_trigger')) return (answers.triggers ?? []).map((t) => ({ t }));
      if (sql.includes('AS c FROM public.username_owners')) return [{ c: answers.owner ?? 0 }];
      return [];
    },
  };
  return { calls, query: db.query, transaction: <T>(fn: (m: typeof db) => Promise<T>) => fn(db) };
}

beforeEach(() => resetUsernameRegistryForTests());

describe('Usuario único entre campañas', () => {
  it('la base aparta el usuario al guardar una cuenta y no deja guardar el de otra campaña', () => {
    expect(REGISTRY_SQL).toContain('username varchar PRIMARY KEY');
    expect(REGISTRY_SQL).toContain('ON CONFLICT (username) DO NOTHING');
    expect(REGISTRY_SQL).toContain(`ERRCODE = 'unique_violation', CONSTRAINT = '${USERNAME_TAKEN_CONSTRAINT}'`);
    // Cambiar el nombre u otra cosa de la cuenta sin tocar el usuario no vuelve a revisar nada
    expect(REGISTRY_SQL).toContain(`TG_OP = 'UPDATE' AND NEW.username IS NOT DISTINCT FROM OLD.username`);
  });

  it('al abrir una campaña: aparta sus usuarios (cuentas y eliminadas) y pone los triggers que faltan, con el candado', async () => {
    const main = fakeMain({ conflicts: 2, triggers: ['users'] });
    expect(await guardCampaignUsernames(main, 7, 'campaign_7')).toEqual({ conflicts: 2 });
    const sql = main.calls.map((c) => c.sql);
    expect(sql.filter((q) => q.includes('pg_advisory_xact_lock'))).toHaveLength(2); // la tabla una vez y la campaña
    const backfill = main.calls.find((c) => c.sql.startsWith('INSERT INTO public.username_owners'))!;
    expect(backfill.sql).toContain('"campaign_7"."users"');
    expect(backfill.sql).toContain('"campaign_7"."removed_users"');
    expect(backfill.params).toEqual([7]);
    const triggers = sql.filter((q) => q.startsWith('CREATE TRIGGER'));
    expect(triggers).toHaveLength(1); // users ya lo tenía
    expect(triggers[0]).toContain(`ON "campaign_7"."removed_users"`);
    expect(triggers[0]).toContain(`eve_claim_username('7')`);
  });

  it('la tabla y la función se arman una sola vez por servidor', async () => {
    const main = fakeMain();
    await guardCampaignUsernames(main, 1, 'campaign_1');
    await guardCampaignUsernames(main, 2, 'campaign_2');
    expect(main.calls.filter((c) => c.sql === REGISTRY_SQL)).toHaveLength(1);
  });

  it('el Super Admin aparta su usuario; si ya era de una campaña, lo dice', async () => {
    expect(await claimPlatformUsername(fakeMain({ owner: 0 }), 'jefe')).toBe(true);
    expect(await claimPlatformUsername(fakeMain({ owner: 3 }), 'jefe')).toBe(false);
  });

  it('reconoce el error de «ya es de otra campaña», también envuelto por TypeORM', () => {
    expect(isUsernameTakenError({ code: '23505', constraint: USERNAME_TAKEN_CONSTRAINT })).toBe(true);
    expect(isUsernameTakenError({ driverError: { code: '23505', constraint: USERNAME_TAKEN_CONSTRAINT } })).toBe(true);
    expect(isUsernameTakenError({ code: '23505', constraint: 'UQ_users_username' })).toBe(false);
    expect(isUsernameTakenError(null)).toBe(false);
  });
});
