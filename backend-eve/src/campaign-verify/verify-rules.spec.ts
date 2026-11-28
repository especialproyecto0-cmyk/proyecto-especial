import { describe, expect, it } from 'vitest';
import {
  canAskReview,
  campaignReturnText,
  cleanCampaignReturn,
  cleanDecision,
  cleanVerifySettings,
  currentDestinationSql,
  effectiveStatusSql,
  fingerprintUpgradeSql,
  onlyVerified,
  PACKET_SIZE,
  packetsFor,
  personFingerprintSql,
  personFingerprintV1Sql,
  releasesAt,
  schemaOf,
  statusesSql,
  universeSql,
} from './verify-rules.js';

const source = {
  coordinators: [{ cedula: 'C1' }, { cedula: 'C2' }],
  leaders: [
    { cedula: 'L1', coordinatorCedula: 'C1' },
    { cedula: 'L2', coordinatorCedula: 'C1' },
    { cedula: 'L3', coordinatorCedula: 'C2' },
  ],
  affiliates: [
    { cedula: 'A1', leaderCedula: 'L1' },
    { cedula: 'A2', leaderCedula: 'L1' },
    { cedula: 'A3', leaderCedula: 'L2' },
    { cedula: 'A4', leaderCedula: 'L3' },
    // El líder también es su propio afiliado: una sola decisión por cédula
    { cedula: 'L1', leaderCedula: 'L1' },
  ],
};

describe('Integrar con la verificación: solo lo aprobado, de arriba hacia abajo', () => {
  it('entra lo aprobado cuyo líder y coordinador también están aprobados', () => {
    const approved = new Set(['C1', 'L1', 'A1', 'L2', 'A3']);
    const { source: only, waiting } = onlyVerified(source, approved);
    expect(only.coordinators.map((c) => c.cedula)).toEqual(['C1']);
    expect(only.leaders.map((l) => l.cedula)).toEqual(['L1', 'L2']);
    expect(only.affiliates.map((a) => a.cedula)).toEqual(['A1', 'A3', 'L1']);
    expect(waiting).toBe(0);
  });

  it('un afiliado aprobado espera si su líder no está aprobado; un líder, si su coordinador no', () => {
    const approved = new Set(['C1', 'A1', 'A2', 'L3', 'A4']);
    const { source: only, waiting } = onlyVerified(source, approved);
    expect(only.leaders).toEqual([]);
    expect(only.affiliates).toEqual([]);
    // A1 y A2 esperan a L1; L3 espera a C2 (y A4 a L3)
    expect(waiting).toBe(4);
  });

  it('sin nada aprobado no entra nada', () => {
    const { source: only } = onlyVerified(source, new Set());
    expect([...only.coordinators, ...only.leaders, ...only.affiliates]).toEqual([]);
  });
});

describe('Devolver a la campaña de origen para corregir', () => {
  it('escoge qué corregir, en orden, y la nota', () => {
    expect(cleanCampaignReturn({ fields: ['phone', 'cedula'], note: '  En el censo sale con otra  ' })).toEqual({
      fields: ['cedula', 'phone'],
      note: 'En el censo sale con otra',
    });
  });

  it('sin nada escogido, u «otro» sin decir qué, no se puede', () => {
    expect(cleanCampaignReturn({ fields: [] })).toEqual({ error: 'Escoge qué tiene que corregir' });
    expect(cleanCampaignReturn({ fields: ['inventado'] })).toEqual({ error: 'Escoge qué tiene que corregir' });
    expect(cleanCampaignReturn({ fields: ['other'] })).toEqual({ error: 'Escribe qué otro dato está mal' });
  });

  it('el texto para la campaña de origen', () => {
    expect(campaignReturnText('cedula,phone', 'Revisa la planilla.')).toBe('Revisa la cédula y el celular. Revisa la planilla.');
    expect(campaignReturnText('name')).toBe('Revisa el nombre (no corresponde a la cédula).');
    expect(campaignReturnText('phone,photo')).toBe('Revisa el celular y la foto.');
  });

  it('decidir usa las mismas reglas que lo de un coordinador', () => {
    expect(cleanDecision({ decision: 'ok' })).toEqual({ decision: 'ok', reason: null, note: null });
    expect(cleanDecision({ decision: 'rejected' })).toEqual({ error: 'Escoge el motivo' });
  });
});

