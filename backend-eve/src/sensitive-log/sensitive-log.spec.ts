import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { lastValueFrom, of, throwError } from 'rxjs';
import { tenantStorage } from '../tenancy/tenant-context.js';
import {
  accessEntry,
  accountsEntry,
  cleanAlertFrom,
  cleanEntry,
  cut,
  cleanFilters,
  createdEntry,
  exportEntry,
  isBigDownload,
  namesText,
  reportName,
  settingsEntries,
} from './sensitive-rules.js';
import { deviceText, SensitiveLogService } from './sensitive-log.service.js';
import { SensitiveInterceptor } from './sensitive.decorator.js';
import * as SPECS from './sensitive-specs.js';
import { BackupBeforeInterceptor } from '../backups/backup-before.interceptor.js';

type Call = { sql: string; params: unknown[] };

function fakeService(answer: (sql: string, params: unknown[]) => unknown = () => []) {
  const calls: Call[] = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    return answer(sql, params);
  });
  const main = { query, transaction: async (fn: (m: { query: typeof query }) => unknown) => fn({ query }) };
  const tenancy = {
    currentCampaignId: () => tenantStorage.getStore()?.campaignId,
    findCampaign: (id: number) => (id === 7 ? { id: 7, name: 'Concejo Norte' } : undefined),
  };
  return { service: new SensitiveLogService(main as never, tenancy as never), calls };
}

const device = { device: 'computer' as const, os: 'Windows', browser: 'Chrome', app: false };
const inCampaign = <T>(fn: () => Promise<T>, user: Record<string, unknown> = { username: 'laura', role: 'supervisor', device }) =>
  tenantStorage.run({ campaignId: 7, dataSource: {} as never, user: user as never }, fn);

describe('Historial: las descargas desde la vista previa', () => {
  it('el informe, cuántas personas, si lleva celular o dirección, y nunca los datos', () => {
    const entry = exportEntry({
      fileName: 'General_de_Afiliados_2026-11-14.xlsx',
      format: 'excel',
      action: 'descargar',
      rows: 12430,
      columns: ['Nombre', 'Cédula', 'Celular', 'Dirección', 'Puesto'],
      screen: 'Informes',
    });
    if ('error' in entry) throw new Error(entry.error);
    expect(entry.title).toBe('Descargó «General de Afiliados» en Excel');
    expect(entry.people).toBe(12430);
    expect(entry).toMatchObject({ kind: 'descarga', hasPhone: true, hasAddress: true, hasPasswords: false });
    expect(entry.tags).toEqual(['12.430 personas', 'Con celular y dirección']);
    expect(entry.facts.map((f) => f.k)).toEqual(['Qué', 'Archivo', 'Cuántas personas', 'Columnas', 'Desde la pantalla']);
  });

  it('imprimir y compartir; sin nombres ni cédulas son filas; las claves se marcan', () => {
    const print = exportEntry({ fileName: 'resumen.pdf', format: 'pdf', action: 'imprimir', rows: 3, columns: ['Coordinador', 'Total'] });
    if ('error' in print) throw new Error(print.error);
    expect(print.title).toBe('Imprimió «Resumen» en PDF');
    expect(print.tags).toEqual(['3 filas', 'Sin celular ni dirección']);
    const share = exportEntry({ fileName: 'credenciales.pdf', format: 'pdf', action: 'compartir', rows: 25, columns: ['Nombre', 'Usuario', 'Clave'] });
    if ('error' in share) throw new Error(share.error);
    expect(share.title).toBe('Compartió «Credenciales» en PDF');
    expect(share.hasPasswords).toBe(true);
    expect(share.tags).toContain('Con claves');
  });

  it('lo que no sirve se rechaza', () => {
    expect(exportEntry({ fileName: 'x.xlsx', format: 'word', action: 'descargar' })).toEqual({ error: 'Falta decir si es Excel o PDF' });
    expect(exportEntry({ fileName: 'x.xlsx', format: 'excel', action: 'borrar' })).toEqual({ error: 'Falta decir qué se hizo con el archivo' });
    expect(exportEntry({ format: 'excel', action: 'descargar' })).toEqual({ error: 'Falta el nombre del archivo' });
  });

  it('el nombre del informe sale del archivo', () => {
    expect(reportName('Afiliados_por_puesto_2026-11-14.pdf')).toBe('Afiliados por puesto');
    expect(reportName('historial-2026-11-01-a-2026-11-14.xlsx')).toBe('Historial');
    expect(reportName('.xlsx')).toBe('un archivo');
    expect(reportName('afiliados-por-puesto.xlsx')).toBe('Afiliados por puesto');
  });

  it('una cédula o un celular que se cuele queda tapado', () => {
    const e = cleanEntry({ kind: 'borrado', title: 'Borró a 1045123456', facts: [['Celular', '3001234567']], fileName: 'lista_1045999888.xlsx' })!;
    expect(JSON.stringify(e)).not.toMatch(/\d{6,}/);
    expect(e.title).toBe('Borró a …');
  });
});

