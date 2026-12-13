import { cleanAccessChange } from '../digitizers/coordinator-digit.rules.js';
import { cleanLeaderDigitChange, cleanTrustChange, type UntilChoice } from '../digitizers/leader-digit.rules.js';
import { cleanOwnFieldsChange, ownFieldsText, readRequiredFields, requiredFieldsText, type RequiredFields } from '../digitizers/required-fields.rules.js';
import { deletionDetail } from '../movements/movement-rules.js';
import type { SensitiveContext, SensitiveSpec } from './sensitive.decorator.js';
import { accessEntry, accountsEntry, createdEntry, dayText, es, exportEntry, namesText, settingsEntries, type SensitiveInput } from './sensitive-rules.js';

// Qué deja cada ruta delicada en el «Historial» (ver sensitive.decorator.ts y ADR 0012). Solo nombres
// y números: las cédulas que llegan en la petición se usan para buscar el nombre y nada más.

type Res = any;
const okRows = (res: Res): Array<Record<string, unknown>> => (Array.isArray(res) ? res.filter((r) => r && r.success !== false) : []);
const fullName = (first: unknown, last: unknown) => [first, last].map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean).join(' ');
const accounts = (ctx: SensitiveContext, cedulas: unknown) => ctx.log.accountsOf(ctx.campaignId, cedulas);
type Accounts = Awaited<ReturnType<typeof accounts>>;
const nameOne = async (ctx: SensitiveContext, cedula: unknown) => (await ctx.log.peopleNames(ctx.campaignId, [cedula], 1)).names[0] ?? null;
const countOf = async (ctx: SensitiveContext, sql: (s: string) => string, params: unknown[]) =>
  Number((await ctx.log.tenantQuery<{ n: number }>(ctx.campaignId, sql, params))[0]?.n ?? 0);

// ---- Cuentas (Credenciales) ----

// Lo que la pantalla manda de a partes (punto 58: credenciales de a 100, con avance): cada parte
// queda en el historial con «· parte 3 de 30», para saber que fue una sola tanda.
export function partOf(value: unknown): { n: number; of: number } | null {
  const part = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  const n = Number(part?.n);
  const of = Number(part?.of);
  return Number.isInteger(n) && Number.isInteger(of) && n >= 1 && of > 1 && n <= of && of <= 10_000 ? { n, of } : null;
}
export const withPart = <P>(spec: SensitiveSpec<P>): SensitiveSpec<P> => ({
  ...spec,
  after: async (ctx) => {
    const out = await spec.after(ctx);
    const part = partOf(ctx.req.body?.part);
    if (!out || !part) return out;
    const mark = (entry: SensitiveInput): SensitiveInput => ({ ...entry, title: `${entry.title} · parte ${part.n} de ${part.of}` });
    return Array.isArray(out) ? out.map(mark) : mark(out);
  },
});

// «Generar credenciales» de líderes y coordinadores
export const BULK_GENERATE: SensitiveSpec = withPart({
  after: async (ctx) => {
    const roleOf = new Map<string, string>();
    for (const c of Array.isArray(ctx.req.body?.candidates) ? ctx.req.body.candidates : [])
      if (c && typeof c.personCedula === 'string' && typeof c.role === 'string') roleOf.set(c.personCedula, c.role);
    const ok = okRows(ctx.res)
      .map((r) => (typeof r.personCedula === 'string' ? r.personCedula : ''))
      .filter(Boolean);
    const byRole: Record<string, number> = {};
    for (const cedula of ok) {
      const role = roleOf.get(cedula) ?? 'leader';
      byRole[role] = (byRole[role] ?? 0) + 1;
    }
    const { names } = await ctx.log.peopleNames(ctx.campaignId, ok, 3);
    return createdEntry(byRole, names);
  },
});

// Revisor, pedagogos, supervisor, visor, llamador: uno, con nombre y apellido
export const staffCreated = (role: string): SensitiveSpec => ({
  after: (ctx) => {
    const name = fullName(ctx.req.body?.firstName, ctx.req.body?.lastName);
    return createdEntry({ [role]: 1 }, name ? [name] : []);
  },
});

