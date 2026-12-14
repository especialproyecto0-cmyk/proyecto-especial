import { useSyncExternalStore } from 'react'

// Palabras neutras (punto 94, docs/adr/0023): el Super Admin las prende aparte del modo discreto y
// escoge cada una de una lista cerrada (backend tenancy/neutral-words.ts). La gente de calle que
// marcó las ve en lugar de las de siempre; los demás (y quien no tiene campaña) ven las de siempre.
// El servidor las manda en user.campaign.neutralWords ({ campaign: 'programa', leader: 'promotor', … })
// o null. Las pantallas las toman de aquí, nunca escritas a mano:
//   const w = useWords()          en un componente
//   words()                       fuera de React (utils), al momento de armar el texto
//   w.leader.many → «líderes» o «promotores»; w.leader.Many → «Líderes»; w.campaign.the → «la campaña»
//   o «el programa»; w.campaign.g('este', 'esta') → la forma que pide la palabra de ahora.

const cap = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text)

// one / many: singular y plural; f: femenina; short: la forma corta («puesto» por «puesto de votación»);
// activity: lo que se hace («pedagogía» / «visitas», que va en plural)
const USUAL = {
  campaign: { one: 'campaña', many: 'campañas', f: true },
  coordinator: { one: 'coordinador', many: 'coordinadores' },
  leader: { one: 'líder', many: 'líderes' },
  affiliate: { one: 'afiliado', many: 'afiliados' },
  pedagogo: { one: 'pedagogo', many: 'pedagogos', activity: 'pedagogía', activityMany: false },
  votingPlace: { one: 'puesto de votación', many: 'puestos de votación', short: 'puesto' },
  table: { one: 'mesa', many: 'mesas', f: true },
  votes: { one: 'voto', many: 'votos' },
  electionDay: { one: 'día de elecciones', many: 'días de elecciones' },
}

// Las que se pueden escoger, en el mismo orden que en el servidor (la primera es la que va si no escogen otra)
const NEUTRAL = {
  campaign: [{ one: 'programa', many: 'programas' }],
  coordinator: [
    { one: 'gestor', many: 'gestores' },
    { one: 'jefe de zona', many: 'jefes de zona' },
    { one: 'supervisor de zona', many: 'supervisores de zona' },
  ],
  leader: [
    { one: 'promotor', many: 'promotores' },
    { one: 'enlace', many: 'enlaces' },
    { one: 'referente', many: 'referentes' },
  ],
  affiliate: [{ one: 'contacto', many: 'contactos' }],
  pedagogo: [{ one: 'visitador', many: 'visitadores', activity: 'visitas', activityMany: true }],
  votingPlace: [{ one: 'sede', many: 'sedes', f: true, short: 'sede' }],
  table: [{ one: 'grupo', many: 'grupos' }],
  // «Votos → contactos»: la palabra que escogen es el plural
  votes: [{ one: 'contacto', many: 'contactos', key: 'contactos' }],
  electionDay: [{ one: 'día de la jornada', many: 'días de la jornada' }],
}

export const WORD_KEYS = Object.keys(USUAL)

// Una palabra con todas sus formas
function entry(base) {
  const f = base.f === true
  const one = base.one
  const many = base.many
  const short = base.short ?? one
  const g = (m, fem) => (f ? fem : m)
  return Object.freeze({
    one,
    many,
    One: cap(one),
    Many: cap(many),
    short,
    Short: cap(short),
    f,
    g,
    the: `${g('el', 'la')} ${one}`,
    The: cap(`${g('el', 'la')} ${one}`),
    theMany: `${g('los', 'las')} ${many}`,
    a: `${g('un', 'una')} ${one}`,
    ofThe: `${g('del', 'de la')} ${one}`,
    toThe: `${g('al', 'a la')} ${one}`,
    this: `${g('este', 'esta')} ${one}`,
    activity: base.activity ?? null,
    Activity: base.activity ? cap(base.activity) : null,
    activityMany: base.activityMany === true,
  })
}

const pick = (key, value) => NEUTRAL[key].find((option) => (option.key ?? option.one) === value) ?? NEUTRAL[key][0]

function build(choice) {
  const neutral = Boolean(choice) && typeof choice === 'object'
  const all = Object.fromEntries(WORD_KEYS.map((key) => [key, entry(neutral ? pick(key, choice[key]) : USUAL[key])]))
  return Object.freeze({ ...all, neutral })
}

const PLAIN = build(null)
let current = PLAIN
let currentKey = 'null'
const listeners = new Set()

// Lo que mandó el servidor para quien está adentro (null: las de siempre). Solo avisa si cambió.
export function setWords(choice) {
  const neutral = Boolean(choice) && typeof choice === 'object'
  const key = neutral ? JSON.stringify(WORD_KEYS.map((k) => choice[k] ?? null)) : 'null'
  if (key === currentKey) return
  currentKey = key
  current = neutral ? build(choice) : PLAIN
  for (const listener of listeners) listener()
}

// Las palabras de quien está adentro (lo guardado en el equipo), antes de pintar la app
export function startWords(storage = globalThis.localStorage) {
  try {
    setWords(JSON.parse(storage?.getItem('user') ?? 'null')?.campaign?.neutralWords ?? null)
  } catch {
    setWords(null)
  }
}

export function words() {
  return current
}

export function subscribeWords(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useWords() {
  return useSyncExternalStore(subscribeWords, words, words)
}

// Las de siempre, para lo que nunca cambia (Admin, Supervisor, Visor y Super Admin)
export const usualWords = () => PLAIN

// Las palabras de una elección cualquiera, sin cambiar las de la pantalla (la vista previa del Super Admin)
export const wordsFrom = (choice) => (choice && typeof choice === 'object' ? build(choice) : PLAIN)

// Para las direcciones (#/mis-promotores): sin tildes ni espacios
export const slug = (text) =>
  String(text)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

// «1 promotor» / «3 promotores»
export const count = (n, word) => `${Number(n).toLocaleString('es-CO')} ${n === 1 ? word.one : word.many}`
