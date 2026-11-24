import { describe, expect, it } from 'vitest';
import { highestUsedSql, keepCampaignNumbersAhead } from './campaign-numbers.js';

// Hallazgo n.º 3: el número de una campaña borrada no se vuelve a usar
function fakeDb(answers: { seq?: string | null; columns?: Array<{ t: string; c: string }>; n?: string | null; v?: number }) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  return {
    calls,
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes('pg_get_serial_sequence')) return [{ seq: answers.seq === undefined ? 'campaigns_id_seq' : answers.seq }];
      if (sql.includes('information_schema.columns')) return answers.columns ?? [];
      if (sql.includes('GREATEST((')) return [{ n: answers.n === undefined ? '7' : answers.n }];
      if (sql.includes('setval')) return [{ v: answers.v ?? 7 }];
      throw new Error(`consulta inesperada: ${sql}`);
    },
  };
}

describe('El número de una campaña no se repite', () => {
  it('mira las campañas, sus carpetas y cada columna de lo compartido que guarda un número de campaña', () => {
    const sql = highestUsedSql([
      { t: 'sensitive_log', c: 'campaignId' },
      { t: 'campaign_verify_setups', c: 'destinationId' },
    ]);
    expect(sql).toContain('max(id) FROM public.campaigns');
    expect(sql).toContain("nspname ~ '^campaign_[0-9]+$'");
    expect(sql).toContain('max("campaignId") FROM public."sensitive_log"');
    expect(sql).toContain('max("destinationId") FROM public."campaign_verify_setups"');
    expect(sql.startsWith('SELECT GREATEST(')).toBe(true);
  });

  it('el contador sube al mayor usado y nunca baja (setval con el mayor entre el usado y el de hoy)', async () => {
    const db = fakeDb({ columns: [{ t: 'login_sessions', c: 'campaignId' }], n: '9', v: 12 });
    expect(await keepCampaignNumbersAhead(db)).toBe(12);
    const columns = db.calls.find((c) => c.sql.includes('information_schema.columns'))!;
    expect(columns.params).toEqual([['campaignId', 'sourceId', 'destinationId']]);
    const setval = db.calls.find((c) => c.sql.includes('setval'))!;
    expect(setval.params).toEqual(['campaigns_id_seq', '9']);
    expect(setval.sql).toContain('GREATEST($2::bigint');
    expect(setval.sql).toContain('pg_sequences');
  });

  it('sin campañas ni rastro no toca el contador', async () => {
    const db = fakeDb({ n: null });
    expect(await keepCampaignNumbersAhead(db)).toBe(null);
    expect(db.calls.some((c) => c.sql.includes('setval'))).toBe(false);
  });

  it('una base sin contador de campañas: no hace nada', async () => {
    const db = fakeDb({ seq: null });
    expect(await keepCampaignNumbersAhead(db)).toBe(null);
    expect(db.calls).toHaveLength(1);
  });
});
