// «Campos obligatorios al digitar afiliados» (punto 86 de docs/contexto.md): el Admin escoge,
// aparte para los coordinadores (con sus ayudantes), los líderes que digitan su propia gente
// (punto 92) y los digitadores de la oficina, qué campos del afiliado no se pueden dejar vacíos.
// Cédula, nombres y apellidos siempre lo son. Y a una persona en especial (punto 92), cada campo
// «como todos», «pedirlo» o «no pedirlo» (ver effectiveFields).
// Lo pide la pantalla, también sin señal; el servidor no rechaza afiliados por esto (como la
// foto obligatoria), para que nunca se pierda lo digitado sin señal antes de un cambio.
// Cambiarlo pide el código de seguridad de la campaña.

export const REQUIRED_FIELD_KEYS = [
  'address',
  'neighborhood',
  'municipality',
  'phone',
  'photo',
] as const;
export type RequiredFieldKey = (typeof REQUIRED_FIELD_KEYS)[number];

export const REQUIRED_GROUPS = ['coordinator', 'leader', 'digitizer'] as const;
export type RequiredGroup = (typeof REQUIRED_GROUPS)[number];

export interface RequiredFields {
  coordinator: RequiredFieldKey[];
  leader: RequiredFieldKey[];
  digitizer: RequiredFieldKey[];
}

export const REQUIRED_FIELD_TEXT: Record<RequiredFieldKey, string> = {
  address: 'dirección',
  neighborhood: 'barrio',
  municipality: 'ciudad',
  phone: 'celular',
  photo: 'foto del afiliado',
};

export const NO_REQUIRED_FIELDS: RequiredFields = {
  coordinator: [],
  leader: [],
  digitizer: [],
};

// Una lista de campos sin repetidos ni desconocidos, en el orden del formulario
function cleanList(value: unknown): RequiredFieldKey[] | null {
  if (!Array.isArray(value)) return null;
  if (
    value.some(
      (v) =>
        typeof v !== 'string' ||
        !(REQUIRED_FIELD_KEYS as readonly string[]).includes(v),
    )
  )
    return null;
  return REQUIRED_FIELD_KEYS.filter((key) => value.includes(key));
}

// Lo guardado (null o algo raro: ninguno), siempre con las tres listas. Los líderes que digitan,
// mientras el Admin no toque su columna, siguen la de los coordinadores (como antes del punto 92).
export function readRequiredFields(saved: unknown): RequiredFields {
  const obj = (saved && typeof saved === 'object' ? saved : {}) as Record<
    string,
    unknown
  >;
  const coordinator = cleanList(obj.coordinator) ?? [];
  return {
    coordinator,
    leader: cleanList(obj.leader) ?? [...coordinator],
    digitizer: cleanList(obj.digitizer) ?? [],
  };
}

// body: { coordinator?, leader?, digitizer? } (cada una, la lista completa de ese grupo). Lo que no viene, queda como estaba.
export function cleanRequiredFieldsChange(
  body: unknown,
  current: RequiredFields,
): RequiredFields | { error: string } {
  const obj = (body && typeof body === 'object' ? body : {}) as Record<
    string,
    unknown
  >;
  if (REQUIRED_GROUPS.every((group) => obj[group] === undefined))
    return { error: 'Falta decir qué campos se piden' };
  const next: RequiredFields = {
    coordinator: [...current.coordinator],
    leader: [...current.leader],
    digitizer: [...current.digitizer],
  };
  for (const group of REQUIRED_GROUPS) {
    if (obj[group] === undefined) continue;
    const list = cleanList(obj[group]);
    if (!list) return { error: 'Esos campos no se pueden pedir' };
    next[group] = list;
  }
  return next;
}

// «barrio y celular», «dirección, barrio y celular» o «ninguno»
export function requiredFieldsText(list: readonly RequiredFieldKey[]): string {
  const words = list.map((key) => REQUIRED_FIELD_TEXT[key]);
  if (words.length === 0) return 'ninguno';
  if (words.length === 1) return words[0];
  return `${words.slice(0, -1).join(', ')} y ${words[words.length - 1]}`;
}

