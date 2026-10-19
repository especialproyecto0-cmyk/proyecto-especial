import { titleCaseName } from './homeSummary.js'

// Modo planilla (ver backend-eve/src/digitizers/digitizer-sheets.service.ts):
// el Excel de las planillas, sus nombres de archivo y los textos de la
// revisión del Admin. Lo usan la pantalla del digitador y Cargas › Digitadores.

// Las columnas de la carga masiva, con sus nombres exactos (las mismas que
// valida el servidor, ver digitizer-sheets.rules.ts)
export const UPLOAD_COLUMNS = [
  'COORDINA',
  'LIDER',
  'CEDULA',
  'NOMBRES',
  'APELLIDOS',
  'TELCELU',
  'TELFIJO',
  'EMAIL',
  'DIRECCION',
  'BARRIO',
  'CIUDAD',
  'FECNAC',
  'SEXO',
]
export const EXTRA_COLUMNS = ['NOMBRE COORDINADOR', 'NOMBRE LIDER', 'Teléfono del líder', 'Grupo', 'Digitado por', 'Fecha y hora', 'Estado']

// Todas, en su orden natural: cada cédula con su nombre al lado
export const ALL_COLUMNS = [
  'COORDINA',
  'NOMBRE COORDINADOR',
  'LIDER',
  'NOMBRE LIDER',
  'Teléfono del líder',
  'Grupo',
  'CEDULA',
  'NOMBRES',
  'APELLIDOS',
  'TELCELU',
  'TELFIJO',
  'EMAIL',
  'DIRECCION',
  'BARRIO',
  'CIUDAD',
  'FECNAC',
  'SEXO',
  'Digitado por',
  'Fecha y hora',
  'Estado',
]

// Las que salen si el Admin no escoge otras: lo que el digitador llena de un
// afiliado (sin teléfono fijo, email, fecha de nacimiento ni sexo)
export const DEFAULT_COLUMNS = [
  'COORDINA',
  'NOMBRE COORDINADOR',
  'LIDER',
  'NOMBRE LIDER',
  'CEDULA',
  'NOMBRES',
  'APELLIDOS',
  'TELCELU',
  'DIRECCION',
  'BARRIO',
  'CIUDAD',
]

// Para escogerlas (Cargas › Digitadores › Columnas del Excel)
export const COLUMN_GROUPS = [
  { title: 'Carga masiva', columns: UPLOAD_COLUMNS },
  { title: 'Líder y coordinador', columns: ['NOMBRE COORDINADOR', 'NOMBRE LIDER', 'Teléfono del líder', 'Grupo'] },
  { title: 'Digitación y control', columns: ['Digitado por', 'Fecha y hora', 'Estado'] },
]
export const COLUMN_HINTS = { LIDER: 'cédula', COORDINA: 'cédula', Estado: 'nuevo, ya estaba, cruce…' }

// Agregar una columna al lado de la que le corresponde (ej. NOMBRE LIDER
// junto a LIDER, FECNAC después de CIUDAD), no al final: así casi nunca hay
// que moverla con las flechas
export function insertColumn(chosen, column) {
  if (chosen.includes(column)) return chosen
  const before = ALL_COLUMNS.slice(0, ALL_COLUMNS.indexOf(column)).reverse()
  const anchor = before.find((c) => chosen.includes(c))
  const at = anchor ? chosen.indexOf(anchor) + 1 : 0
  return [...chosen.slice(0, at), column, ...chosen.slice(at)]
}

