// Helpers puros de la ficha de consulta (PersonDetailPanel) — separados del
// componente para poder probarlos sin navegador.
import { titleCaseName } from './homeSummary.js'

export const CROSS_STATUS = {
  found: { label: 'En censo', className: 'bg-green-100 text-green-700' },
  not_found: { label: 'No encontrado en censo', className: 'bg-red-100 text-red-700' },
  not_crossed: { label: 'Sin cruzar', className: 'bg-gray-100 text-gray-600' },
}

export const PHOTO_STATUS = {
  pending: { label: 'Sin foto', className: 'bg-gray-100 text-gray-600' },
  uploaded: { label: 'Foto por validar', className: 'bg-yellow-100 text-yellow-700' },
  approved: { label: 'Foto aprobada', className: 'bg-green-100 text-green-700' },
  rejected: { label: 'Foto rechazada', className: 'bg-red-100 text-red-700' },
}

// Edad cumplida a hoy, a partir de 'YYYY-MM-DD' — se parte el texto en vez de
// usar new Date(birthDate) para no correr la fecha un día por huso horario.
export function ageFrom(birthDate, today = new Date()) {
  if (!birthDate) return null
  const [year, month, day] = String(birthDate).slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return null
  let age = today.getFullYear() - year
  const beforeBirthday = today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)
  if (beforeBirthday) age--
  return age >= 0 ? age : null
}

export function formatBirthDate(birthDate) {
  if (!birthDate) return null
  const [year, month, day] = String(birthDate).slice(0, 10).split('-')
  return year && month && day ? `${day}/${month}/${year}` : null
}

// Qué es esta persona en la campaña, en orden de jerarquía. Un Líder que solo
// es afiliado de sí mismo no se muestra además como "Afiliado" — sería ruido.
export function rolesOf(detail) {
  const roles = []
  if (detail.coordinator) roles.push('Coordinador')
  if (detail.leader) roles.push('Líder')
  if (detail.affiliate && !(detail.leader && detail.affiliate.isSelf)) roles.push('Afiliado')
  return roles
}

export function percent(part, total) {
  return total > 0 ? Math.round((part / total) * 100) : 0
}

export function personName(person) {
  if (!person) return ''
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
}

// "Digitado por Ana Pérez · como líder": quién del equipo de digitadores lo
// subió (null si lo subió el Admin, por carga o manual).
export function enteredByText(enteredBy) {
  if (!enteredBy?.name) return null
  const as = enteredBy.as && enteredBy.as !== 'Afiliado' ? ` · como ${enteredBy.as.toLocaleLowerCase('es')}` : ''
  return `Digitado por ${titleCaseName(enteredBy.name)}${as}`
}

// Filtro de las listas en cascada (líderes del coordinador, afiliados del
// líder): por nombre o cédula, sin importar tildes ni mayúsculas.
function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

export function matchesSearch(item, search) {
  const q = normalize(search.trim())
  if (!q) return true
  return normalize(item.name).includes(q) || String(item.cedula).includes(q)
}