describe('Historial: el aviso de descargas grandes', () => {
  it('más de N personas, con celular o dirección; 0 no avisa', () => {
    const big = { kind: 'descarga', people: 1500, hasPhone: true, hasAddress: false };
    expect(isBigDownload(big, 1000)).toBe(true);
    expect(isBigDownload({ ...big, people: 1000 }, 1000)).toBe(false);
    expect(isBigDownload({ ...big, hasPhone: false }, 1000)).toBe(false);
    expect(isBigDownload(big, 0)).toBe(false);
    expect(isBigDownload({ ...big, kind: 'borrado' }, 1000)).toBe(false);
  });

  it('el número que pone el Admin', () => {
    expect(cleanAlertFrom(5000)).toBe(5000);
    expect(cleanAlertFrom('0')).toBe(0);
    expect(cleanAlertFrom(-1)).toHaveProperty('error');
    expect(cleanAlertFrom(1.5)).toHaveProperty('error');
  });
});

describe('Historial: cómo se dice', () => {
  it('los nombres', () => {
    expect(namesText(['Ana Torres'])).toBe('Ana Torres');
    expect(namesText(['Ana Torres', 'Luis Herrera'])).toBe('Ana Torres y Luis Herrera');
    expect(namesText(['Ana Torres', 'Luis Herrera'], 3)).toBe('Ana Torres, Luis Herrera y 1 más');
    expect(namesText([], 4)).toBe('4 personas');
  });

  it('cuentas: una con su nombre y rol, varias con cuántas', () => {
    const one = accountsEntry((w) => `Le cambió la clave a ${w}`, (n) => `Les cambió la clave a ${n} cuentas`, [{ name: 'Andrés Ruiz', role: 'coordinator' }], 1);
    expect(one?.title).toBe('Le cambió la clave a Andrés Ruiz (Coordinador)');
    const many = accountsEntry((w) => `x ${w}`, (n) => `Les cambió la clave a ${n} cuentas`, [{ name: 'A', role: null }, { name: 'B', role: null }], 5);
    expect(many?.title).toBe('Les cambió la clave a 5 cuentas');
    expect(many?.tags).toEqual(['A, B y 3 más']);
    expect(accountsEntry((w) => w, (n) => n, [], 0)).toBeNull();
  });

  it('cuentas nuevas: de un rol o de varios', () => {
    expect(createdEntry({ supervisor: 1 }, ['Laura Gómez'])?.title).toBe('Creó la cuenta de Laura Gómez (Supervisor)');
    expect(createdEntry({ leader: 25 }, ['A', 'B', 'C'])?.title).toBe('Creó 25 cuentas de líderes');
    expect(createdEntry({ leader: 20, coordinator: 5 }, [])?.title).toBe('Creó 25 cuentas: 20 líderes y 5 coordinadores');
    expect(createdEntry({ leader: 0 }, [])).toBeNull();
  });

  it('permisos de los coordinadores', () => {
    expect(accessEntry({ showLeaders: true }, 3, ['Ana Torres', 'Luis Herrera', 'Diana Mejía'], null)?.title).toBe('Le prendió «Mis Líderes» a 3 coordinadores');
    expect(accessEntry({ digitEnabled: false }, 1, ['Ana Torres'], null)?.title).toBe('Le apagó «Digitar» a Ana Torres');
    const plazo = accessEntry({ digitEnabled: true, digitUntil: new Date('2026-11-20T23:00:00-05:00') }, 1, ['Ana Torres'], null)!;
    expect(plazo.title).toBe('Cambió los permisos de Ana Torres');
    expect(plazo.facts).toContainEqual(['Plazo para digitar', 'Hasta el 20 nov 2026']);
    expect(accessEntry({ verifier: 'pedro' }, 1, ['Ana Torres'], 'Pedro Castro')?.title).toBe('Cambió quién verifica a Ana Torres');
  });

  it('Configuración: solo lo que cambió, con antes y ahora', () => {
    const out = settingsEntries(
      { leadersOnlyNameAndCedula: true, requireLocation: true, bigDownloadAlert: 5000 },
      { leadersOnlyNameAndCedula: false, requireLocation: true, bigDownloadAlert: 1000 },
      { leadersOnlyNameAndCedula: true, requireLocation: true, bigDownloadAlert: 5000 },
    );
    expect(out.map((e) => e.title)).toEqual(['Prendió «Los líderes solo ven nombre y cédula»', 'Cambió «Avisarme de descargas grandes»']);
    expect(out[1].facts).toContainEqual(['Antes', 'De más de 1.000 personas']);
    expect(out[1].facts).toContainEqual(['Ahora', 'De más de 5.000 personas']);
  });

  it('el equipo', () => {
    expect(deviceText({ device: 'computer', os: 'Windows', browser: 'Chrome' })).toBe('Computador con Windows · Chrome');
    expect(deviceText({ device: 'phone', os: 'iPhone', browser: 'Safari' })).toBe('iPhone · Safari');
    expect(deviceText({ device: null, os: null, browser: null })).toBe('');
  });

  it('los filtros', () => {
    expect(cleanFilters({ from: '2026-11-14', to: '2026-11-01', kind: 'borrado', before: '30', big: 'true' })).toMatchObject({
      from: '2026-11-01',
      to: '2026-11-14',
      kind: 'borrado',
      before: 30,
      big: true,
    });
    expect(cleanFilters({ kind: 'hackeo', from: 'ayer' })).toMatchObject({ kind: null, from: null });
  });
});

