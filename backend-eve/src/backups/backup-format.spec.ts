import { describe, it, expect } from 'vitest';
import { gzipSync } from 'node:zlib';
import {
  BackupHeader,
  BackupMeta,
  backupsToPrune,
  backupExpiry,
  controlLine,
  inspectBackup,
  newBackupId,
  BACKUP_ID_PATTERN,
  backupFileName,
  backupIdTime,
  backupScopeSlug,
  isUploadedBackupId,
  nightlyDue,
  orderByDependencies,
  photosGoneWith,
  rowPieces,
} from './backup-format.js';

const header = (over: Partial<BackupHeader> = {}): BackupHeader => ({
  format: 'eve-respaldo',
  version: 1,
  id: '20261005-080000-auto-ab12',
  createdAt: '2026-10-05T08:00:00.000Z',
  kind: 'auto',
  reason: null,
  by: null,
  scope: 'all',
  campaigns: [
    {
      id: 1,
      name: 'Principal',
      type: 'concejal',
      active: true,
      securityCode: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      counts: { coordinators: 1, leaders: 1, affiliates: 2, users: 1 },
    },
  ],
  ...over,
});

function file(lines: string[]): Buffer {
  return gzipSync(Buffer.from(lines.join('')));
}

const validLines = () => [
  controlLine({ header: header() }),
  controlLine({
    table: {
      section: 'global',
      name: 'voting_places',
      columns: ['key'],
      rows: 1,
    },
  }),
  '{"key":"P1"}\n',
  controlLine({
    table: {
      section: 1,
      name: 'persons',
      columns: ['cedula', 'firstName'],
      rows: 2,
    },
  }),
  '{"cedula":"1","firstName":"ANA"}\n',
  '{"cedula":"2","firstName":"LUIS"}\n',
  controlLine({ end: { tables: 2, rows: 3 } }),
];

describe('archivo de respaldo', () => {
  it('un archivo entero se lee con sus tablas y filas', async () => {
    const s = await inspectBackup(file(validLines()));
    expect(s.header.campaigns[0].name).toBe('Principal');
    expect(s.tables.map((t) => [t.section, t.name, t.rows])).toEqual([
      ['global', 'voting_places', 1],
      [1, 'persons', 2],
    ]);
    expect(s.rows).toBe(3);
  });

  it('una fila con una columna llamada "table" no se confunde con una línea de control', async () => {
    const lines = validLines();
    lines[4] = '{"cedula":"1","table":{"x":1}}\n';
    expect((await inspectBackup(file(lines))).rows).toBe(3);
  });

  it('rechaza un archivo cortado, con filas de menos, o que no es de EVE', async () => {
    await expect(
      inspectBackup(file(validLines().slice(0, -1))),
    ).rejects.toThrow(/incompleto/);
    const missing = validLines();
    missing.splice(5, 1);
    await expect(inspectBackup(file(missing))).rejects.toThrow(
      /le faltan filas/,
    );
    await expect(inspectBackup(Buffer.from('hola'))).rejects.toThrow(
      /no es un respaldo/,
    );
    await expect(inspectBackup(file(['{"a":1}\n']))).rejects.toThrow(
      /no es un respaldo/,
    );
    const truncated = file(validLines());
    await expect(
      inspectBackup(truncated.subarray(0, truncated.length - 10)),
    ).rejects.toThrow();
  });

  // Por validar n.º 5 de la fase 4: un archivo alterado con un número de campaña raro
  it('rechaza un número de campaña que no es válido (0, negativo, enorme, con decimales o repetido)', async () => {
    const campaign = header().campaigns[0];
    for (const campaigns of [
      [{ ...campaign, id: 0 }],
      [{ ...campaign, id: -3 }],
      [{ ...campaign, id: 2147483000 }],
      [{ ...campaign, id: 1.5 }],
      [{ ...campaign, id: '1' as unknown as number }],
      [campaign, campaign],
    ]) {
      const lines = validLines();
      lines[0] = controlLine({ header: header({ campaigns }) });
      await expect(inspectBackup(file(lines)), JSON.stringify(campaigns.map((c) => c.id))).rejects.toThrow(/número de campaña/);
    }
  });

  it('rechaza una tabla de una campaña que no está en el respaldo, y un tipo de campaña que no existe', async () => {
    const lines = validLines();
    lines[3] = controlLine({ table: { section: 7, name: 'persons', columns: ['cedula', 'firstName'], rows: 2 } });
    await expect(inspectBackup(file(lines))).rejects.toThrow(/número de campaña/);
    const typed = validLines();
    typed[0] = controlLine({ header: header({ campaigns: [{ ...header().campaigns[0], type: 'superadmin' }] }) });
    await expect(inspectBackup(file(typed))).rejects.toThrow(/tipo que no existe/);
    // El de siempre, sí
    await expect(inspectBackup(file(validLines()))).resolves.toBeTruthy();
  });

  it('rechaza un respaldo de una versión más nueva de EVE', async () => {
    const lines = validLines();
    lines[0] = controlLine({ header: header({ version: 99 }) });
    await expect(inspectBackup(file(lines))).rejects.toThrow(
      /versión más nueva/,
    );
  });

  it('el nombre dice cuándo (hora de Colombia), de qué tipo y de qué campaña es', () => {
    const at = new Date('2026-10-05T02:03:09Z'); // 4 oct, 9:03 p. m. en Colombia
    const id = newBackupId('before', backupScopeSlug(['Campaña Principal']), at);
    expect(id).toMatch(/^2026-10-04_21-03-09_antes-de-cambio_campana-principal_[0-9a-f]{4}$/);
    expect(BACKUP_ID_PATTERN.test(id)).toBe(true);
    expect(backupIdTime(id)).toBe(at.getTime());
    expect(backupFileName(id, at.toISOString())).toBe(`EVE_${id}.gz`);
    expect(newBackupId('auto', backupScopeSlug('all'), at)).toMatch(/^2026-10-04_21-03-09_automatico_todas_[0-9a-f]{4}$/);
    expect(newBackupId('manual', backupScopeSlug(['A', 'B']), at)).toContain('_manual_2-campanas_');
  });

  it('los nombres de antes (hora UTC) siguen sirviendo', () => {
    const old = '20261005-080309-before-5aae';
    expect(BACKUP_ID_PATTERN.test(old)).toBe(true);
    expect(backupIdTime(old)).toBe(Date.parse('2026-10-05T08:03:09Z'));
    expect(backupFileName(old, '2026-10-05T08:03:09Z')).toBe('respaldo-eve-2026-10-05-0303.gz');
    expect(isUploadedBackupId('20261005-080309-subido-5aae')).toBe(true);
    expect(isUploadedBackupId(old)).toBe(false);
  });

  it('subido se reconoce por el tipo, aunque la campaña se llame "subido"', () => {
    const at = new Date('2026-10-05T08:03:09Z');
    expect(isUploadedBackupId(newBackupId('subido', 'todas', at))).toBe(true);
    expect(isUploadedBackupId(newBackupId('manual', 'subido', at))).toBe(false);
  });

  it('no acepta nombres raros (ni rutas)', () => {
    for (const bad of ['../../etc/passwd', '2026-10-05_08-03-09_manual_../x_5aae', '2026-10-05_08-03-09_borrado_todas_5aae', ''])
      expect(BACKUP_ID_PATTERN.test(bad)).toBe(false);
  });
});

