// «Campos obligatorios al digitar afiliados» (punto 86 de docs/contexto.md): el Admin escoge,
// aparte para los coordinadores (con sus ayudantes) y para los digitadores de la oficina, qué
// campos del afiliado no se pueden dejar vacíos. Cédula, nombres y apellidos siempre lo son.
// Lo pide la pantalla, también sin señal; el servidor no rechaza afiliados por esto (como la
// foto obligatoria), para que nunca se pierda lo digitado sin señal antes de un cambio.
// Cambiarlo pide el código de seguridad de la campaña.

export const REQUIRED_FIELD_KEYS = ['address', 'neighborhood', 'municipality', 'phone', 'photo'] as const;
export type RequiredFieldKey = (typeof REQUIRED_FIELD_KEYS)[number];

export interface RequiredFields {
  coordinator: RequiredFieldKey[];
  digitizer: RequiredFieldKey[];
}

export const REQUIRED_FIELD_TEXT: Record<RequiredFieldKey, string> = {
  address: 'dirección',
  neighborhood: 'barrio',
  municipality: 'ciudad',
  phone: 'celular',
  photo: 'foto del afiliado',
};

export const NO_REQUIRED_FIELDS: RequiredFields = { coordinator: [], digitizer: [] };

// Una lista de campos sin repetidos ni desconocidos, en el orden del formulario
function cleanList(value: unknown): RequiredFieldKey[] | null {
  if (!Array.isArray(value)) return null;
  if (value.some((v) => typeof v !== 'string' || !(REQUIRED_FIELD_KEYS as readonly string[]).includes(v))) return null;
  return REQUIRED_FIELD_KEYS.filter((key) => value.includes(key));
}

// Lo guardado (null o algo raro: ninguno), siempre con las dos listas
export function readRequiredFields(saved: unknown): RequiredFields {
  const obj = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  return {
    coordinator: cleanList(obj.coordinator) ?? [],
    digitizer: cleanList(obj.digitizer) ?? [],
  };
}

// body: { coordinator?, digitizer? } (cada una, la lista completa de ese grupo). Lo que no viene, queda como estaba.
export function cleanRequiredFieldsChange(body: unknown, current: RequiredFields): RequiredFields | { error: string } {
  const obj = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (obj.coordinator === undefined && obj.digitizer === undefined) return { error: 'Falta decir qué campos se piden' };
  const next: RequiredFields = { coordinator: [...current.coordinator], digitizer: [...current.digitizer] };
  for (const group of ['coordinator', 'digitizer'] as const) {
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