export const BULK_STAFF: SensitiveSpec = withPart({
  after: (ctx) => {
    const role = ctx.req.body?.role;
    const n = okRows(ctx.res).length;
    const names = (Array.isArray(ctx.req.body?.people) ? ctx.req.body.people : []).slice(0, 3).map((p: any) => fullName(p?.firstName, p?.lastName));
    return typeof role === 'string' ? createdEntry({ [role]: n }, names) : null;
  },
});

export const REMOVE_ACCOUNT: SensitiveSpec<Accounts> = {
  before: (ctx) => accounts(ctx, [ctx.req.params?.personCedula]),
  after: ({ prior, res }) =>
    res?.deleted
      ? accountsEntry((w) => `Le quitó la cuenta a ${w}`, (n) => `Les quitó la cuenta a ${n} personas`, prior?.people ?? [], 1, {
          tags: res?.recoverable ? ['Queda en Eliminados'] : [],
        })
      : null,
};

// «Recuperar» una cuenta eliminada (punto 49): vuelve con su mismo usuario y una contraseña nueva
export const RECOVER_ACCOUNT: SensitiveSpec = {
  after: async (ctx) => {
    const cedula = ctx.res?.personCedula;
    if (typeof cedula !== 'string') return null;
    const { people } = await accounts(ctx, [cedula]);
    return accountsEntry((w) => `Recuperó la cuenta de ${w}`, (n) => `Recuperó ${n} cuentas`, people, 1, {
      tags: ['Con su mismo usuario', 'Contraseña nueva'],
    });
  },
};

const bulkAccounts = (one: (w: string) => string, many: (n: string) => string, total: (res: Res, prior: Accounts) => number, extra?: (res: Res) => Partial<SensitiveInput>): SensitiveSpec<Accounts> => ({
  before: (ctx) => accounts(ctx, ctx.req.body?.cedulas),
  after: ({ prior, res }) => accountsEntry(one, many, prior?.people ?? [], total(res, prior), extra?.(res)),
});

export const SUSPEND = bulkAccounts(
  (w) => `Suspendió la cuenta de ${w}`,
  (n) => `Suspendió ${n} cuentas`,
  (res) => Number(res?.changed ?? 0),
  () => ({ tags: ['No puede entrar hasta que la reactives'] }),
);

export const REACTIVATE = bulkAccounts(
  (w) => `Reactivó la cuenta de ${w}`,
  (n) => `Reactivó ${n} cuentas`,
  (res) => Number(res?.changed ?? 0),
);

export const ACCESS_UNTIL = bulkAccounts(
  (w) => `Cambió el plazo de acceso de ${w}`,
  (n) => `Cambió el plazo de acceso de ${n} cuentas`,
  (res) => Number(res?.changed ?? 0),
  (res) => {
    const until = res?.accessUntil ? new Date(res.accessUntil) : null;
    const text = until && !Number.isNaN(until.getTime()) ? `Hasta el ${dayText(until)}` : 'Sin plazo';
    return { tags: [text], facts: [['Plazo', text]] };
  },
);

export const UNLOCK = bulkAccounts(
  (w) => `Desbloqueó la cuenta de ${w}`,
  (n) => `Desbloqueó ${n} cuentas`,
  (res, prior) => (Number(res?.unlocked ?? 0) > 0 ? (prior?.total ?? 0) : 0),
  () => ({ tags: ['Estaba en pausa por intentos fallidos'] }),
);

export const BULK_RESET = withPart(bulkAccounts(
  (w) => `Le cambió la clave a ${w}`,
  (n) => `Les cambió la clave a ${n} cuentas`,
  (res) => okRows(res).length,
  () => ({ tags: ['Se cerraron sus sesiones'] }),
));

export const RESET_ONE: SensitiveSpec<Accounts> = {
  before: (ctx) => accounts(ctx, [ctx.req.params?.personCedula]),
  after: ({ prior, res }) =>
    res
      ? accountsEntry((w) => `Le cambió la clave a ${w}`, (n) => `Les cambió la clave a ${n} cuentas`, prior?.people ?? [], 1, {
          tags: ['Se cerraron sus sesiones'],
        })
      : null,
};