describe('Historial: lo que se guarda', () => {
  it('quién (con su nombre), su equipo y la campaña; nada de cédulas', async () => {
    const { service, calls } = fakeService((sql) => (sql.includes('FROM campaign_7.users') ? [{ name: 'LAURA GÓMEZ' }] : [{ id: '41' }]));
    const id = await inCampaign(() => service.record({ kind: 'descarga', title: 'Descargó «General» en Excel', people: 10, hasPhone: true }));
    expect(id).toBe(41);
    const insert = calls.find((c) => c.sql.includes('INSERT INTO public.sensitive_log'))!;
    expect(insert.params.slice(0, 11)).toEqual([7, 'Concejo Norte', 'descarga', 'Descargó «General» en Excel', 'laura', 'LAURA GÓMEZ', 'supervisor', false, 'computer', 'Windows', 'Chrome']);
  });

  it('el Super Admin dando soporte queda como él, marcado para que el Admin no lo vea', async () => {
    const { service, calls } = fakeService(() => [{ id: '1' }]);
    await inCampaign(() => service.record({ kind: 'borrado', title: 'Borrar TODO' }), { username: 'admin1', role: 'admin', impersonatedBy: 'superadmin' });
    const insert = calls.find((c) => c.sql.includes('INSERT INTO public.sensitive_log'))!;
    expect(insert.params.slice(4, 8)).toEqual(['superadmin', 'superadmin', 'superadmin', true]);
  });

  it('si la base falla, la acción sigue (no lanza)', async () => {
    const { service } = fakeService(() => {
      throw new Error('sin base');
    });
    await expect(inCampaign(() => service.record({ kind: 'config', title: 'Prendió algo' }))).resolves.toBeNull();
  });

  it('la misma descarga dos veces seguidas cuenta una', async () => {
    const { service, calls } = fakeService((sql) => (sql.includes('SELECT 1 FROM public.sensitive_log') ? [{ '?column?': 1 }] : [{ id: '2' }]));
    const entry = exportEntry({ fileName: 'a.xlsx', format: 'excel', action: 'descargar', rows: 1, columns: ['Nombre'] });
    if ('error' in entry) throw new Error(entry.error);
    expect(await inCampaign(() => service.recordExport(entry))).toBe(false);
    expect(calls.some((c) => c.sql.includes('INSERT INTO public.sensitive_log'))).toBe(false);
  });
});

