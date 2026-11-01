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
export function hydrateAffiliates(reportData, leaders) {
  const leaderByCedula = new Map(leaders.map((l) => [l.personCedula, l]))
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
    const affiliate = {}
    const person = {}
    fields.forEach((f, i) => {
      if (f.person) person[f.key] = value(f, row[i])
      else affiliate[f.key] = value(f, row[i])
    })
    person.cedula = affiliate.personCedula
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
export const reportDataPath = (fresh) => (fresh ? `${REPORT_DATA_PATH}&fresh=1` : REPORT_DATA_PATH)

export async function getReportAffiliates(api, { fresh = false } = {}) {
  const [reportRes, leadersRes] = await Promise.all([api.get(reportDataPath(fresh)), api.get('/leaders')])
  const cached = hydrated.get(reportRes.data)
  if (cached && cached.leaders === leadersRes.data) return { data: cached.affiliates }
  const affiliates = hydrateAffiliates(reportRes.data, leadersRes.data)
  hydrated.set(reportRes.data, { leaders: leadersRes.data, affiliates })
  return { data: affiliates }
}