// ---- Permisos de los coordinadores (Digitadores › Coordinadores) ----

export const COORDINATOR_ACCESS: SensitiveSpec = {
  after: async (ctx) => {
    const clean = cleanAccessChange(ctx.req.body);
    if ('error' in clean) return null;
    const { names } = await ctx.log.peopleNames(ctx.campaignId, clean.cedulas, 3);
    let verifierName: string | null = null;
    if (typeof clean.set.verifier === 'string') {
      const [v] = await ctx.log.tenantQuery<{ name: string }>(
        ctx.campaignId,
        (s) => `SELECT trim(concat_ws(' ', p."firstName", p."lastName")) AS name FROM ${s}.users u JOIN ${s}.persons p ON p.cedula = u."personCedula" WHERE u.username = $1`,
        [clean.set.verifier],
      );
      verifierName = v?.name ?? null;
    }
    const entry = accessEntry(clean.set, Number(ctx.res?.updated ?? clean.cedulas.length), names, verifierName);
    if (entry && Number(ctx.res?.accounts ?? 0) > 0) entry.tags = [...(entry.tags ?? []), `Se alargó la cuenta de ${es(Number(ctx.res.accounts))}`];
    return entry;
  },
};

// ---- Los líderes que digitan su propia gente (Digitadores › Líderes que digitan, punto 91) ----

const untilText = (until: UntilChoice | null): string | null =>
  !until ? null : until.mode === 'coordinator' ? 'El de su coordinador' : until.mode === 'none' ? 'Sin fecha límite' : `Hasta el ${dayText(until.date)}`;

// Prender, apagar o cambiar el plazo (la pantalla lo manda de a partes)
export const LEADER_DIGIT: SensitiveSpec = withPart({
  after: async (ctx) => {
    const clean = cleanLeaderDigitChange(ctx.req.body);
    if ('error' in clean) return null;
    const total = Number(ctx.res?.updated ?? 0);
    if (total <= 0) return null;
    const { names } = await ctx.log.peopleNames(ctx.campaignId, clean.cedulas, 3);
    const who = total === 1 && names[0] ? names[0] : `${es(total)} líderes`;
    const title =
      clean.action === 'on'
        ? `Le prendió a ${who} digitar su propia gente`
        : clean.action === 'off'
          ? `Le apagó a ${who} digitar su propia gente`
          : `Le cambió a ${who} el plazo para digitar su propia gente`;
    const accountsExtended = Number(ctx.res?.accounts ?? 0);
    return {
      kind: 'cuenta',
      title,
      tags: [total > 1 ? namesText(names.slice(0, 3), total) : null, accountsExtended > 0 ? `Se alargó la cuenta de ${es(accountsExtended)}` : null],
      facts: [
        ['Plazo para digitar', untilText(clean.until)],
        ...(total > 1 ? ([['A quién', namesText(names.slice(0, 3), total)]] as Array<[string, string]>) : []),
      ],
    };
  },
});

// Hacer o quitar de confianza a coordinadores: todos sus líderes digitan, también los nuevos
// Al suspender o eliminar la cuenta de coordinadores, «Apagarles digitar también» a sus líderes (punto 92)
export const LEADER_DIGIT_OFF_COORDINATORS: SensitiveSpec = {
  after: async (ctx) => {
    const res = (ctx.res ?? {}) as { leaders?: number; coordinators?: number; untrusted?: number };
    const leaders = Number(res.leaders ?? 0);
    const untrusted = Number(res.untrusted ?? 0);
    if (leaders <= 0 && untrusted <= 0) return null;
    const cedulas = Array.isArray((ctx.req.body as { cedulas?: unknown })?.cedulas) ? ((ctx.req.body as { cedulas: string[] }).cedulas) : [];
    const { names } = await ctx.log.peopleNames(ctx.campaignId, cedulas, 3);
    const total = Number(res.coordinators ?? cedulas.length);
    const who = total === 1 && names[0] ? names[0] : `${es(total)} coordinadores`;
    return {
      kind: 'cuenta',
      title: `Les apagó digitar a los líderes de ${who}`,
      tags: [total > 1 ? namesText(names.slice(0, 3), total) : null, 'Al suspender o eliminar su cuenta'],
      facts: [
        ['Líderes que dejaron de poder digitar', es(leaders)],
        ...(untrusted > 0 ? ([['Coordinadores que dejaron de ser de confianza', es(untrusted)]] as Array<[string, string]>) : []),
      ],
    };
  },
};

