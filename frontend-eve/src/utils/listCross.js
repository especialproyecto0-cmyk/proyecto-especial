// Super Admin › Cruzar › «Con una lista de cédulas»: leer la lista del Excel
// en el navegador (antes de cruzar, para decir cuántas trae), y lo que se
// muestra y se baja del resultado (ver backend-eve/src/platform/list-cross.ts).

import { ROLE_LABEL } from './platformItems.js'

export const LIST_MAX = 300_000

// "1.045.000.123", "CC 72000456", 72000456 → solo los dígitos; null si no parece una cédula
export function cedulaOf(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const text = String(value).trim()
  if (!/^(c\.?\s*c\.?)?[\d\s.,-]+$/i.test(text)) return null
  const digits = text.replace(/\D/g, '')
  return digits.length >= 4 && digits.length <= 12 ? digits : null
}

const letter = (i) => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)))
const HEADER_HINT = /c[eé]d|doc|ident|^c\.?c\.?$|n[uú]mero/i

// rows: las filas crudas de la hoja (arreglos). Las columnas que traen
// cédulas, con cuántas distintas trae cada una; la que se toma de una vez: la
// que más trae (si empatan, la que dice CÉDULA o DOCUMENTO en el encabezado).
export function cedulaColumns(rows) {
  // Con un ciclo: con un archivo de cientos de miles de filas, Math.max(...) se queda sin pila
  const width = rows.reduce((most, r) => Math.max(most, Array.isArray(r) ? r.length : 0), 0)
  const first = rows[0] ?? []
  const columns = []
  for (let i = 0; i < width; i++) {
    const found = new Set()
    for (const row of rows) {
      const cedula = cedulaOf(row?.[i])
      if (cedula !== null) found.add(cedula)
    }
    const count = found.size
    if (count === 0) continue
    const head = cedulaOf(first[i]) === null && typeof first[i] === 'string' && first[i].trim() ? first[i].trim() : null
    columns.push({
      index: i,
      label: head ? `${letter(i)} · ${head}` : `Columna ${letter(i)}`,
      count,
      hinted: !!head && HEADER_HINT.test(head),
    })
  }
  const best = [...columns].sort((a, b) => b.count - a.count || Number(b.hinted) - Number(a.hinted) || a.index - b.index)[0]
  return { columns, best: best?.index ?? null }
}

// Las cédulas de esa columna, sin repetidas; cuántas venían repetidas y
// cuántas filas con algo escrito no traían cédula (el encabezado no cuenta)
export function cedulasFromColumn(rows, index) {
  const seen = new Set()
  let repeated = 0
  let skipped = 0
  rows.forEach((row, i) => {
    const raw = row?.[index]
    const cedula = cedulaOf(raw)
    if (cedula === null) {
      const empty = raw === undefined || raw === null || String(raw).trim() === ''
      if (!empty && i > 0) skipped++
      return
    }
    if (seen.has(cedula)) repeated++
    else seen.add(cedula)
  })
  return { cedulas: [...seen], repeated, skipped }
}

const number = (n) => Number(n ?? 0).toLocaleString('es-CO')

// "Afiliado · líder JORGE PÉREZ · coord. LUISA MARÍN · grupo Norte"
export function roleLine(entry) {
  return [
    ROLE_LABEL[entry.role] ?? entry.role,
    entry.leader && `líder ${entry.leader}`,
    entry.coordinator && `coord. ${entry.coordinator}`,
    entry.group && `grupo ${entry.group}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

// Personas del resultado según los filtros: texto (cédula o nombre), una campaña, solo las de varias campañas
export function filterPeople(people, { q = '', campaignId = null, multi = false } = {}) {
  const text = q.trim().toLowerCase()
  const digits = text.replace(/\D/g, '')
  return people.filter(
    (p) =>
      (!multi || p.campaigns.length > 1) &&
      (campaignId == null || p.campaigns.some((c) => c.id === campaignId)) &&
      (!text || (digits && p.cedula.includes(digits)) || (p.name ?? '').toLowerCase().includes(text)),
  )
}

// "con todas las campañas" / "con Edil Norte" / "con 2 campañas"
export function scopeLabel(selected, campaigns) {
  if (selected === null) return 'con todas las campañas'
  if (selected.length === 1) return `con ${campaigns.find((c) => c.id === selected[0])?.name ?? '1 campaña'}`
  return `con ${selected.length} campañas`
}

const pct = (part, total) => (total > 0 ? `${(Math.round((part / total) * 1000) / 10).toLocaleString('es-CO')}%` : '0%')

// Las hojas del Excel: Resumen, Coincidencias (una fila por persona y campaña), Por líder, No encontradas
export function excelSheets(result, fileName, scope) {
  const names = new Map(result.campaigns.map((c) => [c.id, c.name]))
  const resumen = [
    { Dato: 'Archivo', Cuántas: fileName },
    { Dato: 'Campañas', Cuántas: scope.replace(/^con /, '') },
    { Dato: 'Cédulas en la lista', Cuántas: result.total },
    { Dato: 'Están en alguna campaña', Cuántas: result.found },
    { Dato: 'No están en ninguna', Cuántas: result.total - result.found },
    { Dato: 'Están en 2 o más campañas', Cuántas: result.multi },
    {},
    ...result.campaigns.map((c) => ({
      Dato: c.name,
      Cuántas: c.found,
      Afiliados: c.affiliates,
      Líderes: c.leaders,
      Coordinadores: c.coordinators,
      'De la lista': pct(c.found, result.total),
    })),
  ]
  const coincidencias = result.people.flatMap((p) =>
    p.campaigns.map((c) => ({
      Cédula: p.cedula,
      Nombre: p.name ?? '',
      Campaña: names.get(c.id) ?? c.id,
      Papel: ROLE_LABEL[c.role] ?? c.role,
      Líder: c.leader ?? '',
      Coordinador: c.coordinator ?? '',
      Grupo: c.group ?? '',
      'En cuántas campañas': p.campaigns.length,
      'Puesto de votación': p.votingPlace ?? '',
      Mesa: p.votingTable ?? '',
    })),
  )
  const porLider = result.leaders.map((l) => ({
    Líder: l.name ?? l.cedula,
    'CC Líder': l.cedula,
    Campaña: l.campaign,
    Coordinador: l.coordinator ?? '',
    Coincidencias: l.matches,
    'Total de sus afiliados': l.total,
    '% de coincidencia': `${l.pct.toLocaleString('es-CO')}%`,
  }))
  const noEncontradas = result.notFound.map((cedula) => ({ Cédula: cedula }))
  return [
    { sheetName: 'Resumen', rows: resumen },
    { sheetName: 'Coincidencias', rows: coincidencias },
    { sheetName: 'Por líder', rows: porLider },
    { sheetName: 'No encontradas', rows: noEncontradas },
  ]
}

export { number, pct }
