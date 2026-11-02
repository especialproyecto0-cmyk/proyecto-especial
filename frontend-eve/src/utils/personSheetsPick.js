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

// Las partes de otro rol: una coordinadora que también es líder, un líder que también es
// coordinador, un afiliado que también es líder (el líder suele ser afiliado de sí mismo)…
const ROLE_PARTS = {
  coordinator: [
    ['coordinator', 'Como coordinador'],
    ['leaders', 'Sus líderes (la lista)'],
  ],
  leader: [
    ['leader', 'Como líder'],
    ['affiliates', 'Sus afiliados (la lista)'],
  ],
}
const OWN_ROLE = { coordinators: 'coordinator', leaders: 'leader' }
const ROLES = ['coordinator', 'leader']

// Las casillas de «¿Qué sale en cada ficha?» según a quién (la foto, si la campaña tiene fotos).
// also: cuántos de la lista tienen además otro rol ({ coordinator, leader }); las partes de ese rol
// salen aparte (group), para decir a cuántos les toca
export function partsFor(who, withPhoto, also = {}) {
  const extra = ROLES.filter((role) => role !== OWN_ROLE[who] && also[role] > 0).flatMap((role) =>
    ROLE_PARTS[role].map(([id, label]) => ({ id, label, group: role })),
  )
  return [...(withPhoto ? [{ id: 'photo', label: 'Foto' }] : []), ...(PARTS[who] ?? []).map(([id, label]) => ({ id, label })), ...extra]
}

// Cuántos de la lista (people: [{ cedula }]) son además coordinadores o líderes (rows: las listas del
// servidor, con personCedula)
export function alsoCounts(who, people, coordinators, leaders) {
  const among = (rows) => {
    const cedulas = new Set((rows ?? []).map((r) => r.personCedula))
    return people.filter((p) => cedulas.has(p.cedula)).length
  }
  return {
    coordinator: who === 'coordinators' ? 0 : among(coordinators),
    leader: who === 'leaders' ? 0 : among(leaders),
  }
}

// Encima de las casillas de otro rol: «1 de los 9 también es líder. En su ficha sale además:»
export function alsoText(role, count, total) {
  const [one, many] = role === 'leader' ? ['es líder', 'son líderes'] : ['es coordinador', 'son coordinadores']
  const fmt = (n) => n.toLocaleString('es-CO')
  if (count >= total)
    return total === 1 ? `También ${one}. En su ficha sale además:` : `Los ${fmt(total)} también ${many}. En sus fichas sale además:`
  return count === 1
    ? `1 de los ${fmt(total)} también ${one}. En su ficha sale además:`
    : `${fmt(count)} de los ${fmt(total)} también ${many}. En sus fichas sale además:`
}

// Lo marcado: null es todo (también lo que aparezca después); si no, la lista de lo que sale
export const isShown = (shown, id) => shown === null || shown.includes(id)

export function toggleShown(shown, parts, id) {
  const base = shown ?? parts.map((p) => p.id)
  const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id]
  return parts.every((p) => next.includes(p.id)) ? null : next
}

// «Solo los datos»: los datos personales y dónde vota
export const dataOnlyShown = () => [...DATA_ONLY_PARTS]

const fullName = (p) => `${p?.firstName ?? ''} ${p?.lastName ?? ''}`.replace(/\s+/g, ' ').trim()

// Las personas, en orden alfabético: [{ cedula, name }]. rows: coordinadores, líderes o
// afiliados como los entrega el servidor (con personCedula y person)
export function peopleOf(rows) {
  return (rows ?? [])
    .map((r) => ({ cedula: r.personCedula ?? r.cedula, name: fullName(r.person) || r.name || r.personCedula }))
    .filter((p) => p.cedula)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

// La línea de abajo: cuántas salen y qué llevan (parts: las casillas; shown: lo marcado)
export function countText(count, whoText, parts, shown) {
  if (count === 0) return { ok: false, text: 'No hay a quién: escoge otro.' }
  if (count > MAX_SHEETS)
    return {
      ok: false,
      text: `Son ${count.toLocaleString('es-CO')}: el máximo es ${MAX_SHEETS} por archivo. Escoge un coordinador o un líder para que salgan menos.`,
    }
  const off = (id) => !isShown(shown, id)
  const lists = parts.filter((p) => p.id === 'leaders' || p.id === 'affiliates')
  const noPhoto = parts.some((p) => p.id === 'photo') && off('photo')
  const noLists = lists.length > 0 && lists.every((p) => off(p.id))
  const onlyData = shown !== null && parts.some((p) => off(p.id)) && parts.every((p) => off(p.id) || DATA_ONLY_PARTS.includes(p.id))
  const extra = parts.every((p) => off(p.id))
    ? ' · solo el nombre y la cédula'
    : onlyData
      ? ' · solo los datos'
      : noPhoto && noLists
        ? ' · sin foto ni listas'
        : noPhoto
          ? ' · sin foto'
          : noLists
            ? ' · sin listas'
            : ''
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
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
  const what = who === 'coordinators' ? 'coordinadores' : who === 'leaders' ? 'lideres' : 'afiliados'
  return `fichas_${[what, slug(ofName)].filter(Boolean).join('_')}_${stamp}.pdf`
}