export const LEADER_TRUST: SensitiveSpec = {
  after: async (ctx) => {
    const clean = cleanTrustChange(ctx.req.body);
    if ('error' in clean) return null;
    const total = Number(ctx.res?.updated ?? 0);
    if (total <= 0) return null;
    const { names } = await ctx.log.peopleNames(ctx.campaignId, clean.cedulas, 3);
    const who = total === 1 && names[0] ? names[0] : `${es(total)} coordinadores`;
    const leaders = Number(ctx.res?.leaders ?? 0);
    const tags = total > 1 ? [namesText(names.slice(0, 3), total)] : [];
    return clean.trusted
      ? {
          kind: 'cuenta',
          title: `Hizo de confianza a ${who}`,
          tags,
          facts: [
            ['Sus líderes', `Todos pueden digitar su propia gente, también los que se le agreguen (hoy ${es(leaders)})`],
            ['Plazo para digitar', untilText(clean.until)],
          ],
        }
      : {
          kind: 'cuenta',
          title: `Le quitó la confianza a ${who}`,
          tags,
          facts: [['Sus líderes', 'Ya no digitan por ser de confianza (los que se prendieron uno por uno siguen)']],
        };
  },
};

// ---- Configuración ----

export const SETTINGS: SensitiveSpec<Record<string, unknown> | null> = {
  before: async (ctx) => (await ctx.log.tenantQuery(ctx.campaignId, (s) => `SELECT * FROM ${s}.system_settings WHERE id = 1`))[0] ?? null,
  after: ({ req, prior, res }) => settingsEntries(req.body, prior, res),
};

// ---- Traspasos ----

// «Pasar a otro digitador» (Digitadores › Asignaciones)
export const MOVE_ASSIGNMENTS: SensitiveSpec<{ from: string[]; to: string | null }> = {
  before: async (ctx) => {
    const ids = (Array.isArray(ctx.req.body?.ids) ? ctx.req.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 5000);
    const from = await ctx.log.tenantQuery<{ name: string }>(
      ctx.campaignId,
      (s) =>
        `SELECT DISTINCT trim(concat_ws(' ', p."firstName", p."lastName")) AS name
           FROM ${s}.digitizer_assignments a JOIN ${s}.persons p ON p.cedula = a."digitizerCedula" WHERE a.id = ANY($1::int[]) LIMIT 4`,
      [ids],
    );
    return { from: from.map((r) => r.name).filter(Boolean), to: await nameOne(ctx, ctx.req.body?.to) };
  },
  after: ({ prior, res }) => {
    const moved = Number(res?.moved ?? 0);
    if (moved <= 0) return null;
    const what = `${es(moved)} ${moved === 1 ? 'asignación' : 'asignaciones'}`;
    const to = prior?.to ?? 'otro digitador';
    return {
      kind: 'traspaso',
      title: `Pasó ${what} a ${to}`,
      tags: [what, prior?.from.length ? `De ${prior.from.slice(0, 3).join(', ')}` : null],
      facts: [
        ['Qué', `${what} de digitación (Digitadores › Asignaciones)`],
        ['De', prior?.from.join(', ') || null],
        ['A', `${to} (digitador)`],
      ],
    };
  },
};

