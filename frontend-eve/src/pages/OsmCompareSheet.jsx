import { useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { Badge, primaryButton, secondaryButton } from './transportUi.jsx'
import { titleCaseName } from '../utils/homeSummary.js'
import { exportToExcel, todayStamp } from '../utils/reportUtils.js'
import { metersText, walkText } from '../utils/walkDistance.js'
import { compareRow, diffText, excelRows, makePacer, OSM_GAP_MS, OSM_MAX, OSM_PRECISION_TEXT, summarize } from '../utils/osmCompare.js'

// BORRADOR (docs/contexto.md, punto 45): compara la distancia a pie de Google con la de
// OpenStreetMap para los afiliados ya medidos. Corre en este navegador, de a una consulta por
// segundo (lo piden las reglas de OpenStreetMap). No guarda nada ni gasta Google.

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const MEASURED = ['needs', 'ok']

// Los afiliados ya medidos con Google (hasta OSM_MAX), de a 100
async function loadMeasured(scope, threshold) {
  const rows = []
  for (const state of MEASURED) {
    for (let page = 1; rows.length < OSM_MAX; page++) {
      const r = await api.get('/transport/walk/report', { params: { coordinators: scope || undefined, threshold, state, page } })
      rows.push(...r.data.rows.filter((x) => x.home && x.placePoint && x.walkMeters))
      if (page * r.data.pageSize >= r.data.total) break
    }
  }
  return rows.slice(0, OSM_MAX)
}

function SummaryCard({ title, children }) {
  return (
    <div className="space-y-1 rounded-card-sm border border-hairline p-3">
      <b className="block text-[14px]">{title}</b>
      <div className="space-y-0.5 text-[13px] text-ink-2">{children}</div>
    </div>
  )
}

function Summary({ results, threshold }) {
  const s = summarize(results, threshold)
  const sign = (v) => (v > 0 ? `${n(v)} m más` : v < 0 ? `${n(-v)} m menos` : 'lo mismo')
  return (
    <div className="grid gap-2 md:grid-cols-3">
      <SummaryCard title="El camino a pie, con los mismos puntos">
        {s.same.count === 0 ? (
          <p>Todavía nada.</p>
        ) : (
          <>
            <p>
              OpenStreetMap da en promedio <b className="text-ink">{sign(s.same.avgDiff)}</b> que Google (±{n(s.same.avgAbs)} m,{' '}
              {s.same.avgPct} %).
            </p>
            {s.same.biggest && (
              <p>
                La mayor diferencia: {n(s.same.biggest.diff)} m ({titleCaseName(s.same.biggest.row.name)}).
              </p>
            )}
            <p>
              Con el límite de {metersText(threshold)}, cambian de decisión <b className="text-ink">{n(s.same.changes)}</b> de{' '}
              {n(s.same.count)}.
            </p>
          </>
        )}
      </SummaryCard>
      <SummaryCard title="La casa">
        <p>
          OpenStreetMap encontró la casa exacta en <b className="text-ink">{n(s.houses.exact)}</b>; solo la calle en {n(s.houses.street)};
          solo el barrio o la ciudad en {n(s.houses.barrio + s.houses.city)}; no la encontró en {n(s.houses.none)}.
        </p>
        {s.houseGap !== null && <p>Las que encontró quedaron en promedio a {n(s.houseGap)} m de donde las puso Google.</p>}
      </SummaryCard>
      <SummaryCard title="Todo con OpenStreetMap">
        {s.full.count === 0 ? (
          <p>Todavía nada.</p>
        ) : (
          <>
            <p>
              Se pudo medir {n(s.full.count)}: en promedio ±{n(s.full.avgAbs)} m frente a Google.
            </p>
            <p>
              Cambian de decisión <b className="text-ink">{n(s.full.changes)}</b> de {n(s.full.count)}.
            </p>
          </>
        )}
      </SummaryCard>
    </div>
  )
}

function changed(r, threshold) {
  if (!r.same) return false
  return r.row.walkMeters > threshold !== r.same.meters > threshold
}

export default function OsmCompareSheet({ scope, scopeText, threshold, onClose }) {
  const [phase, setPhase] = useState('intro')
  const [rows, setRows] = useState(null)
  const [results, setResults] = useState([])
  const [problem, setProblem] = useState('')
  const stop = useRef(false)

  useEffect(() => {
    let alive = true
    loadMeasured(scope, threshold)
      .then((list) => alive && setRows(list))
      .catch(() => alive && setProblem('No se pudo cargar la lista de afiliados medidos.'))
    return () => {
      alive = false
      stop.current = true
    }
  }, [scope, threshold])

  async function start() {
    stop.current = false
    setResults([])
    setProblem('')
    setPhase('running')
    const pace = makePacer(OSM_GAP_MS)
    const fetchFn = (url, options) => fetch(url, options)
    let failedInARow = 0
    for (const row of rows) {
      if (stop.current) break
      const r = await compareRow(row, { fetchFn, pace })
      if (stop.current) break
      setResults((list) => [...list, r])
      failedInARow = r.error ? failedInARow + 1 : 0
      if (failedInARow >= 3) {
        setProblem('OpenStreetMap no está respondiendo (o pidió esperar). Lo comparado hasta aquí sirve; prueba de nuevo más tarde.')
        break
      }
    }
    setPhase('done')
  }

  function download() {
    exportToExcel(excelRows(results, threshold), 'Comparativa', `Google vs OpenStreetMap ${todayStamp()}.xlsx`)
  }

  const total = rows?.length ?? 0
  const minutes = Math.max(1, Math.round((total * 3 * OSM_GAP_MS) / 60000))
  const pct = total ? Math.round((results.length / total) * 100) : 0

  return (
    <Sheet title="Comparar con OpenStreetMap" subtitle={`Borrador · ${scopeText}`} onClose={onClose} xwide>
      <div className="space-y-4">
        {phase === 'intro' && (
          <>
            <ul className="list-disc space-y-1 pl-5 text-[14px] text-ink-2">
              <li>
                Toma los afiliados que ya se midieron con Google (hasta {n(OSM_MAX)}) y le pregunta lo mismo a OpenStreetMap, que es gratis.
              </li>
              <li>
                Compara tres cosas: el camino a pie con <b>los mismos puntos</b> (la misma casa y el mismo puesto), dónde pone OpenStreetMap
                <b> la casa</b>, y el camino <b>todo con OpenStreetMap</b>.
              </li>
              <li>No cambia las distancias guardadas ni gasta Google. Las direcciones salen a OpenStreetMap, como hoy salen a Google.</li>
              <li>OpenStreetMap pide máximo una consulta por segundo: no cierres esta ventana mientras compara.</li>
            </ul>
            {problem && <p className="text-[14px] text-bad">{problem}</p>}
            {rows && total === 0 && (
              <p className="text-[14px] text-ink-2">
                Todavía no hay afiliados medidos con Google en esta selección: primero toca «Calcular».
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {rows && total > 0 && <span className="text-[13px] text-ink-2">Tarda unos {n(minutes)} min.</span>}
              <button type="button" onClick={onClose} className={secondaryButton}>
                Cancelar
              </button>
              <button type="button" onClick={start} disabled={!rows || total === 0} className={primaryButton}>
                {!rows ? 'Cargando…' : `Empezar · ${n(total)} afiliados`}
              </button>
            </div>
          </>
        )}

        {phase !== 'intro' && (
          <>
            <section aria-label="Avance" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
                <b>{phase === 'running' ? 'Comparando…' : 'Listo'}</b>
                <span>
                  {n(results.length)} de {n(total)}
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={results.length}
                className="h-2 overflow-hidden rounded-full bg-accent/15"
              >
                <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
              </div>
              {problem && (
                <p className="rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[14px] text-amber-900">{problem}</p>
              )}
            </section>

            <Summary results={results} threshold={threshold} />

            {results.length > 0 && (
              <>
                <div className="hidden max-h-[45vh] overflow-auto rounded-card-sm border border-hairline md:block">
                  <table className="w-full min-w-[900px] text-[13px]">
                    <thead className="sticky top-0">
                      <tr className="bg-field text-left text-[12px] font-semibold text-ink-2">
                        <th className="px-3 py-2">Afiliado</th>
                        <th className="whitespace-nowrap px-3 py-2 text-right">Google a pie</th>
                        <th className="whitespace-nowrap px-3 py-2 text-right">OSM, mismos puntos</th>
                        <th className="px-3 py-2">Casa en OSM</th>
                        <th className="whitespace-nowrap px-3 py-2 text-right">Todo OSM</th>
                        <th className="px-3 py-2">
                          <span className="sr-only">Cambia</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((r) => (
                        <tr key={r.row.cedula} className="border-t border-hairline align-top">
                          <td className="px-3 py-2">
                            <b className="block">{titleCaseName(r.row.name)}</b>
                            <span className="text-[12px] text-ink-2">{r.row.address}</span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right">{walkText(r.row.walkMeters, r.row.walkSeconds)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right">
                            {r.same ? metersText(r.same.meters) : '—'}
                            <span className="block text-[12px] text-ink-2">{diffText(r.same?.meters, r.row.walkMeters)}</span>
                          </td>
                          <td className="px-3 py-2 text-ink-2">
                            {OSM_PRECISION_TEXT[r.house.precision ?? 'none']}
                            {r.house.gap !== null && <span className="block text-[12px]">a {metersText(r.house.gap)} de Google</span>}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right">{r.full ? metersText(r.full.meters) : '—'}</td>
                          <td className="px-3 py-2">{changed(r, threshold) && <Badge tone="warn">Cambia</Badge>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="max-h-[45vh] divide-y divide-hairline overflow-auto md:hidden">
                  {results.map((r) => (
                    <li key={r.row.cedula} className="space-y-0.5 py-2.5 text-[13px]">
                      <div className="flex items-start justify-between gap-2">
                        <b>{titleCaseName(r.row.name)}</b>
                        {changed(r, threshold) && <Badge tone="warn">Cambia</Badge>}
                      </div>
                      <p>
                        Google {metersText(r.row.walkMeters)} · OSM {r.same ? metersText(r.same.meters) : '—'}
                        {r.same && <span className="text-ink-2"> · {diffText(r.same.meters, r.row.walkMeters)}</span>}
                      </p>
                      <p className="text-ink-2">
                        Casa en OSM: {OSM_PRECISION_TEXT[r.house.precision ?? 'none'].toLowerCase()}
                        {r.house.gap !== null && ` · a ${metersText(r.house.gap)} de Google`}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              {phase === 'running' ? (
                <button type="button" onClick={() => (stop.current = true)} className={secondaryButton}>
                  Detener
                </button>
              ) : (
                <>
                  <button type="button" onClick={onClose} className={secondaryButton}>
                    Cerrar
                  </button>
                  <button type="button" onClick={download} disabled={results.length === 0} className={primaryButton}>
                    Descargar Excel
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}