describe('orden de las tablas', () => {
  it('primero de las que dependen las demás', () => {
    const order = orderByDependencies(
      ['affiliates', 'coordinators', 'groups', 'leaders', 'persons', 'users'],
      [
        { table: 'affiliates', on: 'leaders' },
        { table: 'affiliates', on: 'persons' },
        { table: 'leaders', on: 'coordinators' },
        { table: 'coordinators', on: 'groups' },
        { table: 'coordinators', on: 'persons' },
        { table: 'users', on: 'persons' },
      ],
    );
    const pos = (t: string) => order.indexOf(t);
    expect(order).toHaveLength(6);
    expect(pos('persons')).toBeLessThan(pos('coordinators'));
    expect(pos('groups')).toBeLessThan(pos('coordinators'));
    expect(pos('coordinators')).toBeLessThan(pos('leaders'));
    expect(pos('leaders')).toBeLessThan(pos('affiliates'));
    expect(pos('persons')).toBeLessThan(pos('users'));
  });

  it('un ciclo no lo deja colgado', () => {
    expect(
      orderByDependencies(
        ['a', 'b'],
        [
          { table: 'a', on: 'b' },
          { table: 'b', on: 'a' },
        ],
      ).sort(),
    ).toEqual(['a', 'b']);
  });
});

const meta = (
  id: string,
  kind: BackupMeta['kind'],
  createdAt: string,
): BackupMeta => ({
  id,
  createdAt,
  kind,
  reason: null,
  by: null,
  scope: 'all',
  campaigns: [],
  bytes: 1,
  parts: 1,
});