// Editar un líder pasándolo a otro coordinador (Organización)
export const MOVE_LEADER: SensitiveSpec<{ name: string | null; from: string | null; affiliates: number } | null> = {
  before: async (ctx) => {
    if (!ctx.req.body?.coordinatorCedula) return null;
    const cedula = ctx.req.params?.cedula;
    const [row] = await ctx.log.tenantQuery<{ coordinator: string | null }>(ctx.campaignId, (s) => `SELECT "coordinatorCedula" AS coordinator FROM ${s}.leaders WHERE "personCedula" = $1`, [cedula]);
    if (!row || row.coordinator === ctx.req.body.coordinatorCedula) return null;
    return {
      name: await nameOne(ctx, cedula),
      from: await nameOne(ctx, row.coordinator),
      affiliates: await countOf(ctx, (s) => `SELECT count(*)::int AS n FROM ${s}.affiliates WHERE "leaderCedula" = $1`, [cedula]),
    };
  },
  after: async (ctx) => {
    if (!ctx.prior) return null;
    const to = await nameOne(ctx, ctx.req.body?.coordinatorCedula);
    const n = ctx.prior.affiliates;
    return {
      kind: 'traspaso',
      title: ctx.prior.name ? `Pasó al líder ${ctx.prior.name} a otro coordinador` : 'Pasó un líder a otro coordinador',
      people: n || null,
      tags: [n ? `Con ${es(n)} ${n === 1 ? 'afiliado' : 'afiliados'}` : null],
      facts: [
        ['De', ctx.prior.from ? `${ctx.prior.from} (coordinador)` : null],
        ['A', to ? `${to} (coordinador)` : null],
      ],
    };
  },
};

// Editar un afiliado pasándolo a otro líder (Organización o la ficha)
export const MOVE_AFFILIATE: SensitiveSpec<{ name: string | null; from: string | null } | null> = {
  before: async (ctx) => {
    if (!ctx.req.body?.leaderCedula) return null;
    const cedula = ctx.req.params?.cedula;
    const [row] = await ctx.log.tenantQuery<{ leader: string | null }>(ctx.campaignId, (s) => `SELECT "leaderCedula" AS leader FROM ${s}.affiliates WHERE "personCedula" = $1`, [cedula]);
    if (!row || row.leader === ctx.req.body.leaderCedula) return null;
    return { name: await nameOne(ctx, cedula), from: await nameOne(ctx, row.leader) };
  },
  after: async (ctx) => {
    if (!ctx.prior) return null;
    const to = await nameOne(ctx, ctx.req.body?.leaderCedula);
    return {
      kind: 'traspaso',
      title: ctx.prior.name ? `Pasó al afiliado ${ctx.prior.name} a otro líder` : 'Pasó un afiliado a otro líder',
      people: 1,
      facts: [
        ['De', ctx.prior.from ? `${ctx.prior.from} (líder)` : null],
        ['A', to ? `${to} (líder)` : null],
      ],
    };
  },
};

// ---- Borrados de uno en uno (los grandes ya quedan por el respaldo de antes, ver BackupBefore) ----

export const DELETE_AFFILIATE: SensitiveSpec<string | null> = {
  before: (ctx) => nameOne(ctx, ctx.req.params?.cedula),
  after: ({ prior, req }) => {
    const motive = deletionDetail(req.body);
    return {
      kind: 'borrado',
      title: prior ? `Borró al afiliado ${prior}` : 'Borró un afiliado',
      people: 1,
      tags: [motive],
      facts: [
        ['Motivo', motive?.replace(/^Motivo: /, '') ?? null],
        ['Desde', 'La ficha o Organización'],
      ],
    };
  },
};

export const DELETE_LEADER: SensitiveSpec<{ name: string | null; affiliates: number }> = {
  before: async (ctx) => ({
    name: await nameOne(ctx, ctx.req.params?.cedula),
    affiliates: await countOf(ctx, (s) => `SELECT count(*)::int AS n FROM ${s}.affiliates WHERE "leaderCedula" = $1`, [ctx.req.params?.cedula]),
  }),
  after: ({ prior }) => ({
    kind: 'borrado',
    title: prior?.name ? `Borró al líder ${prior.name}` : 'Borró un líder',
    people: 1,
    tags: [prior?.affiliates ? `Tenía ${es(prior.affiliates)} ${prior.affiliates === 1 ? 'afiliado' : 'afiliados'}` : null],
  }),
};