describe('Historial: quién ve qué', () => {
  it('el Admin: solo su campaña y nada del Super Admin', async () => {
    const { service, calls } = fakeService(() => []);
    await service.page(cleanFilters({ kind: 'descarga', who: 'laura', from: '2026-11-01', to: '2026-11-14', q: '50%' }), { campaignId: 7 });
    const { sql, params } = calls[0];
    expect(sql).toContain('"campaignId" = $1');
    expect(sql).toContain('NOT "bySuperAdmin"');
    expect(sql).toContain("AT TIME ZONE 'America/Bogota'");
    expect(params).toContain('%50\\%%');
    expect(params[params.length - 1]).toBe(51);
  });

  it('el Super Admin: todas (o una), también lo suyo', async () => {
    const { service, calls } = fakeService(() => []);
    await service.page(cleanFilters({ campaignId: '7', big: '1' }), 'platform');
    expect(calls[0].sql).not.toContain('bySuperAdmin"\n');
    expect(calls[0].sql).not.toContain('NOT "bySuperAdmin"');
    expect(calls[0].sql).toContain('"campaignId" = $1');
    expect(calls[0].sql).toContain('people > $2');
  });

  it('el aviso: de otras personas, sin el Super Admin, desde lo último que vio', async () => {
    const { service, calls } = fakeService((sql) => (sql.includes('system_settings') ? [{ n: 1000 }] : []));
    await service.alerts(7, 'admin1');
    const q = calls.find((c) => c.sql.includes('FROM public.sensitive_log l'))!;
    expect(q.sql).toContain('NOT l."bySuperAdmin"');
    expect(q.sql).toContain('IS DISTINCT FROM $2');
    expect(q.sql).toContain('sensitive_alert_seen');
    expect(q.params).toEqual([7, 'admin1', 1000]);
  });

  it('con el aviso apagado (0) no se consulta nada', async () => {
    const { service, calls } = fakeService((sql) => (sql.includes('system_settings') ? [{ n: 0 }] : []));
    expect(await service.alerts(7, 'admin1')).toEqual({ from: 0, alerts: [], more: 0 });
    expect(calls.some((c) => c.sql.includes('FROM public.sensitive_log'))).toBe(false);
  });
});

describe('Historial: cuánto se guarda', () => {
  it('al borrar la campaña: un año más', async () => {
    const { service, calls } = fakeService(() => []);
    await service.campaignDeleted(7);
    expect(calls[0].sql).toContain('"purgeAfter" = now() + ($2::int * interval \'1 day\')');
    expect(calls[0].params).toEqual([7, 365]);
  });

  it('cada hora se borra lo vencido, por partes y con candado', async () => {
    let round = 0;
    const { service, calls } = fakeService((sql) => {
      if (sql.includes('pg_try_advisory_xact_lock')) return [{ ok: true }];
      round++;
      return round === 1 ? Array.from({ length: 5000 }, (_, i) => ({ id: i })) : [{ id: 1 }];
    });
    expect(await service.purge()).toBe(5001);
    expect(calls.filter((c) => c.sql.includes('DELETE FROM public.sensitive_log'))).toHaveLength(2);
  });
});

