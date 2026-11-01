// "Excel completo" de una campaña, armado EN EL NAVEGADOR desde el archivo de
// un respaldo (el mismo .gz que se descarga): una hoja por cada cosa que
// guarda la campaña (coordinadores, líderes, afiliados, llamadas, notas de
// pedagogía…), con encabezados en español y, junto a cada cédula, el nombre
// de esa persona. Es para leer; para volver a cargar los datos en EVE se usa
// "Restaurar" con el archivo del respaldo. Se arma aquí y no en el servidor
// porque con decenas de miles de filas el servidor se quedaría ocupado.
// Formato del archivo: ver backend-eve/src/backups/backup-format.ts.

// Orden y nombre de cada hoja. Una tabla que no esté aquí (una nueva) sale
// al final con su nombre de siempre.
const SHEETS = [
  ['coordinators', 'Coordinadores'],
  ['leaders', 'Líderes'],
  ['affiliates', 'Afiliados'],
  ['persons', 'Personas'],
  ['groups', 'Grupos'],
  ['users', 'Usuarios'],
  ['call_logs', 'Llamadas'],
  ['pedagogy_notes', 'Notas pedagogía'],
  ['pedagogy_assignments', 'Asignaciones pedagogía'],
  ['affiliate_pedagogy_rounds', 'Rondas afiliados'],
  ['affiliate_pedagogy_assignments', 'Asignaciones rondas'],
  ['affiliate_pedagogy_photos', 'Fotos rondas'],
  ['affiliate_pedagogy_flags', 'Marcados afiliados'],
  ['affiliate_photo_reviews', 'Revisión de fotos'],
  ['affiliate_claim_attempts', 'Intentos de registro'],
  ['system_settings', 'Configuración'],
]

// Nunca salen en el Excel.
const HIDDEN_COLUMNS = new Set(['passwordHash'])

const COLUMN_LABELS = {
  cedula: 'Cédula',
  personCedula: 'Cédula',
  firstName: 'Nombres',
  lastName: 'Apellidos',
  phone: 'Teléfono',
  phone2: 'Teléfono 2',
  email: 'Correo',
  address: 'Dirección',
  neighborhood: 'Barrio',
  municipality: 'Municipio',
  birthDate: 'Fecha de nacimiento',
  sex: 'Sexo',
  lat: 'Latitud',
  lng: 'Longitud',
  geocodedAt: 'Ubicado en el mapa el',
  geocodedAddress: 'Dirección ubicada',
  code: 'Código',
  name: 'Nombre',
  groupCode: 'Grupo',
  registeredAt: 'Registrado el',
  coordinatorCedula: 'Cédula coordinador',
  leaderCedula: 'Cédula líder',
  reviewStatus: 'Estado revisión',
  pedagogyStatus: 'Estado pedagogía',
  votingPlaceKey: 'Código del puesto',
  votingDepartment: 'Departamento de votación',
  votingMunicipality: 'Municipio de votación',
  votingZone: 'Zona',
  votingLocality: 'Localidad',
  votingPlace: 'Puesto de votación',
  votingAddress: 'Dirección del puesto',
  votingTable: 'Mesa',
  crossStatus: 'Estado del cruce con el censo',
  crossedAt: 'Cruzado el',
  photoPath: 'Foto (ruta)',
  photoStatus: 'Estado de la foto',
  uploadedAt: 'Subida el',
  reviewedAt: 'Revisado el',
  reviewedByCedula: 'Revisó (cédula)',
  pedagogyFlagReason: 'Motivo del marcado',
  pedagogyFlagComment: 'Comentario del marcado',
  pedagogyFlaggedAt: 'Marcado el',
  pedagogyFlaggedByCedula: 'Marcó (cédula)',
  pedagogyFlaggedRoundId: 'Ronda del marcado',
  id: 'ID',
  username: 'Usuario',
  role: 'Rol',
  lastSeenAt: 'Última conexión',
  locationUpdatedAt: 'Ubicación actualizada el',
  result: 'Resultado',
  note: 'Nota',
  callbackAt: 'Volver a llamar el',
  callerCedula: 'Llamó (cédula)',
  calledAt: 'Llamado el',
  status: 'Estado',
  hasPublicity: 'Tiene publicidad',
  addressCorrect: 'Dirección correcta',
  suggestedAddress: 'Dirección sugerida',
  addressCorrectionApplied: 'Corrección de dirección aplicada',
  suggestedNeighborhood: 'Barrio sugerido',
  addressUnknown: 'No vive ahí (sin dirección nueva)',
  addressAtVisit: 'Dirección el día de la visita',
  phoneCorrect: 'Teléfono correcto',
  suggestedPhone: 'Teléfono sugerido',
  phoneCorrectionApplied: 'Corrección de teléfono aplicada',
  phoneUnknown: 'No se sabe el teléfono correcto',
  phoneAtVisit: 'Teléfono el día de la visita',
  notes: 'Notas',
  leaderPhotoPath: 'Foto del líder (ruta)',
  housePhotoPath: 'Foto de la casa (ruta)',
  createdAt: 'Creado el',
  pedagogoCedula: 'Pedagogo (cédula)',
  roundId: 'Ronda',
  affiliateCedula: 'Cédula afiliado',
  decision: 'Decisión',
  reason: 'Motivo',
  comment: 'Comentario',
  flaggedAt: 'Marcado el',
  flaggedByCedula: 'Marcó (cédula)',
  flaggedRoundId: 'Ronda',
  attemptedLeaderCedula: 'Líder con el que intentó (cédula)',
  attemptedAt: 'Intentado el',
  hideNotFoundFromLeaders: 'Ocultar "no encontrados" a los líderes',
  leadersMunicipality: 'Municipio que ven los líderes',
  requireLocation: 'Pedir ubicación',
}