export const DELETE_COORDINATOR: SensitiveSpec<{ name: string | null; leaders: number }> = {
  before: async (ctx) => ({
    name: await nameOne(ctx, ctx.req.params?.cedula),
    leaders: await countOf(ctx, (s) => `SELECT count(*)::int AS n FROM ${s}.leaders WHERE "coordinatorCedula" = $1`, [ctx.req.params?.cedula]),
  }),
  after: ({ prior }) => ({
    kind: 'borrado',
    title: prior?.name ? `Borró al coordinador ${prior.name}` : 'Borró un coordinador',
    people: 1,
    tags: [prior?.leaders ? `Tenía ${es(prior.leaders)} ${prior.leaders === 1 ? 'líder' : 'líderes'}` : null],
  }),
};

// ---- Digitadores (Digitadores › Equipo): una cuenta por ruta, por su cédula en la dirección ----

const oneDigitizer = (one: (w: string) => string, extra: Partial<SensitiveInput> = {}): SensitiveSpec<Accounts> => ({
  before: (ctx) => accounts(ctx, [ctx.req.params?.cedula]),
  after: ({ prior }) => accountsEntry(one, (n) => one(`${n} digitadores`), prior?.people ?? [], 1, extra),
});

export const DIGITIZER_CREATED: SensitiveSpec = staffCreated('digitador');
// «¿Cómo entra lo que digitan?» (Digitadores › Planillas; punto 77). Pasar a «Directo a la base» pide el
// código de seguridad; queda quién lo cambió y cuándo. Lo de antes sale de la campaña (public.campaigns).
const MODE_TEXT: Record<string, string> = { direct: 'Directo a la base', sheets: 'En planilla' };
export const DIGITIZER_MODE: SensitiveSpec<string | null> = {
  before: async (ctx) => {
    const [row] = await ctx.log.tenantQuery<{ enabled: boolean; mode: string }>(
      ctx.campaignId,
      () => `SELECT "digitizerSheetsEnabled" AS enabled, "digitizerMode" AS mode FROM public.campaigns WHERE id = $1`,
      [ctx.campaignId],
    );
    return row ? (row.enabled && row.mode === 'sheets' ? 'sheets' : 'direct') : null;
  },
  after: ({ prior, res }) => {
    const now = typeof res?.mode === 'string' ? res.mode : null;
    if (!now || !prior || now === prior) return null;
    return {
      kind: 'config',
      title: `Cambió cómo entra lo que digitan: «${MODE_TEXT[now] ?? now}»`,
      tags: [now === 'direct' ? 'Con el código de seguridad' : null, `Estaba «${MODE_TEXT[prior] ?? prior}»`],
      facts: [
        ['Qué cambió', '¿Cómo entra lo que digitan?'],
        ['Antes', MODE_TEXT[prior] ?? prior],
        ['Ahora', MODE_TEXT[now] ?? now],
        ['Dónde', 'Digitadores › Planillas'],
      ],
    };
  },
};

// «Campos obligatorios al digitar afiliados» (punto 86): qué quedó para cada grupo
const requiredLine = (r: RequiredFields) =>
  `Coordinadores: ${requiredFieldsText(r.coordinator)} · Líderes que digitan: ${requiredFieldsText(r.leader)} · Digitadores: ${requiredFieldsText(r.digitizer)}`;

export const REQUIRED_FIELDS: SensitiveSpec<RequiredFields> = {
  before: async (ctx) => {
    const [row] = await ctx.log.tenantQuery<{ fields: unknown }>(
      ctx.campaignId,
      (s) => `SELECT "requiredAffiliateFields" AS fields FROM ${s}.system_settings WHERE id = 1`,
    );
    return readRequiredFields(row?.fields ?? null);
  },
  after: ({ prior, res }) => {
    if (!res || typeof res !== 'object') return null;
    const now = readRequiredFields(res);
    const was = readRequiredFields(prior ?? null);
    if (requiredLine(now) === requiredLine(was)) return null;
    return {
      kind: 'config',
      title: 'Cambió los campos obligatorios al digitar afiliados',
      tags: ['Con el código de seguridad'],
      facts: [
        ['Qué cambió', 'Campos obligatorios al digitar afiliados'],
        ['Antes', requiredLine(was)],
        ['Ahora', requiredLine(now)],
        ['Dónde', 'Cargas › Digitadores › Equipo'],
      ],
    };
  },
};

