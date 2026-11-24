import { useDeferredValue, useMemo, useState, useRef } from 'react'
import api from '../api/axios.js'
import SubTabs from './SubTabs.jsx'
import PersonLink, { FichaLink } from './PersonLink.jsx'
import { fileTooBig } from '../utils/uploadLimit.js'
import {
  PAGE_SIZE,
  ROLE_NAME,
  coordinatorOptions,
  filterMatches,
  filterMisses,
  inCampaignText,
  indexMatches,
  indexMisses,
  leaderOptions,
  pageOf,
  pageText,
} from '../utils/externalCross.js'

const fmt = (n) => Number(n ?? 0).toLocaleString('es-CO')

// Comparar con otra Base de Datos: subes una lista de cédulas de un tercero
// (normalmente una sola columna, con o sin encabezado) y se cruza contra TUS
// propios afiliados — para ver con qué líderes coincide más esa información.
// No se guarda nada: es un cálculo de un solo uso sobre lo que ya hay en EVE.
// El resultado sale en tres pestañas (punto 43 del contexto): «Coinciden», con
// buscador y filtros, donde cada nombre abre la ficha; «Por líder»; y «No
// coinciden», que marca a los que están en la campaña con otro rol. Se busca
// sobre todo el resultado y se pintan 50 por página (ver utils/externalCross.js).
function ExternalCrossPanel() {
  const [file, setFile] = useState(null)
  const [comparing, setComparing] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const fileInputRef = useRef(null)

  const [tab, setTab] = useState('matches')
  const [query, setQuery] = useState('')
  const [coordinator, setCoordinator] = useState('')
  const [leader, setLeader] = useState('')
  const [page, setPage] = useState(0)
  const [missQuery, setMissQuery] = useState('')
  const [onlyInCampaign, setOnlyInCampaign] = useState(false)
  const [missPage, setMissPage] = useState(0)

  // Una vez por resultado (puede ser de cientos de miles): el texto para buscar
  const matchRows = useMemo(() => indexMatches(result?.coincidencias), [result])
  const missRows = useMemo(() => indexMisses(result?.noCoincidencias, result?.enCampana), [result])
  const coordinators = useMemo(() => coordinatorOptions(matchRows), [matchRows])
  const leaders = useMemo(() => leaderOptions(matchRows, coordinator), [matchRows, coordinator])
  // El buscador no frena lo que se escribe aunque la lista sea enorme
  const deferredQuery = useDeferredValue(query)
  const deferredMissQuery = useDeferredValue(missQuery)
  const filteredMatches = useMemo(
    () => filterMatches(matchRows, { query: deferredQuery, coordinator, leader }),
    [matchRows, deferredQuery, coordinator, leader],
  )
  const filteredMisses = useMemo(
    () => filterMisses(missRows, { query: deferredMissQuery, onlyInCampaign }),
    [missRows, deferredMissQuery, onlyInCampaign],
  )
  const matchPage = pageOf(filteredMatches, page)
  const missPageData = pageOf(filteredMisses, missPage)
  const inCampaignCount = result?.enCampana?.length ?? 0
  const leaderName = leaders.find((l) => l.cedula === leader)?.nombre ?? result?.ranking.find((r) => r.leaderCedula === leader)?.leaderNombre

  function resetView() {
    setTab('matches')
    setQuery('')
    setCoordinator('')
    setLeader('')
    setPage(0)
    setMissQuery('')
    setOnlyInCampaign(false)
    setMissPage(0)
  }

  // «Ver su gente ›» de la pestaña Por líder
  function showLeader(leaderCedula) {
    setTab('matches')
    setQuery('')
    setCoordinator('')
    setLeader(leaderCedula)
    setPage(0)
  }

  function handleFileSelect(e) {
    const selected = e.target.files[0] ?? null
    const tooBig = fileTooBig(selected)
    setFile(tooBig ? null : selected)
    setResult(null)
    setError(tooBig)
    if (tooBig && fileInputRef.current) fileInputRef.current.value = ''
  }

  async function handleCompare() {
    if (!file) return
    setComparing(true)
    setResult(null)
    setError('')

    const formData = new FormData()
    formData.append('file', file)

    try {
      const response = await api.post('/external-cross', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setResult(response.data)
      resetView()
    } catch (err) {
      setError(err.response?.data?.message || 'Error al comparar el archivo')
    } finally {
      setComparing(false)
    }
  }

  function handleReset() {
    setFile(null)
    setResult(null)
    setError('')
    resetView()
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function buildGroups() {
    const coincidenciasRows = result.coincidencias.map((m, index) => ({
      '#': index + 1,
      Cédula: m.cedula,
      Nombre: m.nombre,
      'CC Líder': m.leaderCedula,
      'Nombre Líder': m.leaderNombre,
      'CC Coordinador': m.coordinatorCedula,
      'Nombre Coordinador': m.coordinatorNombre,
    }))

    const rankingRows = result.ranking.map((r, index) => ({
      '#': index + 1,
      'Nombre Líder': r.leaderNombre,
      'CC Líder': r.leaderCedula,
      'Nombre Coordinador': r.coordinatorNombre,
      Coincidencias: r.coincidencias,
      'Total de sus afiliados': r.totalAfiliados,
      '% de coincidencia': `${r.porcentaje}%`,
    }))

    const noCoincidenciasRows = missRows.map((m, index) => ({
      '#': index + 1,
      Cédula: m.cedula,
      'En tu campaña como': m.inCampaign ? ROLE_NAME[m.inCampaign.rol] : '',
      Nombre: m.inCampaign?.nombre ?? '',
    }))

    return [
      { sheetName: 'Coincidencias', sectionTitle: `Coincidencias — ${result.totalCoincidencias} de ${result.totalExterno} cédulas`, rows: coincidenciasRows },
      { sheetName: 'Por Líder', sectionTitle: 'Ranking de coincidencias por Líder', rows: rankingRows },
      { sheetName: 'No encontrados', sectionTitle: `Cédulas de la lista que no coinciden con ningún afiliado — ${result.totalNoCoincidencias}`, rows: noCoincidenciasRows },
    ]
  }

  // Lo que dice la lista de «Coinciden» cuando no hay nadie que mostrar
  function emptyMatches() {
    if (query.trim()) return `Nadie con «${query.trim()}» entre los que coinciden.`
    if (result.totalCoincidencias === 0) return 'Ninguna cédula de la lista es afiliado tuyo.'
    return 'Nadie con esos filtros.'
  }

  async function handleDownloadExcel() {
    const { exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportGroupedToExcel(buildGroups(), `comparar_base_externa_${todayStamp()}.xlsx`)
  }

  async function handleDownloadPdf() {
    const { exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportGroupedToPdf('Comparar con otra Base de Datos', buildGroups(), `comparar_base_externa_${todayStamp()}.pdf`)
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Comparar con otra Base de Datos</p>
      <p className="text-xs text-gray-500 mb-3">
        Sube un Excel con una lista de cédulas de un tercero (normalmente una sola columna, con o sin encabezado —
        no importa) y se cruza contra tus propios afiliados: ves quiénes coinciden, con qué Líderes, y abres la ficha de cada uno.
      </p>

      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleFileSelect}
        disabled={comparing}
        className="text-sm text-gray-600 mb-3"
      />

      <div className="flex gap-2 mb-3">
        <button
          onClick={handleCompare}
          disabled={!file || comparing}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {comparing ? 'Comparando...' : 'Comparar'}
        </button>
        {(file || result) && (
          <button
            onClick={handleReset}
            disabled={comparing}
            className="text-gray-500 text-sm px-4 py-2 rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-50"
          >
            Limpiar
          </button>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded p-3 mb-3 text-sm text-red-700">{error}</div>
      )}

      {result && (
        <div className="mt-2">
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="bg-gray-50 rounded p-3 text-center">
              <p className="text-2xl font-bold text-gray-800">{fmt(result.totalExterno)}</p>
              <p className="text-xs text-gray-500">Cédulas en la lista</p>
            </div>
            <div className="bg-green-50 rounded p-3 text-center">
              <p className="text-2xl font-bold text-green-700">{fmt(result.totalCoincidencias)}</p>
              <p className="text-xs text-gray-500">Coinciden con un afiliado</p>
            </div>
            <div className="bg-gray-50 rounded p-3 text-center">
              <p className="text-2xl font-bold text-gray-600">{fmt(result.totalNoCoincidencias)}</p>
              <p className="text-xs text-gray-500">No coinciden</p>
            </div>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-2">
            <SubTabs
              tabs={[
                { id: 'matches', label: `Coinciden · ${fmt(result.totalCoincidencias)}` },
                { id: 'leaders', label: `Por líder · ${fmt(result.ranking.length)}` },
                { id: 'misses', label: `No coinciden · ${fmt(result.totalNoCoincidencias)}` },
              ]}
              active={tab}
              onSelect={setTab}
            />
            <div className="flex gap-2 mb-4">
              <button
                onClick={handleDownloadExcel}
                className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700"
              >
                Ver Excel
              </button>
              <button
                onClick={handleDownloadPdf}
                className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800"
              >
                Ver PDF
              </button>
            </div>
          </div>

          {tab === 'matches' && (
            <div>
              <div className="flex flex-wrap gap-3 items-end mb-3">
                <label className="flex-1 min-w-[14rem] text-xs text-gray-500">
                  Buscar por nombre o cédula
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value)
                      setPage(0)
                    }}
                    placeholder="Ej.: ROJAS o 1098765432"
                    className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </label>
                <label className="w-full sm:w-56 text-xs text-gray-500">
                  Coordinador
                  <select
                    value={coordinator}
                    onChange={(e) => {
                      setCoordinator(e.target.value)
                      setLeader('')
                      setPage(0)
                    }}
                    className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                  >
                    <option value="">Todos</option>
                    {coordinators.map((c) => (
                      <option key={c.cedula} value={c.cedula}>
                        {c.nombre || c.cedula}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="w-full sm:w-56 text-xs text-gray-500">
                  Líder
                  <select
                    value={leader}
                    onChange={(e) => {
                      setLeader(e.target.value)
                      setPage(0)
                    }}
                    className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                  >
                    <option value="">Todos</option>
                    {leaders.map((l) => (
                      <option key={l.cedula} value={l.cedula}>
                        {l.nombre || l.cedula}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {leader && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 mb-2">
                  <span>
                    Solo la gente de <b>{leaderName || leader}</b>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLeader('')
                      setPage(0)
                    }}
                    className="text-sm text-purple-700 border border-purple-200 bg-purple-50 rounded-full px-3 py-1 hover:bg-purple-100"
                  >
                    Ver a todos
                  </button>
                </div>
              )}

              <p className="text-xs text-gray-500 mb-2">Toca un nombre para abrir su ficha. Al cerrarla sigues aquí, con tu búsqueda.</p>

              {/* En el celular, tarjetas; en el computador, la tabla */}
              <ul className="sm:hidden border border-gray-200 rounded divide-y divide-gray-100 mb-2">
                {matchPage.items.map((m) => (
                  <li key={m.cedula} className="px-3 py-2.5 text-sm">
                    <PersonLink cedula={m.cedula} className="font-medium">
                      {m.nombre || m.cedula}
                    </PersonLink>
                    <p className="text-gray-500 tabular-nums">CC {m.cedula}</p>
                    <p className="text-gray-600">
                      Líder <PersonLink cedula={m.leaderCedula}>{m.leaderNombre || m.leaderCedula}</PersonLink>
                      {m.coordinatorCedula && (
                        <>
                          {' · Coord. '}
                          <PersonLink cedula={m.coordinatorCedula}>{m.coordinatorNombre || m.coordinatorCedula}</PersonLink>
                        </>
                      )}
                    </p>
                  </li>
                ))}
                {matchPage.total === 0 && <li className="px-3 py-4 text-center text-sm text-gray-400">{emptyMatches()}</li>}
              </ul>
              <div className="hidden sm:block overflow-x-auto border border-gray-200 rounded mb-2">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-gray-600">Nombre</th>
                      <th className="text-left px-3 py-2 font-medium text-gray-600">Cédula</th>
                      <th className="text-left px-3 py-2 font-medium text-gray-600">Líder</th>
                      <th className="text-left px-3 py-2 font-medium text-gray-600">Coordinador</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matchPage.items.map((m) => (
                      <tr key={m.cedula} className="border-t border-gray-100">
                        <td className="px-3 py-2">
                          <PersonLink cedula={m.cedula} className="font-medium">
                            {m.nombre || m.cedula}
                          </PersonLink>
                        </td>
                        <td className="px-3 py-2 text-gray-600 tabular-nums">{m.cedula}</td>
                        <td className="px-3 py-2">
                          <PersonLink cedula={m.leaderCedula}>{m.leaderNombre || m.leaderCedula}</PersonLink>
                        </td>
                        <td className="px-3 py-2">
                          <PersonLink cedula={m.coordinatorCedula}>{m.coordinatorNombre}</PersonLink>
                        </td>
                      </tr>
                    ))}
                    {matchPage.total === 0 && (
                      <tr>
                        <td colSpan={4} className="px-3 py-4 text-center text-gray-400">
                          {emptyMatches()}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <Pager data={matchPage} onPage={setPage} />
            </div>
          )}

          {tab === 'leaders' && (
            <div>
              <p className="text-xs text-gray-500 mb-2">
                Cuántos de los afiliados de cada líder están en la lista. «Ver su gente» te lleva a la lista de ese líder.
              </p>
              <div className="max-h-[32rem] overflow-auto border border-gray-200 rounded">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-gray-600">Líder</th>
                      <th className="text-left px-3 py-2 font-medium text-gray-600">Coordinador</th>
                      <th className="text-right px-3 py-2 font-medium text-gray-600">Coincidencias</th>
                      <th className="text-right px-3 py-2 font-medium text-gray-600">De sus afiliados</th>
                      <th className="text-right px-3 py-2 font-medium text-gray-600">%</th>
                      <th className="px-3 py-2">
                        <span className="sr-only">Ver su gente</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.ranking.map((r) => (
                      <tr key={r.leaderCedula} className="border-t border-gray-100">
                        <td className="px-3 py-2 text-gray-700">
                          <PersonLink cedula={r.leaderCedula}>{r.leaderNombre || r.leaderCedula}</PersonLink>
                        </td>
                        <td className="px-3 py-2 text-gray-500">
                          <PersonLink cedula={r.coordinatorCedula}>{r.coordinatorNombre}</PersonLink>
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-gray-800">{fmt(r.coincidencias)}</td>
                        <td className="px-3 py-2 text-right text-gray-500">{fmt(r.totalAfiliados)}</td>
                        <td className="px-3 py-2 text-right text-gray-500">{r.porcentaje}%</td>
                        <td className="px-3 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => showLeader(r.leaderCedula)}
                            aria-label={`Ver la gente de ${r.leaderNombre || r.leaderCedula}`}
                            className="whitespace-nowrap text-sm text-purple-700 border border-purple-200 bg-purple-50 rounded-full px-3 py-1 hover:bg-purple-100"
                          >
                            Ver su gente ›
                          </button>
                        </td>
                      </tr>
                    ))}
                    {result.ranking.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-3 py-4 text-center text-gray-400">
                          Ningún líder tiene afiliados en esa lista
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'misses' && (
            <div>
              <div className="flex flex-wrap gap-3 items-end mb-3">
                <label className="flex-1 min-w-[14rem] text-xs text-gray-500">
                  Buscar por nombre o cédula
                  <input
                    type="search"
                    value={missQuery}
                    onChange={(e) => {
                      setMissQuery(e.target.value)
                      setMissPage(0)
                    }}
                    placeholder="Ej.: 79856321"
                    className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </label>
                <div role="group" aria-label="Cuáles ver" className="flex flex-wrap gap-2">
                  {[
                    [false, `Todas · ${fmt(result.totalNoCoincidencias)}`],
                    [true, `En tu campaña con otro rol · ${fmt(inCampaignCount)}`],
                  ].map(([value, label]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={onlyInCampaign === value}
                      disabled={value && inCampaignCount === 0}
                      onClick={() => {
                        setOnlyInCampaign(value)
                        setMissPage(0)
                      }}
                      className={`text-sm px-3 py-2 rounded-full border disabled:opacity-40 disabled:cursor-not-allowed ${
                        onlyInCampaign === value ? 'bg-gray-800 border-gray-800 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-gray-500 mb-2">
                {inCampaignCount > 0
                  ? `No son afiliados tuyos. De estas, ${fmt(inCampaignCount)} ${inCampaignCount === 1 ? 'está' : 'están'} en tu campaña con otro rol: toca «Ver ficha» para abrirla.`
                  : 'No son afiliados tuyos, y ninguna está en tu campaña con otro rol.'}
              </p>
              <ul className="border border-gray-200 rounded divide-y divide-gray-100 mb-2">
                {missPageData.items.map((m) => (
                  <li key={m.cedula} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
                    <span className="tabular-nums text-gray-800 min-w-[7.5rem]">{m.cedula}</span>
                    {m.inCampaign ? (
                      <>
                        <span className="text-gray-700">
                          {inCampaignText(m.inCampaign.rol)}
                          {m.inCampaign.nombre && ` · ${m.inCampaign.nombre}`}
                        </span>
                        <FichaLink cedula={m.cedula} className="text-sm">
                          Ver ficha ›
                        </FichaLink>
                      </>
                    ) : (
                      <span className="text-gray-500">No está en tu campaña</span>
                    )}
                  </li>
                ))}
                {missPageData.total === 0 && (
                  <li className="px-3 py-4 text-center text-sm text-gray-400">
                    {missQuery.trim() ? `Ninguna con «${missQuery.trim()}».` : 'Todas las cédulas de la lista coinciden con un afiliado.'}
                  </li>
                )}
              </ul>
              <Pager data={missPageData} onPage={setMissPage} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// «1–50 de 1.240» con Anterior y Siguiente (solo si hay más de una página)
function Pager({ data, onPage }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500">
      <span aria-live="polite">{pageText(data)}</span>
      {data.total > PAGE_SIZE && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onPage(data.page - 1)}
            disabled={data.page === 0}
            className="px-3 py-1.5 rounded border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ‹ Anterior
          </button>
          <button
            type="button"
            onClick={() => onPage(data.page + 1)}
            disabled={data.page >= data.pages - 1}
            className="px-3 py-1.5 rounded border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Siguiente ›
          </button>
        </div>
      )}
    </div>
  )
}

export default ExternalCrossPanel