describe('Las consultas de la campaña de origen', () => {
  it('el schema de la campaña, siempre un número', () => {
    expect(schemaOf(7)).toBe('"campaign_7"');
    expect(schemaOf(7.9)).toBe('"campaign_7"');
  });

  it('cada persona una vez, con su rol más alto; con los coordinadores de un verificador, solo lo suyo', () => {
    const all = universeSql('"campaign_3"');
    expect(all).toContain('DISTINCT ON (cedula)');
    expect(all).toContain('ORDER BY cedula, level');
    expect(all).not.toContain('ANY(');
    const mine = universeSql('"campaign_3"', '$1');
    expect(mine.match(/= ANY\(\$1\)/g)).toHaveLength(3);
  });

  it('si cambian sus datos después de decidir, vuelve a estar por verificar (la huella)', () => {
    const fp = personFingerprintSql('p');
    for (const col of ['firstName', 'lastName', 'phone', 'address', 'neighborhood']) expect(fp).toContain(`p."${col}"`);
    const status = effectiveStatusSql('v', 'p');
    expect(status).toContain("WHEN v.cedula IS NULL THEN 'pending'");
    expect(status).toContain('IS DISTINCT FROM');
    expect(statusesSql('"campaign_3"', '$1')).toContain('campaign_verify_records');
  });

  // Por validar n.º 6 y 7 de la fase 4
  it('la huella lleva todo lo que pasa al integrar: también nacimiento, sexo y la foto de registro', () => {
    const fp = personFingerprintSql('p');
    for (const col of ['birthDate', 'sex', 'photoPath']) expect(fp).toContain(`p."${col}"::text`);
    // La de antes, igual que siempre (para pasar lo ya decidido a la nueva)
    expect(personFingerprintV1Sql('p')).not.toContain('birthDate');
    const upgrade = fingerprintUpgradeSql('"campaign_3"');
    expect(upgrade).toContain('UPDATE "campaign_3".campaign_verify_records v SET fingerprint = ' + fp);
    expect(upgrade).toContain('v.fingerprint = ' + personFingerprintV1Sql('p'));
  });

  it('lo decidido para otra campaña destino no cuenta (vuelve a «por verificar»)', () => {
    const dest = currentDestinationSql('"campaign_3"')!;
    expect(dest).toContain('public.campaign_verify_setups vs WHERE vs."sourceId" = 3');
    expect(effectiveStatusSql('v', 'p', dest)).toContain(`v."destinationId" IS DISTINCT FROM ${dest} THEN 'pending'`);
    expect(statusesSql('"campaign_3"')).toContain(dest);
    expect(currentDestinationSql('otra cosa')).toBeUndefined();
    expect(effectiveStatusSql('v', 'p')).not.toContain('destinationId');
  });

  it('lo devuelto no mira la huella: sigue devuelto mientras la campaña de origen lo corrige', () => {
    expect(effectiveStatusSql('v', 'p')).toContain("v.status NOT IN ('pending', 'returned') AND v.fingerprint IS DISTINCT FROM");
  });
});

describe('En equipo: paquetes y cómo se reparte', () => {
  it('cuántos paquetes salen: cada grupo de PACKET_SIZE en PACKET_SIZE', () => {
    expect(PACKET_SIZE).toBe(200);
    expect(packetsFor([])).toBe(0);
    expect(packetsFor([1, 37, 200])).toBe(3);
    expect(packetsFor([201])).toBe(2);
    expect(packetsFor([450, 0, -3])).toBe(3);
  });

  it('un paquete quieto vuelve a la bolsa a los días escogidos', () => {
    const touched = new Date('2026-11-02T15:00:00Z');
    expect(releasesAt(touched, 2).toISOString()).toBe('2026-11-04T15:00:00.000Z');
  });

  it('cómo se reparte: «Solo» o «A mano», y los días de una lista', () => {
    expect(cleanVerifySettings({ mode: 'team' })).toEqual({ mode: 'team' });
    expect(cleanVerifySettings({ mode: 'manual', idleDays: '3' })).toEqual({ mode: 'manual', idleDays: 3 });
    expect(cleanVerifySettings({ mode: 'todos' })).toEqual({ error: 'Escoge cómo se reparte' });
    expect(cleanVerifySettings({ idleDays: 4 })).toEqual({ error: 'Escoge a los cuántos días vuelve a la bolsa' });
    expect(cleanVerifySettings({})).toEqual({ error: 'No hay nada que cambiar' });
  });

  it('mirar solo unas cédulas (una ficha, decidir varias) filtra cada rol por la cédula', () => {
    const sql = universeSql('"campaign_3"', undefined, '$1');
    expect(sql).toContain('c."personCedula" = ANY($1)');
    expect(sql).toContain('l."personCedula" = ANY($1)');
    expect(sql).toContain('a."personCedula" = ANY($1)');
    const both = universeSql('"campaign_3"', '$1', '$2');
    expect(both).toContain('l."coordinatorCedula" = ANY($1) AND l."personCedula" = ANY($2)');
    expect(statusesSql('"campaign_3"', undefined, '$1')).toContain('a."personCedula" = ANY($1)');
  });
});

describe('la foto en devolver y en «No entra»', () => {
  it('se puede devolver por la foto, sola o con otros datos', () => {
    expect(cleanCampaignReturn({ fields: ['photo'] })).toEqual({ fields: ['photo'], note: null });
    expect(cleanCampaignReturn({ fields: ['photo', 'cedula'] })).toEqual({ fields: ['cedula', 'photo'], note: null });
  });
  it('«La foto es falsa o repetida» es un motivo de «No entra» que se puede pedir revisar', () => {
    expect(cleanDecision({ decision: 'rejected', reason: 'fake_photo' })).toEqual({ decision: 'rejected', reason: 'fake_photo', note: null });
    expect(canAskReview('fake_photo')).toBe(true);
    expect(canAskReview('deceased')).toBe(false);
  });
});