// "1990-05-14" → "14/05/1990" (así lo lee la carga masiva)
const dmy = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '')
const dateTime = (value) =>
  value
    ? new Date(value).toLocaleString('es-CO', {
        timeZone: 'America/Bogota',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''

// Cédulas y teléfonos van como números (como en el Excel de Elector), así no
// se descuadran al pegarlos en el Excel maestro ni al buscarlos ahí
const NUMERIC = new Set(['COORDINA', 'LIDER', 'CEDULA', 'TELCELU', 'TELFIJO'])
const asNumber = (value) => (/^[1-9]\d{0,14}$/.test(String(value ?? '')) ? Number(value) : (value ?? ''))

// Cómo quedó (o cómo entraría) cada afiliado
export function stateText(row) {
  switch (row.state) {
    case 'new':
      return 'Nuevo'
    case 'existing':
      return 'Ya estaba con este líder'
    case 'cross':
      return `Cruce: ya es de ${row.stateDetail ?? 'otro líder'}`
    case 'integrated':
      return 'Integrado'
    case 'integrated-existing':
      return 'Ya estaba (integrado)'
    case 'not-integrated':
      return `No entró${row.stateDetail ? `: ${row.stateDetail}` : ''}`
    case 'uploaded':
      return 'Subida por Excel'
    case 'discarded':
      return 'Descartado'
    default:
      return ''
  }
}

const VALUES = {
  COORDINA: (r) => r.coordinatorCedula,
  LIDER: (r) => r.leaderCedula,
  CEDULA: (r) => r.cedula,
  NOMBRES: (r) => r.firstName,
  APELLIDOS: (r) => r.lastName,
  TELCELU: (r) => r.phone,
  TELFIJO: (r) => r.phone2,
  EMAIL: (r) => r.email,
  DIRECCION: (r) => r.address,
  BARRIO: (r) => r.neighborhood,
  CIUDAD: (r) => r.municipality,
  FECNAC: (r) => dmy(r.birthDate),
  SEXO: (r) => r.sex,
  'NOMBRE LIDER': (r) => r.leaderName,
  'Teléfono del líder': (r) => r.leaderPhone,
  'NOMBRE COORDINADOR': (r) => r.coordinatorName,
  Grupo: (r) => r.groupName,
  'Digitado por': (r) => titleCaseName(r.enteredByName),
  'Fecha y hora': (r) => dateTime(r.createdAt),
  Estado: stateText,
}

export function columnValue(row, column) {
  const value = VALUES[column]?.(row)
  return NUMERIC.has(column) ? asNumber(value) : (value ?? '')
}

// Las filas del Excel: solo esas columnas, en ese orden
export function excelRows(rows, columns) {
  return rows.map((r) => Object.fromEntries(columns.map((c) => [c, columnValue(r, c)])))
}

// Para la vista previa del Admin: salen todas, pero de entrada como las guardó
export function startColumns(template) {
  const rest = ALL_COLUMNS.filter((c) => !template.includes(c))
  return { hidden: rest, order: [...template, ...rest] }
}

// Nombres de archivo sin tildes ni símbolos raros: con una tilde o un «·»,
// Chrome guarda el archivo como "download" (y así viajan bien por WhatsApp)
const fileSafe = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ()._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

// "2026-10-19 - Coord Juan Perez - Lider Pedro Gomez - Ana Ruiz (2).xlsx"
export function sheetFileName(sheet) {
  const parts = [
    sheet.day,
    `Coord ${titleCaseName(sheet.coordinatorName) || 'sin coordinador'}`,
    `Lider ${titleCaseName(sheet.leaderName) || sheet.leaderCedula}`,
    titleCaseName(sheet.enteredByName),
  ]
  return `${parts.filter(Boolean).map(fileSafe).join(' - ')}${sheet.seq > 1 ? ` (${sheet.seq})` : ''}.xlsx`
}

// Varias planillas en un solo Excel (el del Admin para su carga masiva)
export function combinedFileName(sheets) {
  const days = [...new Set(sheets.map((s) => s.day))].sort()
  const when = days.length === 0 ? '' : days.length === 1 ? days[0] : `${days[0]} al ${days[days.length - 1]}`
  return `${fileSafe(`Planillas ${when} - ${sheets.length} ${sheets.length === 1 ? 'planilla' : 'planillas'}`)}.xlsx`
}

// Todo un día de un digitador: "2026-10-19 - Ana Ruiz - 3 planillas.xlsx"
export function dayFileName(day, name, count) {
  return `${[day, titleCaseName(name), `${count} ${count === 1 ? 'planilla' : 'planillas'}`].map(fileSafe).join(' - ')}.xlsx`
}

// El día en Colombia, "2026-10-19"
export const colombiaDay = (date = new Date()) => date.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })

// "Hoy, 19 de octubre" · "Ayer, 18 de octubre" · "17 de octubre"
export function dayLabel(day, today = colombiaDay()) {
  const date = new Date(`${day}T12:00:00Z`)
  const text = date.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const yesterday = new Date(new Date(`${today}T12:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10)
  if (day === today) return `Hoy, ${text}`
  if (day === yesterday) return `Ayer, ${text}`
  return text
}

// Las planillas por día (en el orden en que vienen: de la más nueva a la más vieja)
export function groupByDay(sheets) {
  const groups = []
  for (const s of sheets) {
    const last = groups[groups.length - 1]
    if (last?.day === s.day) last.sheets.push(s)
    else groups.push({ day: s.day, sheets: [s] })
  }
  for (const g of groups) g.total = g.sheets.reduce((n, s) => n + s.total, 0)
  return groups
}

const plural = (n, one, many) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`
export const affiliatesText = (n) => plural(n, 'afiliado', 'afiliados')
export const sheetsText = (n) => plural(n, 'planilla', 'planillas')

// Cómo entrarían las planillas marcadas, sumadas
export function pendingTotals(sheets) {
  const t = { new: 0, existing: 0, cross: 0, total: 0 }
  for (const s of sheets) {
    t.new += s.counts?.new ?? 0
    t.existing += s.counts?.existing ?? 0
    t.cross += s.counts?.cross ?? 0
    t.total += s.total
  }
  return t
}

// Lo que dijo el servidor al integrarlas, sumado
export function integratedText(results) {
  const t = { new: 0, existing: 0, cross: 0, error: 0 }
  for (const r of results) for (const k of Object.keys(t)) t[k] += r[k] ?? 0
  const parts = [`${t.new === 1 ? 'entró' : 'entraron'} ${plural(t.new, 'nuevo', 'nuevos')}`]
  if (t.existing) parts.push(`${plural(t.existing, 'ya estaba', 'ya estaban')} con su líder`)
  if (t.cross) parts.push(`${plural(t.cross, 'cruce', 'cruces')} (${t.cross === 1 ? 'queda' : 'quedan'} en el reporte de Cruces)`)
  if (t.error) parts.push(`${plural(t.error, 'no pudo entrar', 'no pudieron entrar')}`)
  return `Listo: ${parts.join(' · ')}.`
}