// Columna con el nombre que se agrega justo después de cada cédula.
const NAME_LABELS = {
  personCedula: 'Nombre',
  coordinatorCedula: 'Coordinador',
  leaderCedula: 'Líder',
  reviewedByCedula: 'Revisó',
  pedagogyFlaggedByCedula: 'Marcó',
  callerCedula: 'Llamó',
  pedagogoCedula: 'Pedagogo',
  affiliateCedula: 'Afiliado',
  flaggedByCedula: 'Marcó',
  attemptedLeaderCedula: 'Líder con el que intentó',
}

const ROLE_LABELS = {
  admin: 'Admin',
  supervisor: 'Supervisor',
  viewer: 'Visor',
  coordinator: 'Coordinador',
  leader: 'Líder',
  pedagogo: 'Pedagogo',
  pedagogo_afiliados: 'Pedagogo de Afiliados',
  reviewer: 'Revisor de fotos',
  llamador: 'Llamador',
  digitador: 'Digitador',
  ayudante: 'Ayudante de coordinador',
}

// Fechas en hora de Colombia (en la base están en UTC), legibles.
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/
export function bogotaDateTime(value) {
  if (!TIMESTAMP.test(value)) return value
  const d = new Date(`${value.slice(0, 19)}Z`)
  if (Number.isNaN(d.getTime())) return value
  const local = new Date(d.getTime() - 5 * 3600 * 1000).toISOString()
  return `${local.slice(0, 10)} ${local.slice(11, 16)}`
}

function cell(column, value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Sí' : 'No'
  if (typeof value === 'number') return value
  if (typeof value === 'string') return column === 'role' ? (ROLE_LABELS[value] ?? value) : bogotaDateTime(value)
  return JSON.stringify(value)
}

// Descomprime el .gz del respaldo (el navegador lo hace solo).
export async function backupText(arrayBuffer) {
  const stream = new Blob([arrayBuffer]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}

// Del texto del respaldo, el encabezado y las tablas de UNA campaña.
export function campaignTables(text, campaignId) {
  let header = null
  const tables = new Map()
  let current = null
  let start = 0
  while (start < text.length) {
    let end = text.indexOf('\n', start)
    if (end === -1) end = text.length
    const line = text.slice(start, end)
    start = end + 1
    if (!line) continue
    if (line[0] === '{') {
      if (current) current.rows.push(JSON.parse(line))
      continue
    }
    const obj = JSON.parse(line.slice(1))
    if (obj.header) header = obj.header
    else if (obj.table) {
      current = obj.table.section === campaignId ? { header: obj.table, rows: [] } : null
      if (current) tables.set(obj.table.name, current)
    }
  }
  return { header, tables }
}

// Las hojas, cada una como filas (la primera, los títulos).
export function campaignSheets(tables) {
  const names = new Map()
  for (const p of tables.get('persons')?.rows ?? []) {
    const full = [p.firstName, p.lastName].filter(Boolean).join(' ').trim()
    if (full) names.set(String(p.cedula), full)
  }
  const known = SHEETS.map(([t]) => t)
  const order = [...known.filter((t) => tables.has(t)), ...[...tables.keys()].filter((t) => !known.includes(t))]

  return order.map((table) => {
    const { header, rows } = tables.get(table)
    const columns = header.columns.filter((c) => !HIDDEN_COLUMNS.has(c))
    const withName = (c) => NAME_LABELS[c] && table !== 'persons'
    const titles = []
    for (const c of columns) {
      titles.push(COLUMN_LABELS[c] ?? c)
      if (withName(c)) titles.push(NAME_LABELS[c])
    }
    const body = rows.map((r) => {
      const out = []
      for (const c of columns) {
        out.push(cell(c, r[c]))
        if (withName(c)) out.push(r[c] ? (names.get(String(r[c])) ?? '') : '')
      }
      return out
    })
    const name = (SHEETS.find(([t]) => t === table)?.[1] ?? table).slice(0, 31)
    return { name, rows: [titles, ...body] }
  })
}

// El libro completo: "Resumen" y una hoja por tabla.
export function campaignWorkbook(XLSX, text, campaignId) {
  const { header, tables } = campaignTables(text, campaignId)
  const campaign = header?.campaigns.find((c) => c.id === campaignId)
  if (!header || !campaign) throw new Error('Ese respaldo no trae esa campaña')
  const sheets = campaignSheets(tables)
  const summary = [
    ['Campaña', campaign.name],
    ['Respaldo del', bogotaDateTime(header.createdAt)],
    ['Motivo', header.reason ?? (header.kind === 'auto' ? 'Respaldo automático de la noche' : 'Respaldo hecho a mano')],
    [],
    ['Hoja', 'Filas'],
    ...sheets.map((s) => [s.name, s.rows.length - 1]),
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), 'Resumen')
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows), s.name)
  return { wb, header, campaign }
}
