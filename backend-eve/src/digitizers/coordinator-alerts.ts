// Alertas de datos raros en lo que digitan los coordinadores (ver
// coordinator-digit.service.ts): avisan, no frenan. El verificador las ve en
// cada registro y el Admin, por coordinador, en Digitadores › Coordinadores.
// Se revisa todo lo que ha enviado cada coordinador (menos lo que no entró),
// por líder y en total:
// - el mismo celular en varios afiliados (desde phoneMin);
// - la misma dirección: con el mismo apartamento (desde addressMin) es raro;
//   sin apartamento puede ser un edificio, así que es un dato incompleto;
// - el celular o la dirección del líder o del coordinador (desde ownMin);
// - más de la mitad de los afiliados de un líder (con 10 o más) en la misma dirección;
// - celulares que parecen inventados y cédulas seguidas (desde sequenceMin).
// Los números se cambian en Digitadores › Coordinadores (ver cleanAlertSettings).

export interface AlertSettings {
  phoneMin: number;
  addressMin: number;
  ownMin: number;
  sequenceMin: number;
}
export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  phoneMin: 3,
  addressMin: 6,
  ownMin: 3,
  sequenceMin: 3,
};
const LIMITS: Record<keyof AlertSettings, [number, number]> = {
  phoneMin: [2, 50],
  addressMin: [2, 100],
  ownMin: [1, 50],
  sequenceMin: [2, 50],
};
export const MAJORITY_MIN_RECORDS = 10;
// Cuando a la mitad o más de los de un líder les falta el dato, se dice (no cuenta como alerta)
const MISSING_SHARE = 0.5;
const EXAMPLES = 5;

export type AlertKind =
  | 'phone_repeated'
  | 'phone_own'
  | 'phone_fake'
  | 'address_repeated'
  | 'address_incomplete'
  | 'address_own'
  | 'address_majority'
  | 'cedula_sequence'
  | 'missing_phone'
  | 'missing_address'
  // Ya se había eliminado como afiliado (Pedagogía, su ficha o una lista): ver affiliate-removals.service.ts
  | 'removed_before';
// bad: raro · warn: incompleto · info: solo contexto (no cuenta como alerta)
export type AlertTone = 'bad' | 'warn' | 'info';

export interface RecordAlert {
  kind: AlertKind;
  tone: AlertTone;
  text: string;
  // Los otros con el mismo dato (hasta 5 nombres) y cuántos son en total
  others?: string[];
  count?: number;
  // Todos los del grupo, para «Ver los N» (no se manda a la pantalla: ver publicAlert)
  ids?: number[];
}

// Las alertas que se abren en grupo («Ver los N»): los que comparten el dato
export const GROUP_KINDS: readonly AlertKind[] = [
  'phone_own',
  'phone_repeated',
  'address_own',
  'address_repeated',
  'address_incomplete',
  'address_majority',
  'cedula_sequence',
];

// Lo que ve la pantalla de una alerta (sin la lista de los del grupo)
export function publicAlert(alert: RecordAlert): Omit<RecordAlert, 'ids'> {
  const { ids: _ids, ...rest } = alert;
  return rest;
}

export interface AlertRow {
  id: number;
  coordinator: string;
  leader: string;
  cedula: string;
  name: string;
  phone: string | null;
  address: string | null;
  // Todavía por verificar
  toVerify: boolean;
}

// El celular y la dirección de cada líder y coordinador (por cédula)
export interface AlertPeople {
  phone: Map<string, string | null>;
  address: Map<string, string | null>;
}

export function cleanAlertSettings(
  input: unknown,
  base: AlertSettings = DEFAULT_ALERT_SETTINGS,
): AlertSettings | { error: string } {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    unknown
  >;
  const out = { ...base };
  for (const key of Object.keys(LIMITS) as Array<keyof AlertSettings>) {
    if (obj[key] === undefined) continue;
    const value = Number(obj[key]);
    const [min, max] = LIMITS[key];
    if (!Number.isInteger(value) || value < min || value > max)
      return { error: `Escribe un número entre ${min} y ${max}` };
    out[key] = value;
  }
  return out;
}

