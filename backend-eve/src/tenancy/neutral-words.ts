import { BadRequestException } from '@nestjs/common';

// Palabras neutras para la gente de calle (punto 94, docs/adr/0023). Con su interruptor prendido, los roles
// marcados ven las palabras de un «programa» cualquiera en vez de campaña, líder, coordinador, afiliado…
// Se escogen de listas cerradas para que las frases sigan bien escritas: las mismas de
// frontend-eve/src/utils/words.js, que tiene sus plurales y su género. La primera de cada lista es la recomendada.
export const WORD_OPTIONS = {
  campaign: ['programa'],
  coordinator: ['gestor', 'jefe de zona', 'supervisor de zona'],
  leader: ['promotor', 'enlace', 'referente'],
  affiliate: ['contacto'],
  pedagogo: ['visitador'],
  votingPlace: ['sede'],
  table: ['grupo'],
  votes: ['contactos'],
  electionDay: ['día de la jornada'],
} as const satisfies Record<string, readonly string[]>;

export type WordKey = keyof typeof WORD_OPTIONS;
export type WordChoice = Record<WordKey, string>;
export const WORD_KEYS = Object.keys(WORD_OPTIONS) as WordKey[];

// Las que nombran a una persona: dos de ellas no pueden quedar con la misma palabra
const PERSON_WORDS: WordKey[] = [
  'coordinator',
  'leader',
  'affiliate',
  'pedagogo',
];

// Los roles que se pueden marcar (la gente que trabaja en la calle y el Revisor). El Admin, el Supervisor,
// el Visor y el Super Admin no están: ellos configuran y siempre ven las palabras de siempre.
export const NEUTRAL_ROLES = [
  'coordinator',
  'ayudante',
  'leader',
  'digitador',
  'llamador',
  'pedagogo',
  'pedagogo_afiliados',
  'encargado_punto',
  'reviewer',
] as const;
export const DEFAULT_NEUTRAL_ROLES: string[] = NEUTRAL_ROLES.filter(
  (r) => r !== 'reviewer',
);

export interface NeutralWords {
  on: boolean;
  choice: WordChoice;
  roles: string[];
}

export const DEFAULT_CHOICE: WordChoice = Object.freeze(
  Object.fromEntries(WORD_KEYS.map((k) => [k, WORD_OPTIONS[k][0]])),
) as WordChoice;

export const WORDS_OFF: NeutralWords = Object.freeze({
  on: false,
  choice: DEFAULT_CHOICE,
  roles: DEFAULT_NEUTRAL_ROLES,
});

const isOption = (key: WordKey, value: unknown): value is string =>
  typeof value === 'string' &&
  (WORD_OPTIONS[key] as readonly string[]).includes(value);

// Lo guardado (jsonb) → completo y solo con palabras de las listas (lo que no sirva queda con la recomendada)
export function storedChoice(raw: unknown): WordChoice {
  const saved =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(
    WORD_KEYS.map((k) => [
      k,
      isOption(k, saved[k]) ? saved[k] : WORD_OPTIONS[k][0],
    ]),
  ) as WordChoice;
}

// Lo guardado (jsonb) → solo roles que se pueden marcar; null = los de entrada
export function storedRoles(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_NEUTRAL_ROLES];
  return NEUTRAL_ROLES.filter((r) => raw.includes(r));
}

// Las palabras que mandó el Super Admin, sobre las de ahora. Cada una tiene que ser de su lista, y dos
// personas no pueden quedar con la misma palabra.
export function cleanChoice(value: unknown, current: WordChoice): WordChoice {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Faltan las palabras');
  const next = { ...current };
  for (const [key, word] of Object.entries(value as Record<string, unknown>)) {
    if (!(key in WORD_OPTIONS))
      throw new BadRequestException('Esa palabra no se puede cambiar');
    if (!isOption(key as WordKey, word))
      throw new BadRequestException('Escoge cada palabra de su lista');
    next[key as WordKey] = word;
  }
  const people = PERSON_WORDS.map((k) => next[k]);
  if (new Set(people).size !== people.length)
    throw new BadRequestException(
      'Dos roles no pueden quedar con la misma palabra',
    );
  return next;
}

// Los roles que mandó el Super Admin: solo de la lista, sin repetir, en el orden de la lista
export function cleanRoles(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((r) => typeof r !== 'string'))
    throw new BadRequestException('Faltan los roles');
  const unknownRole = value.find(
    (r) => !(NEUTRAL_ROLES as readonly string[]).includes(r),
  );
  if (unknownRole !== undefined)
    throw new BadRequestException('Ese rol no puede ver las palabras neutras');
  return NEUTRAL_ROLES.filter((r) => value.includes(r));
}

// Las palabras que ve quien entra: solo con el interruptor prendido y si su rol está marcado. El Admin, el
// Supervisor, el Visor y el Super Admin nunca (no se pueden marcar). null = las de siempre.
export function wordsForRole(
  words: NeutralWords | undefined,
  role: string | undefined,
): WordChoice | null {
  if (!words?.on || !role || !words.roles.includes(role)) return null;
  if (!(NEUTRAL_ROLES as readonly string[]).includes(role)) return null;
  return { ...words.choice };
}