describe('Historial: la marca en las rutas', () => {
  const setup = (spec: unknown, req: Record<string, unknown>, answer: (sql: string) => unknown = () => [{ id: '9' }]) => {
    const { service, calls } = fakeService(answer);
    const reflector = { get: () => spec };
    const tenancy = { currentCampaignId: () => 7 };
    const interceptor = new SensitiveInterceptor(reflector as never, service, tenancy as never);
    const context = { getHandler: () => null, switchToHttp: () => ({ getRequest: () => req }) };
    return { interceptor, context, calls };
  };

  it('cuando la ruta termina bien, queda con lo que respondió', async () => {
    const req = { body: { cedulas: ['111111', '222222'] }, user: { username: 'admin1', role: 'admin' } };
    const { interceptor, context, calls } = setup(SPECS.SUSPEND, req, (sql) =>
      sql.includes('FROM campaign_7.persons p LEFT JOIN')
        ? [
            { name: 'ANA TORRES', role: 'coordinator' },
            { name: 'LUIS HERRERA', role: 'leader' },
          ]
        : [{ id: '9' }],
    );
    const res = await inCampaign(() => lastValueFrom(interceptor.intercept(context as never, { handle: () => of({ changed: 2 }) })), req.user);
    expect(res).toEqual({ changed: 2 });
    const insert = calls.find((c) => c.sql.includes('INSERT INTO public.sensitive_log'))!;
    expect(insert.params[3]).toBe('Suspendió 2 cuentas');
    expect(JSON.stringify(insert.params)).not.toContain('111111');
  });

  it('lo que la pantalla manda de a partes queda con su parte (punto 58)', async () => {
    const req = { body: { role: 'supervisor', people: [{ firstName: 'LAURA', lastName: 'GÓMEZ' }], part: { n: 3, of: 30 } }, user: { username: 'admin1', role: 'admin' } };
    const { interceptor, context, calls } = setup(SPECS.BULK_STAFF, req);
    await inCampaign(() => lastValueFrom(interceptor.intercept(context as never, { handle: () => of([{ success: true }, { success: true }]) })), req.user);
    const insert = calls.find((c) => c.sql.includes('INSERT INTO public.sensitive_log'))!;
    expect(insert.params[3]).toBe('Creó 2 cuentas de supervisores · parte 3 de 30');
    expect(SPECS.partOf({ n: 2, of: 1 })).toBeNull();
    expect(SPECS.partOf({ n: '1', of: '4' })).toEqual({ n: 1, of: 4 });
    expect(SPECS.partOf('x')).toBeNull();
  });

  it('si la ruta falla, no queda nada', async () => {
    const req = { body: {}, user: { username: 'admin1', role: 'admin' } };
    const { interceptor, context, calls } = setup(SPECS.SETTINGS, req);
    await expect(inCampaign(() => lastValueFrom(interceptor.intercept(context as never, { handle: () => throwError(() => new Error('no')) })))).rejects.toThrow('no');
    expect(calls.some((c) => c.sql.includes('INSERT INTO public.sensitive_log'))).toBe(false);
  });

  it('si anotar falla, la ruta responde igual', async () => {
    const req = { body: { firstName: 'Laura', lastName: 'Gómez' }, user: { username: 'admin1', role: 'admin' } };
    const { interceptor, context } = setup(SPECS.staffCreated('supervisor'), req, () => {
      throw new Error('sin base');
    });
    await expect(inCampaign(() => lastValueFrom(interceptor.intercept(context as never, { handle: () => of({ ok: 1 }) })))).resolves.toEqual({ ok: 1 });
  });

  it('los borrados grandes también quedan, desde el respaldo de antes', async () => {
    const recordDeletion = vi.fn(async () => undefined);
    const sensitive = { recordDeletion: vi.fn(async () => undefined) };
    const reflector = { get: () => 'Borrar TODO' };
    const tenancy = { currentCampaignId: () => 7, currentSecurityCode: () => 'c' };
    const interceptor = new BackupBeforeInterceptor(reflector as never, { beforeAction: async () => undefined } as never, tenancy as never, { recordDeletion } as never, sensitive as never);
    const req = { body: { specialCode: 'c' }, user: { username: 'ana', role: 'admin' } };
    const context = { getHandler: () => null, switchToHttp: () => ({ getRequest: () => req }) };
    await lastValueFrom(interceptor.intercept(context as never, { handle: () => of({ deleted: { affiliates: 3 } }) }));
    expect(sensitive.recordDeletion).toHaveBeenCalledWith(7, 'Borrar TODO', { deleted: { affiliates: 3 } }, req);
  });

  it('las rutas delicadas tienen su marca', () => {
    const src = join(import.meta.dirname, '..');
    const read = (f: string) => readFileSync(join(src, f), 'utf8');
    const marked = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.controller.ts'))
      .flatMap((f) => [...read(f).matchAll(/@Sensitive\(([^)]+\)?)\)/g)].map((m) => m[1]));
    for (const spec of [
      'SUSPEND',
      'RESET_ONE',
      'BULK_RESET',
      'COORDINATOR_ACCESS',
      'SETTINGS',
      'MOVE_ASSIGNMENTS',
      'DELETE_AFFILIATE',
      'DELETE_LEADER',
      'DELETE_COORDINATOR',
      'ADMIN_PHONE_CHANGED',
      'ADMIN_NEW_CODES',
    ])
      expect(marked, spec).toContain(spec);
    expect(marked.length).toBeGreaterThanOrEqual(29);
  });
});

// Hallazgo n.º 108: medio emoji en un texto del Historial (jsonb) hacía que la fila no se guardara
describe('Historial: nunca medio emoji', () => {
  const loneHalves = (text: string) => /\\ud[89ab][0-9a-f]{2}|\\udc[0-9a-f]{2}|\\ud[cdef][0-9a-f]{2}/i.test(JSON.stringify(text));
  it('el recorte no parte un emoji, y un pedazo suelto se cambia por «�»', () => {
    const cutName = cut('A'.repeat(399) + '\u{1F600} (líder)', 400);
    expect(cutName).toBe('A'.repeat(399));
    expect(loneHalves(cutName)).toBe(false);
    expect(cut('x\uD83Dy', 10)).toBe('x\uFFFDy');
    expect(cut('ok \u{1F600}', 10)).toBe('ok \u{1F600}');
  });

  it('un traspaso a un líder con ese nombre se guarda bien formado', () => {
    const entry = cleanEntry({ kind: 'traspaso', title: 'Pasó afiliados', facts: [{ k: 'A', v: 'A'.repeat(399) + '\u{1F600} (líder)' }] });
    expect(entry).not.toBeNull();
    expect(loneHalves(JSON.stringify(entry))).toBe(false);
  });
});