// «A la medida de cada persona» (punto 92): a quién (nombres, sin cédulas) y qué se le pide distinto
const OWN_GROUP_WORDS = { coordinator: 'coordinadores', leader: 'líderes que digitan', digitizer: 'digitadores' } as const;
export const REQUIRED_FIELDS_OWN: SensitiveSpec = withPart({
  after: async (ctx) => {
    const clean = cleanOwnFieldsChange(ctx.req.body);
    if ('error' in clean) return null;
    const res = (ctx.res ?? {}) as { updated?: number; cleared?: number };
    const total = Number(res.updated ?? 0) + Number(res.cleared ?? 0);
    if (total <= 0) return null;
    const { names } = await ctx.log.peopleNames(ctx.campaignId, clean.cedulas, 3);
    const who = total === 1 && names[0] ? names[0] : `${es(total)} ${OWN_GROUP_WORDS[clean.group]}`;
    const text = ownFieldsText(clean.own);
    return {
      kind: 'config',
      title: text ? `Le puso campos obligatorios a su medida a ${who}` : `Volvió a lo de todos los campos obligatorios de ${who}`,
      tags: ['Con el código de seguridad', ...(total > 1 ? [namesText(names.slice(0, 3), total)] : [])],
      facts: [
        ['Qué cambió', 'Campos obligatorios al digitar afiliados'],
        ['Ahora', text || 'Como su grupo'],
        ['Dónde', 'Cargas › Digitadores'],
      ],
    };
  },
});

export const DIGITIZER_SUSPEND = oneDigitizer((w) => `Suspendió la cuenta de ${w}`, { tags: ['No puede entrar hasta que la reactives'] });
export const DIGITIZER_REACTIVATE = oneDigitizer((w) => `Reactivó la cuenta de ${w}`);
export const DIGITIZER_RESET = oneDigitizer((w) => `Le cambió la clave a ${w}`, { tags: ['Se cerraron sus sesiones'] });
export const DIGITIZER_REMOVE = oneDigitizer((w) => `Quitó a ${w} de los digitadores`, { tags: ['Lo que digitó se queda', 'Queda en Eliminados'] });

// ---- Auxiliares del Visor (Credenciales › Auxiliares del Visor; punto 60): una cuenta por ruta, por su id ----