describe('cuáles respaldos se borran', () => {
  const now = new Date('2026-10-31T12:00:00Z');

  it('de los automáticos quedan los últimos 14', () => {
    const autos = Array.from({ length: 20 }, (_, i) =>
      meta(
        `a${i}`,
        'auto',
        new Date(Date.UTC(2026, 9, 1 + i, 8)).toISOString(),
      ),
    );
    const pruned = backupsToPrune(autos, now).map((b) => b.id);
    expect(pruned).toEqual(['a5', 'a4', 'a3', 'a2', 'a1', 'a0']);
  });

  it('el último automático con datos no se borra aunque después vengan 14 vacíos', () => {
    const good = {
      ...meta('bueno', 'auto', '2026-10-01T08:00:00Z'),
      campaigns: [{ id: 1, name: 'P', affiliates: 500 }],
    };
    const empty = Array.from({ length: 15 }, (_, i) => ({
      ...meta(
        `vacio${i}`,
        'auto',
        new Date(Date.UTC(2026, 9, 2 + i, 8)).toISOString(),
      ),
      campaigns: [{ id: 1, name: 'P', affiliates: 0 }],
    }));
    const pruned = backupsToPrune([good, ...empty], now).map((b) => b.id);
    expect(pruned).toEqual(['vacio0']);
  });

  it('los manuales y los de "antes de…" duran 30 días', () => {
    const list = [
      meta('viejo', 'before', '2026-09-20T12:00:00Z'),
      meta('nuevo', 'before', '2026-10-20T12:00:00Z'),
      meta('manual', 'manual', '2026-10-02T12:00:00Z'),
    ];
    expect(backupsToPrune(list, now).map((b) => b.id)).toEqual(['viejo']);
  });

  it('con más de 60, se van los más viejos, menos el de una campaña eliminada', () => {
    const many = Array.from({ length: 61 }, (_, i) =>
      meta(
        `b${i}`,
        'before',
        new Date(Date.UTC(2026, 9, 30, 0, 61 - i)).toISOString(),
      ),
    );
    many[60] = { ...many[60], deletedCampaignId: 7 };
    expect(backupsToPrune(many, now)).toEqual([]);
    const extra = meta('b61', 'before', '2026-10-29T00:00:00Z');
    expect(backupsToPrune([...many, extra], now).map((b) => b.id)).toEqual([
      'b61',
    ]);
  });

  // Hallazgo n.º 41: el tope de 60 es por campaña
  it('una campaña con muchos «antes de…» no empuja fuera los de otra', () => {
    const of = (id: string, campaign: number, minute: number): BackupMeta => ({
      ...meta(id, 'before', new Date(Date.UTC(2026, 9, 30, 0, minute)).toISOString()),
      scope: 'campaigns',
      campaigns: [{ id: campaign, name: `C${campaign}`, affiliates: 1 }],
    });
    const otra = of('otra', 2, 0); // el más viejo de todos
    const spam = Array.from({ length: 61 }, (_, i) => of(`s${i}`, 1, 100 - i));
    expect(backupsToPrune([otra, ...spam], now).map((b) => b.id)).toEqual(['s60']);
  });

  // Hallazgo n.º 80: muchos «antes de…» seguidos ya no empujan fuera del tope el de antes de «Borrar TODO»
  it('el «antes de…» más completo de una campaña no sale por el tope: se guarda sus 30 días', () => {
    const of = (id: string, minute: number, affiliates: number, bytes: number): BackupMeta => ({
      ...meta(id, 'before', new Date(Date.UTC(2026, 9, 30, 0, minute)).toISOString()),
      reason: id === 'todo' ? 'Borrar TODO' : 'Quitar un líder',
      scope: 'campaigns',
      campaigns: [{ id: 1, name: 'C1', affiliates }],
      bytes,
    });
    const todo = of('todo', 0, 250_000, 90_000_000); // el más viejo, con toda la campaña
    const spam = Array.from({ length: 62 }, (_, i) => of(`s${i}`, 200 - i, 1, 2_000));
    const pruned = backupsToPrune([todo, ...spam], now).map((b) => b.id);
    expect(pruned).not.toContain('todo');
    expect(pruned).toEqual(['s60', 's61']);
    // Pasados sus 30 días, sale como todos
    expect(backupsToPrune([todo], new Date('2026-12-01T00:00:00Z')).map((b) => b.id)).toEqual(['todo']);
  });
});

