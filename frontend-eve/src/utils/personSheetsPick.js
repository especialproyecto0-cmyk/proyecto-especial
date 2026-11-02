import { DATA_ONLY_PARTS } from './personSheet.js'

// Informes › Fichas para imprimir: de quién y qué sale en cada ficha (ver PersonSheetsReport.jsx).
// Las fichas se arman en el computador (una petición por persona), por eso hay un tope por archivo.

export const MAX_SHEETS = 100

export const WHO = {
  coordinators: 'Los coordinadores',
  leaders: 'Los líderes de un coordinador',
  affiliates: 'Los afiliados de un líder',
}

const PARTS = {
  coordinators: [
    ['personal', 'Datos personales'],
    ['voting', 'Dónde vota'],
    ['coordinator', 'Como coordinador'],
    ['leaders', 'Sus líderes (la lista)'],
  ],
  leaders: [
    ['personal', 'Datos personales'],
    ['voting', 'Dónde vota'],
    ['leader', 'Como líder'],
    ['affiliates', 'Sus afiliados (la lista)'],
  ],
  affiliates: [
    ['personal', 'Datos personales'],
    ['voting', 'Como afiliado'],
  ],
}

// Las casillas de «¿Qué sale en cada ficha?» según a quién (la foto, si la campaña tiene fotos)
export function partsFor(who, withPhoto) {
  return [...(withPhoto ? [{ id: 'photo', label: 'Foto' }] : []), ...(PARTS[who] ?? []).map(([id, label]) => ({ id, label }))]
}

// «Solo los datos»: lo que se quita
export const dataOnlyHidden = (parts) => parts.map((p) => p.id).filter((id) => !DATA_ONLY_PARTS.includes(id))

const fullName = (p) => `${p?.firstName ?? ''} ${p?.lastName ?? ''}`.replace(/\s+/g, ' ').trim()

// Las personas, en orden alfabético: [{ cedula, name }]. rows: coordinadores, líderes o
// afiliados como los entrega el servidor (con personCedula y person)
export function peopleOf(rows) {
  return (rows ?? [])
    .map((r) => ({ cedula: r.personCedula ?? r.cedula, name: fullName(r.person) || r.name || r.personCedula }))
    .filter((p) => p.cedula)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

// La línea de abajo: cuántas salen y qué llevan
export function countText(count, whoText, hidden) {
  if (count === 0) return { ok: false, text: 'No hay a quién: escoge otro.' }
  if (count > MAX_SHEETS)
    return {
      ok: false,
      text: `Son ${count.toLocaleString('es-CO')}: el máximo es ${MAX_SHEETS} por archivo. Escoge un coordinador o un líder para que salgan menos.`,
    }
  const lists = hidden.includes('affiliates') || hidden.includes('leaders')
  const extra =
    hidden.includes('photo') && lists ? ' · sin foto ni listas' : hidden.includes('photo') ? ' · sin foto' : lists ? ' · sin listas' : ''
  return {
    ok: true,
    text: `Salen ${count.toLocaleString('es-CO')} ${count === 1 ? 'ficha' : 'fichas'}`,
    detail: `${whoText}, en orden alfabético, una por hoja${extra}`,
  }
}

// Nombre del PDF: fichas_lideres_carlos_ruiz_2026-11-02.pdf
export function sheetsFilename(who, ofName, stamp) {
  const slug = (text) =>
    String(text ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
  const what = who === 'coordinators' ? 'coordinadores' : who === 'leaders' ? 'lideres' : 'afiliados'
  return `fichas_${[what, slug(ofName)].filter(Boolean).join('_')}_${stamp}.pdf`
}