const auxName = async (ctx: SensitiveContext): Promise<string | null> => {
  const id = Number(ctx.req.params?.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const rows = await ctx.log.tenantQuery<{ name: string | null }>(
    ctx.campaignId,
    (s) =>
      `SELECT nullif(trim(concat_ws(' ', p."firstName", p."lastName")), '') AS name
         FROM ${s}.users u LEFT JOIN ${s}.persons p ON p.cedula = u."personCedula" WHERE u.id = $1 AND u.role = 'visor_aux'`,
    [id],
  );
  return rows[0]?.name ?? null;
};
const oneAux = (title: (who: string) => string, tags: string[] = []): SensitiveSpec<string | null> => ({
  before: (ctx) => auxName(ctx),
  after: ({ prior }) => ({ kind: 'cuenta', title: title(prior ? `${prior} (Auxiliar del Visor)` : 'un Auxiliar del Visor'), people: 1, tags }),
});

export const VISOR_AUX_CREATED: SensitiveSpec = {
  after: (ctx) => createdEntry({ visor_aux: 1 }, typeof ctx.res?.created?.name === 'string' ? [ctx.res.created.name] : []),
};
export const VISOR_AUX_SUSPEND = oneAux((w) => `Suspendió la cuenta de ${w}`, ['No puede entrar hasta que la reactives']);
export const VISOR_AUX_REACTIVATE = oneAux((w) => `Reactivó la cuenta de ${w}`);
export const VISOR_AUX_RESET = oneAux((w) => `Le cambió la clave a ${w}`, ['Se cerraron sus sesiones']);
export const VISOR_AUX_REMOVE = oneAux((w) => `Quitó a ${w}`, ['Lo que hizo se queda en la libreta del Visor', 'Queda en Eliminados']);

// ---- Excel que arma el servidor (no pasan por la vista previa): solo el Admin los baja ----

export const serverExcel = (name: string, columns: string[], screen: string): SensitiveSpec => ({
  after: () => {
    const entry = exportEntry({ fileName: `${name}.xlsx`, format: 'excel', action: 'descargar', rows: null, columns, screen });
    return 'error' in entry ? null : entry;
  },
});

// ---- La verificación en dos pasos del propio Admin (punto 48, «Seguridad de tu cuenta») ----
// Activarla queda al entrar (ver AuthService.setupConfirm). Nunca se guardan los códigos.

export const ADMIN_PHONE_CHANGED: SensitiveSpec = {
  after: () => ({ kind: 'cuenta', title: 'Cambió el celular de su verificación en dos pasos', tags: ['El celular de antes deja de servir'] }),
};

export const ADMIN_NEW_CODES: SensitiveSpec = {
  after: () => ({ kind: 'cuenta', title: 'Sacó códigos de respaldo nuevos', tags: ['Los de antes dejan de servir'] }),
};

// ---- Actividades con los líderes (punto 64, ADR 0016) ----

// «Borrar entrega» (una equivocada): con el motivo; el líder vuelve a «Faltan» y la foto se borra
export const DELETE_ACTIVITY_DELIVERY: SensitiveSpec = {
  after: ({ res }) => ({
    kind: 'borrado',
    title: res?.leaderName ? `Borró la entrega de ${res.leaderName}` : 'Borró una entrega de una actividad',
    people: 1,
    tags: [res?.activityName ? `Actividad «${res.activityName}»` : null],
    facts: [
      ['Motivo', typeof res?.reason === 'string' ? res.reason : null],
      ['Desde', 'Actividades'],
    ],
  }),
};

// Solo se borra una actividad sin entregas (creada por error); las demás se cierran
export const DELETE_ACTIVITY: SensitiveSpec = {
  after: ({ res }) => ({
    kind: 'borrado',
    title: res?.name ? `Borró la actividad «${res.name}»` : 'Borró una actividad',
    tags: ['No tenía entregas'],
  }),
};

const FIELD_VIEW_LABEL: Record<string, string> = { both: 'Visitas y Actividades', visits: 'Solo Visitas', activities: 'Solo Actividades' };

// Pedagogía › Asignaciones: qué ve un pedagogo de líderes en su celular
export const PEDAGOGO_FIELD_VIEW: SensitiveSpec = {
  after: ({ res }) => ({
    kind: 'cuenta',
    title: `Cambió lo que ve en el celular ${res?.name ?? 'un pedagogo de líderes'}`,
    people: 1,
    facts: [['Ve en el celular', FIELD_VIEW_LABEL[res?.view] ?? null]],
  }),
};

// Varios de una vez (casillas en «Qué ve cada pedagogo» o «Prendérselas a todos», punto 87)
export const PEDAGOGO_FIELD_VIEWS: SensitiveSpec = {
  after: ({ res }) => ({
    kind: 'cuenta',
    title:
      res?.changed === 1
        ? 'Cambió lo que ve en el celular 1 pedagogo de líderes'
        : `Cambió lo que ven en el celular ${Number(res?.changed ?? 0).toLocaleString('es-CO')} pedagogos de líderes`,
    people: Number(res?.changed ?? 0),
    facts: [
      ['Ven en el celular', FIELD_VIEW_LABEL[res?.view] ?? null],
      ['Desde', 'Pedagogía › Asignaciones'],
    ],
  }),
};