describe('las fotos de una campaña eliminada (hallazgo n.º 44)', () => {
  const deletion: BackupMeta = {
    ...meta('2026-10-01_08-00-00_antes-de-cambio_campana-x_ab12', 'before', '2026-10-01T08:00:00Z'),
    scope: 'campaigns',
    campaigns: [{ id: 7, name: 'X', affiliates: 3 }],
    deletedCampaignId: 7,
  };
  it('se van con el último respaldo que podía traerla', () => {
    expect(photosGoneWith(deletion, [])).toBe(7);
    expect(photosGoneWith(deletion, [deletion])).toBe(7);
  });
  it('no con una copia subida, ni mientras quede otro respaldo con esa campaña adentro', () => {
    const uploaded = { ...deletion, id: '2026-10-02_09-00-00_subido_campana-x_cd34' };
    expect(isUploadedBackupId(uploaded.id)).toBe(true);
    expect(photosGoneWith(uploaded, [deletion])).toBeNull();
    expect(photosGoneWith(uploaded, [])).toBeNull();
    const nightly: BackupMeta = { ...meta('noche', 'auto', '2026-10-01T07:00:00Z'), campaigns: [{ id: 7, name: 'X', affiliates: 3 }] };
    expect(photosGoneWith(deletion, [nightly])).toBeNull();
    const { deletedCampaignId: _d, ...plain } = deletion;
    expect(photosGoneWith(plain, [])).toBeNull();
  });
});

describe('hasta cuándo queda cada respaldo', () => {
  const at = (day: number) => new Date(Date.UTC(2026, 9, day, 8)).toISOString();
  const withData = (m: BackupMeta, affiliates: number): BackupMeta => ({
    ...m,
    campaigns: [{ id: 1, name: 'P', affiliates }],
  });

  it('los de cada noche: el i-ésimo sale cuando lleguen 14 - i nuevos', () => {
    const autos = [20, 19, 18].map((d) => withData(meta(`a${d}`, 'auto', at(d)), 5));
    const e = backupExpiry(autos);
    expect(e.get('a20')).toEqual({ expiresAt: null, lastWithData: true });
    expect(e.get('a19')).toEqual({ expiresAt: at(20 + 13), lastWithData: false });
    expect(e.get('a18')).toEqual({ expiresAt: at(20 + 12), lastWithData: false });
  });

  it('si los últimos están vacíos, el último con datos queda sin vencer', () => {
    const list = [
      withData(meta('vacio', 'auto', at(20)), 0),
      withData(meta('bueno', 'auto', at(19)), 5),
    ];
    const e = backupExpiry(list);
    expect(e.get('vacio')?.expiresAt).toBe(at(34));
    expect(e.get('bueno')).toEqual({ expiresAt: null, lastWithData: true });
  });

  it('los manuales y los de «antes de…»: 30 días', () => {
    const e = backupExpiry([meta('m', 'manual', at(1)), meta('b', 'before', at(2))]);
    expect(e.get('m')?.expiresAt).toBe(at(31));
    expect(e.get('b')?.expiresAt).toBe(new Date(Date.UTC(2026, 10, 1, 8)).toISOString());
  });
});

describe('respaldo de cada noche', () => {
  it('a las 3 a. m. de Colombia, si el último es de ayer', () => {
    expect(nightlyDue(null)).toBe(true);
    // 3 a. m. Bogotá = 08:00 UTC; el último, 23 horas antes.
    expect(
      nightlyDue('2026-10-04T09:00:00Z', new Date('2026-10-05T08:00:00Z')),
    ).toBe(true);
    // Mediodía, último de esta madrugada: no.
    expect(
      nightlyDue('2026-10-05T08:00:00Z', new Date('2026-10-05T17:00:00Z')),
    ).toBe(false);
    // A las 10 p. m. con el último de hace 20 horas: espera a la madrugada.
    expect(
      nightlyDue('2026-10-05T07:00:00Z', new Date('2026-10-06T03:00:00Z')),
    ).toBe(false);
    // Más de un día sin respaldo (servidor apagado en la madrugada): a cualquier hora.
    expect(
      nightlyDue('2026-10-04T08:00:00Z', new Date('2026-10-05T15:00:00Z')),
    ).toBe(true);
  });
});

// Tanda A2, hallazgo n.º 165: con filas enormes, juntar la tanda en un solo texto pasaba el largo máximo de un texto y
// el respaldo fallaba (y con él todo borrado que lo pide)
describe('las filas del respaldo van al compresor por pedazos', () => {
  it('ningún pedazo junta más de lo que cabe, y no se pierde ni se repite ninguna fila', () => {
    const rows = Array.from({ length: 50 }, (_, i) => `{"n":${i},"nota":"${'x'.repeat(300_000)}"}`);
    const pieces = [...rowPieces(rows)];
    expect(pieces.length).toBeGreaterThan(10);
    for (const p of pieces) expect(p.length).toBeLessThan(1_000_000 + 310_000);
    expect(pieces.join('')).toBe(`${rows.join('\n')}\n`);
  });
  it('una tanda chica sale de una vez', () => {
    expect([...rowPieces(['{"a":1}', '{"a":2}'])]).toEqual(['{"a":1}\n{"a":2}\n']);
    expect([...rowPieces([])]).toEqual([]);
  });
});
