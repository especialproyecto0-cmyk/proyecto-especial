// Afiliados para Informes y Gráficas, con la MISMA forma que antes daba
// GET /affiliates (a.person.*, a.leader.person.*, a.leader.coordinator.person.*),
// para que la lógica de cada informe — y lo que exporta a Excel — no cambie.
//
// Antes cada informe bajaba GET /affiliates entero (~69 MB con 40 mil
// afiliados, porque el líder y el coordinador completos venían repetidos en
// cada uno). Ahora llega GET /affiliates/report-data: una tabla compacta
// (columnas una vez, filas solo con valores), y el líder/coordinador de cada
// afiliado se toma de las listas de líderes y coordinadores, que se cargan una
// sola vez y se comparten (el mismo objeto para todos sus afiliados).

// { columns: ['personCedula', ..., 'person.firstName', ...], rows: [[...], ...] }
// leaders: GET /leaders (con person y coordinator.person)
// Más liviana (v: 2, ver backend affiliate-report-data.ts › compactReport): los
// textos repetidos llegan una vez en dict[columna] y en cada fila su número;
// las fechas, en milisegundos. Aquí vuelven a ser exactamente lo de antes
// (el texto, y la fecha como "2026-10-14T13:20:05.123Z"), así cada informe
// sale igual.
// Todas las columnas de la tabla completa (backend affiliate-report-data.ts › REPORT_COLUMNS)
const ALL_COLUMNS = [
  'personCedula',
  'leaderCedula',
  'crossStatus',
  'photoStatus',
  'votingDepartment',
  'votingMunicipality',
  'votingZone',
  'votingLocality',
  'votingPlace',
  'votingAddress',
  'votingTable',
  'registeredAt',
  'uploadedAt',
  'reviewedAt',
  'person.firstName',
  'person.lastName',
  'person.phone',
  'person.phone2',
  'person.email',
  'person.address',
  'person.neighborhood',
  'person.municipality',
  'person.sex',
  'person.birthDate',
]

// Con solo las columnas de un grupo de informes (?set=resumen, punto 58): lo que no vino no se
// puede leer sin darse cuenta. En desarrollo y en la QA, leerlo es un error que salta enseguida
// (falta agregarlo al grupo, o ese informe necesita los datos completos); en el servidor montado,
// vale vacío como antes. Va en el prototipo: no cuesta nada por cada afiliado.
function missingGuards(columns, set) {
  const affiliate = {}
  const person = {}
  const got = new Set(columns)
  const guard = (target, column, key) =>
    Object.defineProperty(target, key, {
      get() {
        if (import.meta.env?.DEV) throw new Error(`El informe leyó «${column}», que no viene en los datos «${set}»`)
        return undefined
      },
    })
  for (const column of ALL_COLUMNS) {
    if (got.has(column)) continue
    if (column.startsWith('person.')) guard(person, column, column.slice(7))
    else guard(affiliate, column, column)
  }
  if (!got.has('personCedula')) guard(person, 'personCedula', 'cedula')
  return { affiliate, person }
}

export function hydrateAffiliates(reportData, leaders) {
  const leaderByCedula = new Map(leaders.map((l) => [l.personCedula, l]))
  const guards = reportData.set ? missingGuards(reportData.columns, reportData.set) : null
  const hasCedula = reportData.columns.includes('personCedula')
  const dict = reportData.dict ?? {}
  const time = new Set(reportData.time ?? [])
  const fields = reportData.columns.map((c) => ({
    person: c.startsWith('person.'),
    key: c.startsWith('person.') ? c.slice(7) : c,
    list: dict[c] ?? null,
    time: time.has(c),
  }))
  // Las fechas se repiten mucho (todo un Excel entra con la misma): cada una se convierte una vez
  const iso = new Map()
  const toIso = (ms) => {
    let text = iso.get(ms)
    if (text === undefined) {
      text = new Date(ms).toISOString()
      iso.set(ms, text)
    }
    return text
  }
  const value = (f, v) => (v === null || v === undefined ? null : f.list ? (f.list[v] ?? null) : f.time ? toIso(v) : v)
  return reportData.rows.map((row) => {
    const affiliate = guards ? Object.create(guards.affiliate) : {}
    const person = guards ? Object.create(guards.person) : {}
    fields.forEach((f, i) => {
      if (f.person) person[f.key] = value(f, row[i])
      else affiliate[f.key] = value(f, row[i])
    })
    if (hasCedula || !guards) person.cedula = affiliate.personCedula
    affiliate.person = person
    affiliate.leader = leaderByCedula.get(affiliate.leaderCedula) ?? null
    return affiliate
  })
}