// ---- Cómo se comparan ----

// Los últimos 10 números (sin +57, espacios ni puntos); si trae dos, el primero
export function phoneKey(raw: string | null | undefined): string | null {
  const first = String(raw ?? '').split(/[/,;]| y /)[0] ?? '';
  const digits = first.replace(/\D/g, '');
  const local =
    digits.length === 12 && digits.startsWith('57') ? digits.slice(2) : digits;
  return local.length >= 7 ? local : null;
}

// «Calle 15 # 5 - 5, apto 301» → { full: 'CALLE 15 #5-5, APTO 301', base: 'CALLE 15 #5-5', hasComplement: true }
export function addressKey(
  raw: string | null | undefined,
): { full: string; base: string; hasComplement: boolean } | null {
  const text = String(raw ?? '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*#\s*/g, ' #')
    .replace(/\s*-\s*/g, '-')
    .replace(/[.\s]+$/, '')
    .trim();
  if (!text) return null;
  const comma = text.indexOf(',');
  const base = (comma === -1 ? text : text.slice(0, comma)).trim();
  const complement = comma === -1 ? '' : text.slice(comma + 1).trim();
  return {
    full: complement ? `${base}, ${complement}` : base,
    base,
    hasComplement: complement !== '',
  };
}

// 3000000000, 3111111111, 7 iguales seguidos, o 6 seguidos en escalera (123456, 987654)
export function fakePhone(key: string | null): boolean {
  if (!key) return false;
  if (
    /^3(\d)\1{8}$/.test(key) ||
    /^(\d)\1+$/.test(key) ||
    /(\d)\1{6}/.test(key)
  )
    return true;
  const up = '0123456789';
  const down = '9876543210';
  for (let i = 0; i + 6 <= 10; i++)
    if (key.includes(up.slice(i, i + 6)) || key.includes(down.slice(i, i + 6)))
      return true;
  return false;
}

export const showPhone = (key: string) =>
  key.length === 10
    ? `${key.slice(0, 3)} ${key.slice(3, 6)} ${key.slice(6)}`
    : key;
const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`;

function groupBy<T>(
  items: T[],
  key: (item: T) => string | null,
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (k === null) continue;
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

// Los del grupo (la misma lista para todos los de un grupo: no se repite en memoria)
const groupIds = new WeakMap<AlertRow[], number[]>();
function idsOf(group: AlertRow[]): number[] {
  let ids = groupIds.get(group);
  if (!ids) {
    ids = group.map((r) => r.id);
    groupIds.set(group, ids);
  }
  return ids;
}

const othersOf = (group: AlertRow[], me: AlertRow) =>
  group
    .filter((r) => r.id !== me.id)
    .slice(0, EXAMPLES)
    .map((r) => r.name);

// ---- La revisión ----

export interface CoordinatorAlerts {
  byRecord: Map<number, RecordAlert[]>;
}

// Las alertas de cada registro, revisando todos los de su coordinador
export function analyzeCoordinatorRows(
  rows: AlertRow[],
  people: AlertPeople,
  settings: AlertSettings,
): CoordinatorAlerts {
  const byRecord = new Map<number, RecordAlert[]>();
  const add = (row: AlertRow, alert: RecordAlert) => {
    const list = byRecord.get(row.id);
    if (list) list.push(alert);
    else byRecord.set(row.id, [alert]);
  };

  for (const own of groupBy(rows, (r) => r.coordinator).values()) {
    const phones = new Map(own.map((r) => [r.id, phoneKey(r.phone)]));
    const addresses = new Map(own.map((r) => [r.id, addressKey(r.address)]));
    const byLeader = groupBy(own, (r) => r.leader);
    const leaderTotal = (r: AlertRow) => byLeader.get(r.leader)?.length ?? 0;

    // El celular del líder o del coordinador
    const ownPhone = (r: AlertRow) => {
      const p = phones.get(r.id);
      if (!p) return null;
      if (p === phoneKey(people.phone.get(r.leader))) return 'leader';
      if (p === phoneKey(people.phone.get(r.coordinator))) return 'coordinator';
      return null;
    };
    const ownAddress = (r: AlertRow) => {
      const a = addresses.get(r.id);
      if (!a) return null;
      if (a.full === addressKey(people.address.get(r.leader))?.full)
        return 'leader';
      if (a.full === addressKey(people.address.get(r.coordinator))?.full)
        return 'coordinator';
      return null;
    };
    for (const [who, list] of groupBy(own, (r) =>
      ownPhone(r) ? `${ownPhone(r)}|${r.leader}` : null,
    )) {
      if (list.length < settings.ownMin) continue;
      const whose = who.startsWith('leader') ? 'del líder' : 'del coordinador';
      for (const r of list)
        add(r, {
          kind: 'phone_own',
          tone: 'bad',
          text: `Es el celular ${whose}: lo puso en ${plural(list.length, 'afiliado', 'afiliados')}.`,
          others: othersOf(list, r),
          count: list.length,
          ids: idsOf(list),
        });
    }

    // El mismo celular (si no es ya el del líder o el suyo)
    for (const [key, list] of groupBy(own, (r) => phones.get(r.id) ?? null)) {
      if (list.length < settings.phoneMin) continue;
      for (const r of list) {
        if (ownPhone(r)) continue;
        const sameLeader = list.filter((x) => x.leader === r.leader).length;
        const where =
          sameLeader === list.length
            ? `en ${list.length} de los ${leaderTotal(r)} afiliados que envió para este líder`
            : `en ${list.length} afiliados que envió este coordinador (${sameLeader} para este líder)`;
        add(r, {
          kind: 'phone_repeated',
          tone: 'bad',
          text: `El celular ${showPhone(key)} está ${where}.`,
          others: othersOf(list, r),
          count: list.length,
          ids: idsOf(list),
        });
      }
    }

    // Celulares que parecen inventados
    for (const r of own) {
      const p = phones.get(r.id) ?? null;
      if (fakePhone(p) && !ownPhone(r))
        add(r, {
          kind: 'phone_fake',
          tone: 'bad',
          text: `El celular ${showPhone(p!)} parece inventado.`,
        });
    }

    // La dirección del líder o del coordinador
    for (const [who, list] of groupBy(own, (r) =>
      ownAddress(r) ? `${ownAddress(r)}|${r.leader}` : null,
    )) {
      if (list.length < settings.ownMin) continue;
      const whose = who.startsWith('leader') ? 'del líder' : 'del coordinador';
      for (const r of list)
        add(r, {
          kind: 'address_own',
          tone: 'bad',
          text: `Es la dirección ${whose}: la puso en ${plural(list.length, 'afiliado', 'afiliados')}.`,
          others: othersOf(list, r),
          count: list.length,
          ids: idsOf(list),
        });
    }

    // La misma dirección: con el mismo apartamento es raro; sin apartamento, puede ser un edificio
    for (const [full, list] of groupBy(own, (r) =>
      addresses.get(r.id)?.hasComplement ? addresses.get(r.id)!.full : null,
    )) {
      if (list.length < settings.addressMin) continue;
      for (const r of list)
        if (!ownAddress(r))
          add(r, {
            kind: 'address_repeated',
            tone: 'bad',
            text: `La dirección ${full} (con el mismo apartamento) está en ${plural(list.length, 'afiliado', 'afiliados')}.`,
            others: othersOf(list, r),
            count: list.length,
            ids: idsOf(list),
          });
    }
    for (const [base, list] of groupBy(own, (r) =>
      addresses.get(r.id) && !addresses.get(r.id)!.hasComplement
        ? addresses.get(r.id)!.base
        : null,
    )) {
      if (list.length < settings.addressMin) continue;
      for (const r of list)
        if (!ownAddress(r))
          add(r, {
            kind: 'address_incomplete',
            tone: 'warn',
            text: `La dirección ${base} está en ${plural(list.length, 'afiliado', 'afiliados')} y sin apto ni casa. Si es un edificio o un conjunto, falta el apartamento.`,
            others: othersOf(list, r),
            count: list.length,
            ids: idsOf(list),
          });
    }

    // Más de la mitad de los de un líder en la misma dirección (aunque sea un conjunto)
    for (const list of byLeader.values()) {
      if (list.length < MAJORITY_MIN_RECORDS) continue;
      for (const same of groupBy(
        list,
        (r) => addresses.get(r.id)?.base ?? null,
      ).values()) {
        if (same.length * 2 <= list.length) continue;
        for (const r of same)
          add(r, {
            kind: 'address_majority',
            tone: 'bad',
            text: `Más de la mitad de los afiliados de este líder (${same.length} de ${list.length}) tienen la misma dirección.`,
            count: same.length,
            ids: idsOf(same),
          });
      }
    }

    // Cédulas seguidas (1045000001, 1045000002, 1045000003…)
    const numbered = own
      .filter((r) => /^\d{5,}$/.test(r.cedula))
      .map((r) => ({ r, n: BigInt(r.cedula) }))
      .sort((a, b) => (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
    let start = 0;
    for (let i = 1; i <= numbered.length; i++) {
      const continues =
        i < numbered.length && numbered[i].n - numbered[i - 1].n === 1n;
      if (continues) continue;
      const run = numbered.slice(start, i);
      if (run.length >= settings.sequenceMin) {
        const from = run[0].r.cedula;
        const to = run[run.length - 1].r.cedula;
        const ids = run.map((x) => x.r.id);
        for (const { r } of run)
          add(r, {
            kind: 'cedula_sequence',
            tone: 'bad',
            text: `Su cédula va seguida de otras: de ${from} a ${to} (${run.length} seguidas).`,
            count: run.length,
            ids,
          });
      }
      start = i;
    }

    // A la mitad o más de los de un líder les falta el dato (solo contexto)
    for (const list of byLeader.values()) {
      if (list.length < MAJORITY_MIN_RECORDS) continue;
      const noPhone = list.filter((r) => !phones.get(r.id));
      const noAddress = list.filter((r) => !addresses.get(r.id));
      if (noPhone.length >= list.length * MISSING_SHARE)
        for (const r of noPhone)
          add(r, {
            kind: 'missing_phone',
            tone: 'info',
            text: `A ${noPhone.length} de los ${list.length} afiliados de este líder les falta el celular.`,
          });
      if (noAddress.length >= list.length * MISSING_SHARE)
        for (const r of noAddress)
          add(r, {
            kind: 'missing_address',
            tone: 'info',
            text: `A ${noAddress.length} de los ${list.length} afiliados de este líder les falta la dirección.`,
          });
    }
  }
  return { byRecord };
}

// Lo que cuenta como alerta (lo de solo contexto, no)
export const isAlert = (a: RecordAlert) => a.tone !== 'info';

// Por coordinador: cuántos registros tienen alguna alerta (de todos y de los por verificar) y de qué tipo
export function alertSummary(
  rows: AlertRow[],
  byRecord: Map<number, RecordAlert[]>,
) {
  const out = new Map<
    string,
    {
      withAlerts: number;
      toVerifyWithAlerts: number;
      kinds: Partial<Record<AlertKind, number>>;
    }
  >();
  for (const r of rows) {
    const alerts = (byRecord.get(r.id) ?? []).filter(isAlert);
    const s = out.get(r.coordinator) ?? {
      withAlerts: 0,
      toVerifyWithAlerts: 0,
      kinds: {},
    };
    out.set(r.coordinator, s);
    if (alerts.length === 0) continue;
    s.withAlerts += 1;
    if (r.toVerify) s.toVerifyWithAlerts += 1;
    for (const kind of new Set(alerts.map((a) => a.kind)))
      s.kinds[kind] = (s.kinds[kind] ?? 0) + 1;
  }
  return out;
}
