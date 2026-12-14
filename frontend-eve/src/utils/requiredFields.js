import { words } from './words.js'
// «Campos obligatorios al digitar afiliados» (punto 86 de docs/contexto.md): el Admin escoge en
// Cargas › Digitadores › Equipo qué campos del afiliado no se pueden dejar vacíos, aparte para
// los coordinadores (con sus ayudantes) y para los digitadores. Lo revisa el formulario antes de
// guardar, también sin señal (la lista llega con los datos de la persona, que se guardan en el
// equipo). Cédula, nombres y apellidos siempre son obligatorios. Ver backend required-fields.rules.ts.

export const REQUIRED_FIELD_KEYS = ['address', 'neighborhood', 'municipality', 'phone', 'photo']

export const FIELD_INFO = {
  address: { label: 'Dirección', word: 'dirección', missing: 'Falta la dirección', without: 'sin dirección', back: 'la dirección' },
  neighborhood: { label: 'Barrio', word: 'barrio', missing: 'Falta el barrio', without: 'sin barrio', back: 'el barrio' },
  municipality: { label: 'Ciudad', word: 'ciudad', missing: 'Falta la ciudad', without: 'sin ciudad', back: 'la ciudad' },
  phone: { label: 'Celular', word: 'celular', missing: 'Falta el celular', without: 'sin celular', back: 'el celular' },
  // Con las palabras neutras, «Foto del contacto» (punto 94, utils/words.js)
  photo: {
    get label() {
      return `Foto ${words().affiliate.ofThe}`
    },
    word: 'foto',
    missing: 'Falta la foto',
    without: 'sin la foto',
    get back() {
      return `la foto ${words().affiliate.ofThe}`
    },
  },
}

export const GROUP_INFO = {
  coordinator: { label: 'Coordinadores', sub: 'y sus ayudantes', who: 'coordinadores', one: 'coordinador', many: 'coordinadores' },
  // Los líderes que digitan su propia gente (punto 92): su columna arranca igual a la de los coordinadores
  leader: { label: 'Líderes que digitan', sub: 'su propia gente', who: 'líderes que digitan', one: 'líder', many: 'líderes' },
  digitizer: { label: 'Digitadores', sub: 'de la oficina', who: 'digitadores', one: 'digitador', many: 'digitadores' },
}

// Solo los que se pueden pedir, sin repetidos y en el orden del formulario
export function cleanRequired(list) {
  return Array.isArray(list) ? REQUIRED_FIELD_KEYS.filter((key) => list.includes(key)) : []
}

const filled = (value) => typeof value === 'string' && value.trim() !== ''

// Los obligatorios que están vacíos, en el orden del formulario
export function missingFields(data, { required, hasPhoto = false }) {
  return cleanRequired(required).filter((key) => (key === 'photo' ? !hasPhoto : !filled(data?.[key])))
}

// «barrio y celular», «dirección, barrio y celular»
export function listText(words) {
  if (words.length <= 1) return words[0] ?? ''
  return `${words.slice(0, -1).join(', ')} y ${words[words.length - 1]}`
}

// Arriba del botón: «Para guardar falta: barrio y celular.»
export function missingSummary(keys) {
  return keys.length ? `Para guardar falta: ${listText(keys.map((key) => FIELD_INFO[key].word))}.` : ''
}

// La línea plegada del Admin: «barrio y celular» o «ninguno»
export function requiredText(list) {
  const keys = cleanRequired(list)
  return keys.length ? listText(keys.map((key) => (key === 'photo' ? 'foto' : FIELD_INFO[key].word))) : 'ninguno'
}

// El aviso verde después de un cambio
export function changeNotice(group, key, on) {
  const who = GROUP_INFO[group].who
  return on
    ? `Listo: desde ahora, los ${who} no pueden guardar un afiliado ${FIELD_INFO[key].without}.`
    : `Listo: ${FIELD_INFO[key].back} vuelve a ser opcional para los ${who}.`
}

// Lleva el cursor al campo que falta (los campos llevan data-field, ver PersonFormFields.jsx)
export function focusField(form, key) {
  const box = form?.querySelector?.(`[data-field="${key}"]`)
  const target = box?.querySelector('select, input:not([type="file"]), button')
  target?.focus()
  box?.scrollIntoView?.({ block: 'center' })
}

