// Fotos de una persona en la ficha (GET /lookup/person/:cedula/photos): la
// leyenda de cada una y cómo se agrupan. Funciones puras (la pantalla está en
// pages/PersonPhotos.jsx, el visor en pages/PhotoViewer.jsx).
import { STATUS_LABELS } from './pedagogyUtils.js'
import { PHOTO_STATUS } from './personDetail.js'
import { titleCaseName } from './homeSummary.js'
import { deliveryCaption } from './activities.js'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// "3 oct 2026", en la hora de quien mira.
export function shortDate(value) {
  if (!value) return ''
  const d = new Date(value)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

const join = (parts) => parts.filter(Boolean).join(' · ')

// Una foto de una reunión de la libreta del Visor (GET …/person/:cedula/photos),
// con la forma de las demás fotos de la ficha
export const meetingPhoto = (m) => ({
  key: `meeting-${m.id}`,
  kind: 'meeting',
  url: m.url,
  thumbUrl: m.thumbUrl,
  date: m.startsAt,
  meetingName: m.name,
  place: m.place,
})

// Lo que va debajo de la foto en el visor.
export function photoCaption(p) {
  if (p.kind === 'activity') return deliveryCaption({ activityName: p.activityName, byName: p.pedagogoName, byRole: p.byRole, at: p.date })
  if (p.kind === 'meeting') return join([p.meetingName ? `Reunión «${p.meetingName}»` : 'Reunión', p.place, shortDate(p.date)])
  if (p.kind === 'registry') return join(['Foto de registro', p.pedagogoName && `la tomó ${titleCaseName(p.pedagogoName)} al digitar`, shortDate(p.date)])
  if (p.kind === 'affiliate') return join(['Foto del volante (día importante)', PHOTO_STATUS[p.status]?.label, shortDate(p.date)])
  if (p.kind === 'leaderVisit' || p.kind === 'house') {
    return join([p.kind === 'house' ? 'Casa' : 'Líder', `Visita del ${shortDate(p.date)}`, p.pedagogoName, STATUS_LABELS[p.status]])
  }
  return join([p.roundName ?? 'Ronda', shortDate(p.date), p.pedagogoName])
}

// Lo corto que va debajo de cada miniatura (el grupo ya dice de dónde es).
export function photoShortLabel(p) {
  if (p.kind === 'activity') return join([p.activityName, shortDate(p.date)])
  if (p.kind === 'meeting') return join([p.meetingName, shortDate(p.date)])
  if (p.kind === 'registry') return shortDate(p.date) || 'Al digitar'
  if (p.kind === 'affiliate') return PHOTO_STATUS[p.status]?.label ?? 'Foto'
  if (p.kind === 'leaderVisit' || p.kind === 'house') return join([p.kind === 'house' ? 'Casa' : 'Líder', shortDate(p.date)])
  return join([p.roundName ?? 'Ronda', shortDate(p.date)])
}

const BY_ROLE = { admin: 'Admin', supervisor: 'Supervisor', coordinator: 'Coordinador', digitador: 'Digitador' }

// Debajo del nombre en la ficha: "Foto de la persona · la puso Ana Gómez (Coordinador) · 30 oct 2026",
// o la de registro: "Foto de registro · la tomó Ana Gómez (Coordinador) al digitar · 30 oct 2026"
export function personPhotoCaption(photo) {
  if (!photo) return ''
  if (photo.kind === 'registro') {
    const by = photo.byName ? `la tomó ${titleCaseName(photo.byName)}${BY_ROLE[photo.byRole] ? ` (${BY_ROLE[photo.byRole]})` : ''} al digitar` : ''
    return join(['Foto de registro', by, shortDate(photo.at)])
  }
  const by = photo.byName ? `la puso ${titleCaseName(photo.byName)}${BY_ROLE[photo.byRole] ? ` (${BY_ROLE[photo.byRole]})` : ''}` : ''
  return join(['Foto de la persona', by, shortDate(photo.at)])
}

const GROUPS = [
  { id: 'registry', title: 'Foto de registro (la tomó quien lo digitó)', kinds: ['registry'] },
  { id: 'affiliate', title: 'Foto del volante (día importante)', kinds: ['affiliate'] },
  { id: 'visits', title: 'Visitas de Pedagogía de Líderes', kinds: ['leaderVisit', 'house'] },
  { id: 'rounds', title: 'Rondas de Pedagogía de Afiliados', kinds: ['affiliateRound'] },
  // Las entregas de Actividades (punto 64): quedan aunque ya no sea líder
  { id: 'activities', title: 'Actividades (entregas)', kinds: ['activity'] },
  // Las de las reuniones de la libreta del Visor a las que llegó (Admin y Visor)
  { id: 'meetings', title: 'Reuniones a las que fue', kinds: ['meeting'] },
]

// Los grupos que tienen fotos, cada foto con su posición en la lista completa
// (para abrir el visor en ella y poder pasar a las demás).
export function groupPersonPhotos(photos) {
  const indexed = photos.map((p, index) => ({ ...p, index, caption: photoCaption(p), label: photoShortLabel(p) }))
  return GROUPS.map((g) => ({ id: g.id, title: g.title, items: indexed.filter((p) => g.kinds.includes(p.kind)) })).filter(
    (g) => g.items.length > 0,
  )
}
