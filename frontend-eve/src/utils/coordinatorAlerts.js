import { count, words } from './words.js'

// Alertas de datos raros (ver backend digitizers/coordinator-alerts.ts): lo que
// le dice la app al coordinador mientras digita, antes de guardar, para que
// ponga el dato bueno. Solo avisa, no frena. Funciona sin señal: compara con lo
// que ya envió a ese líder (lo que tiene en pantalla).

export const DEFAULT_ALERTS = { phoneMin: 3, addressMin: 6, ownMin: 3, sequenceMin: 3 }
const NAMES = 3

// Los últimos 10 números (sin +57, espacios ni puntos); si trae dos, el primero
export function phoneKey(raw) {
  const first = String(raw ?? '').split(/[/,;]| y /)[0] ?? ''
  const digits = first.replace(/\D/g, '')
  const local = digits.length === 12 && digits.startsWith('57') ? digits.slice(2) : digits
  return local.length >= 7 ? local : null
}

// «Calle 15 # 5 - 5, apto 301» → { full: 'CALLE 15 #5-5, APTO 301', base: 'CALLE 15 #5-5', hasComplement: true }
export function addressKey(raw) {
  const text = String(raw ?? '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*#\s*/g, ' #')
    .replace(/\s*-\s*/g, '-')
    .replace(/[.\s]+$/, '')
    .trim()
  if (!text) return null
  const comma = text.indexOf(',')
  const base = (comma === -1 ? text : text.slice(0, comma)).trim()
  const complement = comma === -1 ? '' : text.slice(comma + 1).trim()
  return { full: complement ? `${base}, ${complement}` : base, base, hasComplement: complement !== '' }
}

// 3000000000, 3111111111, 7 iguales seguidos, o 6 seguidos en escalera (123456, 987654)
export function fakePhone(key) {
  if (!key) return false
  if (/^3(\d)\1{8}$/.test(key) || /^(\d)\1+$/.test(key) || /(\d)\1{6}/.test(key)) return true
  const up = '0123456789'
  const down = '9876543210'
  for (let i = 0; i + 6 <= 10; i++) if (key.includes(up.slice(i, i + 6)) || key.includes(down.slice(i, i + 6))) return true
  return false
}

const capitalize = (word) => word.charAt(0) + word.slice(1).toLocaleLowerCase('es')
const firstName = (d) =>
  capitalize(
    String(d.firstName ?? d.name ?? '')
      .trim()
      .split(/\s+/)[0] ?? '',
  )
function namesText(list) {
  const names = list.slice(0, NAMES).map(firstName).filter(Boolean)
  const more = list.length - names.length
  if (names.length === 0) return ''
  return ` (${names.join(', ')}${more > 0 ? ` y ${more} más` : ''})`
}
// Con las palabras neutras, «2 contactos de este promotor» (punto 94, utils/words.js)
const affiliates = (n) => count(n, words().affiliate)
const thisLeader = () => `este ${words().leader.one}`

// Lo que se le avisa con el celular y la dirección que escribió.
// others: lo que ya envió a este líder ({ id, firstName, phone, address });
// leader y me: { phone, address } del líder y del coordinador; skipId: el que está corrigiendo.
export function typingWarnings(
  { phone, address },
  { others = [], leader = null, me = null, settings = DEFAULT_ALERTS, skipId = null } = {},
) {
  const warnings = []
  const rest = others.filter((d) => d.id == null || d.id !== skipId)
  const p = phoneKey(phone)
  if (p) {
    if (p === phoneKey(leader?.phone))
      warnings.push({ field: 'phone', tone: 'bad', text: `Ese es el celular ${words().leader.ofThe}. Escribe el de la persona.` })
    else if (p === phoneKey(me?.phone)) warnings.push({ field: 'phone', tone: 'bad', text: 'Ese es tu celular. Escribe el de la persona.' })
    else if (fakePhone(p)) warnings.push({ field: 'phone', tone: 'bad', text: 'Ese celular parece inventado. Escribe el de la persona.' })
    else {
      const same = rest.filter((d) => phoneKey(d.phone) === p)
      if (same.length >= settings.phoneMin - 1)
        warnings.push({
          field: 'phone',
          tone: 'warn',
          text: `Este celular ya lo pusiste en ${affiliates(same.length)} de ${thisLeader()}${namesText(same)}. ¿Seguro es el de esta persona?`,
        })
    }
  }
  const a = addressKey(address)
  if (a) {
    if (a.full === addressKey(leader?.address)?.full)
      warnings.push({ field: 'address', tone: 'bad', text: `Esa es la dirección ${words().leader.ofThe}. Escribe la de la persona.` })
    else if (a.full === addressKey(me?.address)?.full)
      warnings.push({ field: 'address', tone: 'bad', text: 'Esa es tu dirección. Escribe la de la persona.' })
    else if (a.hasComplement) {
      const same = rest.filter((d) => addressKey(d.address)?.full === a.full)
      if (same.length >= settings.addressMin - 1)
        warnings.push({
          field: 'address',
          tone: 'warn',
          text: `Esta dirección, con el mismo apartamento, ya la pusiste en ${affiliates(same.length)} de ${thisLeader()}${namesText(same)}.`,
        })
    } else {
      // Sin apartamento: desde el tercero se le recuerda (si es un edificio, que lo ponga)
      const same = rest.filter((d) => {
        const k = addressKey(d.address)
        return k && !k.hasComplement && k.base === a.base
      })
      if (same.length >= Math.min(2, settings.addressMin - 1))
        warnings.push({
          field: 'address',
          tone: 'warn',
          text: `Ya pusiste esta dirección en ${affiliates(same.length)} de ${thisLeader()}${namesText(same)}. Si es un edificio o un conjunto, agrega el apto o la casa.`,
        })
    }
  }
  return warnings
}

// ---- Para el Admin (Digitadores › Coordinadores) ----

export const ALERT_KIND_LABELS = {
  phone_repeated: 'celular repetido',
  phone_own: 'celular del líder o del coordinador',
  phone_fake: 'celular inventado',
  address_repeated: 'misma dirección y apartamento',
  address_incomplete: 'dirección sin apartamento',
  address_own: 'dirección del líder o del coordinador',
  address_majority: 'la mitad en la misma dirección',
  cedula_sequence: 'cédulas seguidas',
  // Ya se había eliminado (Pedagogía, ficha o lista) y otro lo volvió a digitar: lo ve el verificador, no quien digita
  removed_before: 'ya se había eliminado como afiliado',
}

// El recuadro del ⚠ 56 de cada coordinador: «56 registros con alertas» y
// debajo cada tipo, del más común al menos (ver pages/AlertBadge.jsx)
export function alertsTitle(alerts) {
  const total = alerts?.withAlerts ?? 0
  return `${total.toLocaleString('es-CO')} ${total === 1 ? 'registro con alerta' : 'registros con alertas'}`
}

export function alertsDetail(alerts) {
  return Object.entries(alerts?.kinds ?? {})
    .filter(([kind, count]) => ALERT_KIND_LABELS[kind] && count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([kind, count]) => ({ kind, label: ALERT_KIND_LABELS[kind], count }))
}

// Los números de las alertas, como los escribe el Admin
export const ALERT_FIELDS = [
  { key: 'phoneMin', label: 'El mismo celular en varios afiliados', help: 'Avisa desde este número de afiliados con el mismo celular.' },
  {
    key: 'addressMin',
    label: 'La misma dirección',
    help: 'Con el mismo apartamento es raro; sin apartamento se avisa como dato incompleto (puede ser un edificio).',
  },
  { key: 'ownMin', label: 'El celular o la dirección del líder o del coordinador', help: 'Puestos como si fueran del afiliado.' },
  { key: 'sequenceMin', label: 'Cédulas seguidas', help: 'Como 1045000001, 1045000002, 1045000003…' },
]