// ---- A la medida de cada persona (punto 92) ----
// A una persona, cada campo «como todos» (lo de su grupo), «pedirlo» o «no pedirlo». Lo suyo viene como
// { neighborhood: 'skip', photo: 'require' } (solo lo que no va como todos). Ver required-fields.rules.ts.

export const OWN_CHOICES = [
  ['group', 'Como todos'],
  ['require', 'Pedirlo'],
  ['skip', 'No pedirlo'],
]

export const hasOwn = (own) => Boolean(own) && Object.keys(own).some((key) => own[key] === 'require' || own[key] === 'skip')

// Lo que se le pide de verdad: lo de su grupo, más lo que se le pide a él, menos lo que no
export function effectiveFields(groupList, own) {
  const mine = own ?? {}
  return REQUIRED_FIELD_KEYS.filter((key) => (mine[key] === 'require' ? true : mine[key] === 'skip' ? false : cleanRequired(groupList).includes(key)))
}

// Lo de varias personas, si todas tienen lo mismo (para abrir la ventana con eso); si no, null
export function sharedOwn(list) {
  const shown = (list ?? []).map((own) => JSON.stringify(REQUIRED_FIELD_KEYS.map((key) => (own ?? {})[key] ?? 'group')))
  return shown.length > 0 && shown.every((s) => s === shown[0]) ? (list[0] ?? {}) : null
}

// «1 líder», «3.000 coordinadores»
export function peopleText(group, count) {
  const info = GROUP_INFO[group]
  return count === 1 ? `1 ${info.one}` : `${count.toLocaleString('es-CO')} ${info.many}`
}

const wordOf = (key) => (key === 'photo' ? 'foto' : FIELD_INFO[key].word)

// «No se le pide: barrio · Se le pide: foto» ('' si va como todos)
export function ownText(own) {
  const mine = own ?? {}
  const skip = REQUIRED_FIELD_KEYS.filter((key) => mine[key] === 'skip')
  const require = REQUIRED_FIELD_KEYS.filter((key) => mine[key] === 'require')
  return [skip.length ? `No se le pide: ${listText(skip.map(wordOf))}` : '', require.length ? `Se le pide: ${listText(require.map(wordOf))}` : '']
    .filter(Boolean)
    .join(' · ')
}

// Debajo de la etiqueta «A su medida»: «sin barrio · con foto»
export function ownShort(own) {
  const mine = own ?? {}
  return REQUIRED_FIELD_KEYS.filter((key) => mine[key])
    .map((key) => `${mine[key] === 'skip' ? 'sin' : 'con'} ${wordOf(key)}`)
    .join(' · ')
}

// Lo que va a quedar, en palabras: «Desde ahora, a estos 3 se les pide dirección y celular; el barrio no.»
export function ownSummary(groupList, own, count) {
  const fields = effectiveFields(groupList, own)
  const skipped = REQUIRED_FIELD_KEYS.filter((key) => own?.[key] === 'skip' && cleanRequired(groupList).includes(key))
  const who = count === 1 ? 'se le pide' : 'se les pide'
  const head = count === 1 ? 'Desde ahora' : `Desde ahora, a estos ${count.toLocaleString('es-CO')}`
  const asked = fields.length ? `${head} ${who} ${listText(fields.map(wordOf))}` : `${head} no ${who} ningún campo de más`
  const notAsked = skipped.length ? `; ${listText(skipped.map(wordOf))} no` : ''
  return `${asked}${notAsked}.`
}

// El aviso verde después de guardar a la medida: «Listo: 3 líderes quedan a su medida (sin barrio · con foto).»
export function ownSavedNotice(group, { own, updated = 0, cleared = 0, skipped = 0 }) {
  const parts = hasOwn(own)
    ? [`Listo: ${peopleText(group, updated)} ${updated === 1 ? 'queda' : 'quedan'} con sus campos a su medida (${ownShort(own)}).`]
    : [cleared > 0 ? `Listo: ${peopleText(group, cleared)} ${cleared === 1 ? 'vuelve' : 'vuelven'} a lo de todos.` : 'Listo: ya iban como todos.']
  if (skipped > 0)
    parts.push(
      skipped === 1
        ? `1 de los marcados no es ${GROUP_INFO[group].one}: no se tocó.`
        : `${skipped.toLocaleString('es-CO')} de los marcados no son ${GROUP_INFO[group].many}: no se tocaron.`,
    )
  return parts.join(' ')
}