// ---- A la medida de cada persona (punto 92) ----

// Lo propio de una persona: solo los campos que no van «como todos»
export type OwnChoice = 'require' | 'skip';
export type OwnFields = Partial<Record<RequiredFieldKey, OwnChoice>>;

export const OWN_BULK_MAX = 1000;

// Lo guardado (algo raro: nada propio)
export function readOwnFields(saved: unknown): OwnFields {
  const obj = (saved && typeof saved === 'object' ? saved : {}) as Record<
    string,
    unknown
  >;
  const out: OwnFields = {};
  for (const key of REQUIRED_FIELD_KEYS) {
    if (obj[key] === 'require' || obj[key] === 'skip') out[key] = obj[key];
  }
  return out;
}

export const hasOwnFields = (own: OwnFields) => Object.keys(own).length > 0;

// Lo que se le pide de verdad: lo de su grupo, más lo que se le pide a él, menos lo que no
export function effectiveFields(
  groupList: readonly RequiredFieldKey[],
  own: OwnFields | null | undefined,
): RequiredFieldKey[] {
  const mine = own ?? {};
  return REQUIRED_FIELD_KEYS.filter((key) =>
    mine[key] === 'require'
      ? true
      : mine[key] === 'skip'
        ? false
        : groupList.includes(key),
  );
}

// «No se le pide: barrio · Se le pide: foto del afiliado» (o '' si va como todos)
export function ownFieldsText(own: OwnFields): string {
  const skip = REQUIRED_FIELD_KEYS.filter((key) => own[key] === 'skip');
  const require = REQUIRED_FIELD_KEYS.filter((key) => own[key] === 'require');
  return [
    skip.length ? `No se le pide: ${requiredFieldsText(skip)}` : '',
    require.length ? `Se le pide: ${requiredFieldsText(require)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export interface OwnFieldsChange {
  group: RequiredGroup;
  cedulas: string[];
  own: OwnFields;
}

// Una cédula, o el id interno de una cuenta sin cédula real (el digitador: «DIG-12345678», ver
// users.service.ts generateSyntheticId)
const PERSON_ID = /^(\d{3,15}|[A-Z]{2,4}-\d{6,10})$/;

// body: { group, cedulas: [...], fields: { address: 'group'|'require'|'skip', … } }. Un campo que no viene, «como todos».
// Todos «como todos» = volver a lo de todos (se borra lo propio).
export function cleanOwnFieldsChange(
  body: unknown,
): OwnFieldsChange | { error: string } {
  const obj = (body && typeof body === 'object' ? body : {}) as Record<
    string,
    unknown
  >;
  if (!(REQUIRED_GROUPS as readonly unknown[]).includes(obj.group))
    return { error: 'Falta decir de quiénes son los campos' };
  if (!Array.isArray(obj.cedulas) || obj.cedulas.length === 0)
    return { error: 'Marca a quién le pones sus campos' };
  const cedulas = [
    ...new Set(
      obj.cedulas
        .map((c) => String(c ?? '').trim())
        .filter((c) => PERSON_ID.test(c)),
    ),
  ];
  if (cedulas.length === 0)
    return { error: 'Marca a quién le pones sus campos' };
  if (cedulas.length > OWN_BULK_MAX)
    return { error: `Son muchos a la vez: van de a ${OWN_BULK_MAX}` };
  const fields = (
    obj.fields && typeof obj.fields === 'object' ? obj.fields : {}
  ) as Record<string, unknown>;
  const own: OwnFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!(REQUIRED_FIELD_KEYS as readonly string[]).includes(key))
      return { error: 'Esos campos no se pueden pedir' };
    if (value === 'group' || value === undefined || value === null) continue;
    if (value !== 'require' && value !== 'skip')
      return { error: 'Cada campo va «como todos», «pedirlo» o «no pedirlo»' };
    own[key as RequiredFieldKey] = value;
  }
  return { group: obj.group as RequiredGroup, cedulas, own };
}