// Mientras la respuesta sea la misma (el caché de api.get la comparte 30 s),
// no se vuelve a armar: saltar entre informes no rehace 40 mil objetos.
const hydrated = new WeakMap()

// Igual que api.get('/affiliates'): resuelve a { data: [afiliados] }.
// Para Informes y Gráficas el servidor puede dar lo armado hasta hace 2 minutos
// (en plena jornada los datos cambian cada segundo); fresh (Exportar): al día.
// ?v=2: la tabla liviana (sin v, el servidor manda la de antes: para una pantalla vieja abierta)
export const REPORT_DATA_PATH = '/affiliates/report-data?v=2'
// Solo las columnas de los informes que cuentan (Totales de la Campaña y Gráficas): ~0,5 MB en vez
// de 6,4 MB con 287 mil afiliados (punto 58, ver backend REPORT_SETS)
export const REPORT_SUMMARY_PATH = `${REPORT_DATA_PATH}&set=resumen`
// Los grupos de columnas que conoce el servidor (backend REPORT_SETS): «resumen» y, para los que cuentan
// por zona, puesto y mesa (Consolidado, Distribución por puesto, Puestos de votación por coordinador),
// «conteos» (punto 68). Ninguno trae nombres, celulares ni direcciones. «cumpleanos» (punto 68): solo lo que
// muestra Cumpleaños y edades (nombre, celular, barrio, sexo y fecha de nacimiento).
export const REPORT_SETS = ['resumen', 'conteos', 'cumpleanos', 'noencontrados']
export const reportDataPath = (fresh, set = null) => {
  const path = REPORT_SETS.includes(set) ? `${REPORT_DATA_PATH}&set=${set}` : REPORT_DATA_PATH
  return fresh ? `${path}&fresh=1` : path
}

export async function getReportAffiliates(api, { fresh = false, set = null } = {}) {
  const [reportRes, leadersRes] = await Promise.all([api.get(reportDataPath(fresh, set)), api.get('/leaders')])
  const cached = hydrated.get(reportRes.data)
  if (cached && cached.leaders === leadersRes.data) return { data: cached.affiliates }
  const affiliates = hydrateAffiliates(reportRes.data, leadersRes.data)
  hydrated.set(reportRes.data, { leaders: leadersRes.data, affiliates })
  return { data: affiliates }
}

// Los listados, solo lo que van a ver (punto 68): los afiliados de unos coordinadores (de a 100 por pedido,
// para que la dirección no crezca) o solo los no encontrados (status: 'not_found'). Siempre al día.
export const SCOPE_PART = 100
export const scopedPath = ({ coordinators = null, status = null, set = null } = {}) =>
  [
    REPORT_DATA_PATH,
    coordinators && `coordinators=${coordinators.map(encodeURIComponent).join(',')}`,
    status && `status=${encodeURIComponent(status)}`,
    REPORT_SETS.includes(set) && `set=${set}`,
  ]
    .filter(Boolean)
    .join('&')

// signal: al salir de la pantalla se cancela, y el servidor no arma lo que ya nadie va a ver (hallazgo n.º 65)
export async function getScopedAffiliates(api, { coordinators = null, status = null, set = null, signal } = {}) {
  const parts = []
  if (coordinators) for (let i = 0; i < coordinators.length; i += SCOPE_PART) parts.push(coordinators.slice(i, i + SCOPE_PART))
  else parts.push(null)
  const [leadersRes, ...reports] = await Promise.all([
    api.get('/leaders', { signal }),
    ...parts.map((part) => api.get(scopedPath({ coordinators: part, status, set }), { signal })),
  ])
  return reports.flatMap((res) => hydrateAffiliates(res.data, leadersRes.data))
}

// Con muchos informes armándose a la vez, el servidor dice que se intente en unos segundos (hallazgo n.º 65)
export const scopedLoadError = (err, fallback) => (err?.response?.status === 409 && err.response.data?.message) || fallback
