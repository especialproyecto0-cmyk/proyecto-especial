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
  photo: { label: 'Foto del afiliado', word: 'foto', missing: 'Falta la foto', without: 'sin la foto', back: 'la foto del afiliado' },
}

export const GROUP_INFO = {
  coordinator: { label: 'Coordinadores', sub: 'y sus ayudantes', who: 'coordinadores' },
  digitizer: { label: 'Digitadores', sub: 'de la oficina', who: 'digitadores' },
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