// Hallazgo n.º 109: la suma de personas iba en int; con lo que reporta la vista previa se desbordaba y el Historial
// del Admin y el del Super Admin no abrían
describe('Historial: el resumen no se desborda', () => {
  it('la suma va en bigint y vuelve como número', async () => {
    const { service, calls } = fakeService(() => [{ kind: 'descarga', n: 22, contact: 0, people: '2200000000', campaigns: 1, big: 0, bigCampaigns: 0 }]);
    const out = await service.summary({ campaignId: 7 });
    expect(calls[0].sql).toContain('sum(people), 0)::bigint');
    expect(out.descarga.people).toBe(2_200_000_000);
  });
});

// Hallazgo n.º 114: salían los 5 avisos más nuevos y «Entendido» daba por vistos los viejos que no salieron
describe('Historial: el aviso de descargas grandes muestra primero los más viejos sin ver', () => {
  it('los 5 más viejos, de nuevo a viejo para mostrarlos, y cuántos más quedan', async () => {
    const row = (id: number) => ({ id, kind: 'descarga', people: 5000, hasPhone: true, hasAddress: false, at: new Date(), title: 'Descargó', tags: [], facts: [] });
    const { service, calls } = fakeService((sql) =>
      sql.includes('system_settings') ? [{ n: 1000 }] : sql.includes('count(*)') ? [{ n: 8 }] : [1, 2, 3, 4, 5].map(row),
    );
    const out = await service.alerts(7, 'admin1');
    const list = calls.find((c) => c.sql.includes('ORDER BY l.id'))!;
    expect(list.sql).toContain('ORDER BY l.id ASC LIMIT 5');
    expect(calls.some((c) => c.sql.includes('count(*)::int AS n FROM public.sensitive_log l'))).toBe(true);
    expect(out.alerts.map((a) => a.id)).toEqual([5, 4, 3, 2, 1]);
    expect(out.more).toBe(3);
  });
});

// Hallazgo n.º 115: los avisos de descarga no tenían tope y una cuenta llenaba el Historial; su Excel se armaba entero
// en la memoria y frenaba el servidor de todas las campañas
describe('Historial: tope de avisos de descarga y Excel por partes', () => {
  it('31 avisos de una cuenta en un minuto: se anotan 30 y una fila que dice que se frenó; otra cuenta sigue', async () => {
    const { service, calls } = fakeService(() => []);
    const inserts = () => calls.filter((c) => c.sql.includes('INSERT INTO public.sensitive_log')).length;
    for (let i = 0; i < 31; i++)
      await inCampaign(() => service.recordExport({ kind: 'descarga', title: `Descarga ${i}`, fileName: `a${i}.xlsx` }));
    expect(inserts()).toBe(31);
    expect(calls.some((c) => JSON.stringify(c.params).includes('se dejaron de anotar por un minuto'))).toBe(true);
    // Lo siguiente de esa cuenta ya no se anota en ese minuto; lo de otra cuenta, sí
    await inCampaign(() => service.recordExport({ kind: 'descarga', title: 'Otra más', fileName: 'b.xlsx' }));
    expect(inserts()).toBe(31);
    await inCampaign(() => service.recordExport({ kind: 'descarga', title: 'De otra cuenta', fileName: 'c.xlsx' }), { username: 'pedro', role: 'leader', device });
    expect(inserts()).toBe(32);
  });

  it('el Excel del Historial se arma de a partes (no entero en la memoria)', async () => {
    const { service, calls } = fakeService(() => []);
    const sheet = service.excelSheet(cleanFilters({}), { campaignId: 7 });
    expect(sheet.columns.map((c) => c.title)).toContain('Detalle');
    const parts: unknown[] = [];
    for await (const part of sheet.rows as AsyncIterable<unknown[]>) parts.push(part);
    expect(parts).toEqual([[]]);
    expect(calls[0].sql).toContain('LIMIT $');
    expect(service.excelName(cleanFilters({ from: '2026-12-01', to: '2026-12-15' }))).toBe('historial-2026-12-01-a-2026-12-15.xlsx');
  });
});
