import { rangeLabel } from './notebook.js'

// Los filtros de las listas de la libreta (Notas y Reuniones), iguales en «Mi
// libreta» del Visor y en la «Libreta del Visor» del Admin: las llaves de la
// dirección (useQueryFilters), lo que se manda al servidor y los filtros puestos
// (con ✕). Los campos están en pages/NotebookListFilters.jsx.

export const NOTE_KEYS = ['estado', 'sobre', 'de', 'dn', 'anotada', 'desde', 'hasta', 'orden', 'vista']
export const MEETING_KEYS = ['cuando', 'con', 'cn', 'asistencia', 'fotos', 'lugar', 'rdesde', 'rhasta']

const ROLE_PLURAL = { coordinator: 'coordinadores', leader: 'líderes', affiliate: 'afiliados', loose: 'notas sueltas' }
const WHEN_LABEL = { today: 'Anotadas hoy', week: 'Últimos 7 días', month: 'Este mes' }

const clean = (params) => Object.fromEntries(Object.entries(params).filter(([, v]) => v))

// Lo que se manda al servidor
export const noteParams = (f, search) =>
  clean({
    search: search.trim(),
    state: f.estado,
    role: f.sobre,
    coordinator: f.de,
    when: f.anotada,
    from: f.anotada === 'range' ? f.desde : '',
    to: f.anotada === 'range' ? f.hasta : '',
    order: f.orden,
  })

// Los filtros puestos (con ✕), sin contar el botón de recordatorio
export const noteActive = (f, setF) =>
  [
    f.sobre && { key: 'sobre', label: `Sobre ${ROLE_PLURAL[f.sobre] ?? f.sobre}`, onRemove: () => setF({ sobre: '' }) },
    f.de && { key: 'de', label: `La gente de ${f.dn || f.de}`, onRemove: () => setF({ de: '', dn: '' }) },
    f.anotada && {
      key: 'anotada',
      label: f.anotada === 'range' ? rangeLabel(f.desde, f.hasta) || 'Desde… hasta…' : WHEN_LABEL[f.anotada],
      onRemove: () => setF({ anotada: '', desde: '', hasta: '' }),
    },
    f.orden === 'remind' && { key: 'orden', label: 'Por fecha de recordar', onRemove: () => setF({ orden: '' }) },
  ].filter(Boolean)

export const clearNotes = (setF) => setF({ estado: '', sobre: '', de: '', dn: '', anotada: '', desde: '', hasta: '', orden: '' })

export const meetingParams = (f, search) =>
  clean({
    search: search.trim(),
    when: f.cuando,
    coordinator: f.con,
    attendance: f.asistencia,
    photos: f.fotos,
    place: f.lugar,
    from: f.rdesde,
    to: f.rhasta,
  })

export const meetingActive = (f, setF) =>
  [
    f.con && { key: 'con', label: `Con ${f.cn || f.con}`, onRemove: () => setF({ con: '', cn: '' }) },
    f.asistencia && { key: 'asistencia', label: 'Asistencia baja', onRemove: () => setF({ asistencia: '' }) },
    f.fotos && { key: 'fotos', label: f.fotos === 'with' ? 'Con fotos' : 'Sin fotos', onRemove: () => setF({ fotos: '' }) },
    f.lugar && { key: 'lugar', label: `En ${f.lugar}`, onRemove: () => setF({ lugar: '' }) },
    (f.rdesde || f.rhasta) && { key: 'rango', label: rangeLabel(f.rdesde, f.rhasta), onRemove: () => setF({ rdesde: '', rhasta: '' }) },
  ].filter(Boolean)

export const clearMeetings = (setF) => setF({ cuando: '', con: '', cn: '', asistencia: '', fotos: '', lugar: '', rdesde: '', rhasta: '' })
