import { useRef, useState } from 'react'
import api from '../api/axios.js'
import useIsPhone from '../hooks/useIsPhone.js'
import useShowMore from '../hooks/useShowMore.js'
import { ShowMoreButton } from './ListControls.jsx'
import {
  LIST_MAX,
  cedulaColumns,
  cedulasFromColumn,
  excelSheets,
  filterPeople,
  number,
  pct,
  roleLine,
  scopeLabel,
} from '../utils/listCross.js'

// Super Admin › Cruzar › «Con una lista de cédulas»: sube un Excel con
// cédulas (de otra base, de un evento…) y mira en qué campañas está cada una
// y con qué papel — todas las campañas o las que escojas. La lista se lee
// aquí (para decir cuántas trae antes de cruzar) y se manda solo la lista de
// cédulas; no se guarda nada.
function PlatformListCross({ campaigns }) {
  const phone = useIsPhone()
  const [file, setFile] = useState(null) // { name, rows, columns, column, cedulas, repeated, skipped }
  const [reading, setReading] = useState(false)
  const [fileError, setFileError] = useState('')
  const [some, setSome] = useState(false)
  const [picked, setPicked] = useState(() => new Set())
  const [crossing, setCrossing] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null) // { data, fileName, scope }
  const [dragging, setDragging] = useState(false)
  const input = useRef(null)

  async function read(f) {
    if (!f) return
    setReading(true)
    setFileError('')
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' })
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null })
      const { columns, best } = cedulaColumns(rows)
      if (best === null) {
        setFile(null)
        setFileError('Ese archivo no trae cédulas en la primera hoja.')
        return
      }
      setFile({ name: f.name, rows, columns, ...pickColumn(rows, best) })
    } catch {
      setFile(null)
      setFileError('No se pudo leer ese archivo. Tiene que ser un Excel (.xlsx o .xls) o un .csv.')
    } finally {
      setReading(false)
    }
  }

  const pickColumn = (rows, column) => ({ column, ...cedulasFromColumn(rows, column) })

  async function cross() {
    setCrossing(true)
    setError('')
    const selected = some ? campaigns.filter((c) => picked.has(c.id)).map((c) => c.id) : null
    try {
      const res = await api.post('/platform/compare/list', { cedulas: file.cedulas, ...(selected ? { campaignIds: selected } : {}) })
      setResult({ data: res.data, fileName: file.name, scope: scopeLabel(selected, campaigns) })
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo cruzar. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setCrossing(false)
    }
  }

  if (result) return <ListCrossResult result={result} phone={phone} onBack={() => setResult(null)} />

  const togglePick = (id) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const chosen = some ? campaigns.filter((c) => picked.has(c.id)) : campaigns
  const tooBig = file && file.cedulas.length > LIST_MAX
  const blocker = !file
    ? 'Sube la lista.'
    : tooBig
      ? `La lista tiene ${number(file.cedulas.length)} cédulas; el máximo es ${number(LIST_MAX)}.`
      : chosen.length === 0
        ? 'Marca al menos una campaña.'
        : null

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="text-sm text-gray-600">
        Sube un Excel con cédulas (de otra base, de un evento, de un tercero) y mira en qué campañas está cada una y con qué papel. No se
        guarda nada.
      </p>

      <h3 className="mt-4 mb-2 flex items-center gap-2 text-[15px] font-semibold text-gray-900">
        <Step n={1} />
        La lista
      </h3>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        aria-label="Excel con las cédulas"
        onChange={(e) => {
          read(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {file ? (
        <div className="rounded-lg border border-green-200 bg-green-50 p-3">
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className="text-xl">
              📄
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-gray-900 break-all">{file.name}</p>
              <p className="text-xs text-gray-600">
                {number(file.cedulas.length)} cédula{file.cedulas.length === 1 ? '' : 's'}
                {file.repeated > 0 && ` · ${number(file.repeated)} repetida${file.repeated === 1 ? '' : 's'} (cuentan una vez)`}
                {file.skipped > 0 && ` · ${number(file.skipped)} fila${file.skipped === 1 ? '' : 's'} sin cédula, se saltan`}
              </p>
            </div>
            <button type="button" onClick={() => input.current?.click()} className="shrink-0 text-sm text-purple-700 underline">
              Cambiar
            </button>
          </div>
          {file.columns.length > 1 && (
            <label className="mt-2 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-xs text-gray-600">
              Las cédulas salen de la columna:
              <select
                value={file.column}
                onChange={(e) => setFile({ ...file, ...pickColumn(file.rows, Number(e.target.value)) })}
                className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm text-gray-900"
              >
                {file.columns.map((c) => (
                  <option key={c.index} value={c.index}>
                    {c.label} ({number(c.count)})
                  </option>
                ))}
              </select>
            </label>
          )}
          {tooBig && <p className="mt-2 text-sm text-red-700">{blocker}</p>}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            read(e.dataTransfer.files?.[0])
          }}
          disabled={reading}
          className={`w-full rounded-xl border-2 border-dashed px-4 py-6 text-sm ${
            dragging ? 'border-purple-500 bg-purple-50 text-purple-800' : 'border-gray-300 bg-gray-50 text-gray-600 hover:bg-gray-100'
          }`}
        >
          {reading ? (
            'Leyendo el archivo…'
          ) : (
            <>
              <span className="font-semibold text-purple-700">Elige el Excel</span>
              {phone ? '' : ' o arrástralo aquí'}
              <span className="block text-xs text-gray-500 mt-1">
                Una columna con las cédulas, con o sin encabezado. Si trae más columnas, se busca la de las cédulas.
              </span>
            </>
          )}
        </button>
      )}
      {fileError && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {fileError}
        </p>
      )}

      <h3 className="mt-5 mb-2 flex items-center gap-2 text-[15px] font-semibold text-gray-900">
        <Step n={2} />
        ¿Contra qué campañas?
      </h3>
      <div role="radiogroup" aria-label="Contra qué campañas" className="grid gap-2 sm:grid-cols-2">
        <Choice checked={!some} onChange={() => setSome(false)} title="Todas" detail={`Las ${campaigns.length} campañas`} />
        <Choice checked={some} onChange={() => setSome(true)} title="Solo algunas" detail="Escoges cuáles (una o varias)" />
      </div>
      {some && (
        <ul className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-gray-200 divide-y divide-gray-100">
          {campaigns.map((c) => (
            <li key={c.id}>
              <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-gray-50">
                <input type="checkbox" checked={picked.has(c.id)} onChange={() => togglePick(c.id)} className="w-4 h-4" />
                <span className="flex-1 min-w-0 text-sm text-gray-900">
                  {c.name}
                  {c.responsible?.username && <span className="text-xs text-gray-500"> · {c.responsible.username}</span>}
                </span>
                <span className="shrink-0 text-xs text-gray-500">{number(c.total)} personas</span>
              </label>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700 bg-red-50 rounded px-3 py-2">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-2">
        <p className="flex-1 text-xs text-gray-500">{blocker ?? 'Se busca entre coordinadores, líderes y afiliados.'}</p>
        <button
          type="button"
          onClick={cross}
          disabled={!!blocker || crossing}
          className="h-11 px-6 rounded-full bg-purple-600 text-white text-sm font-semibold hover:bg-purple-700 disabled:opacity-50"
        >
          {crossing
            ? 'Cruzando…'
            : file
              ? `Cruzar ${number(file.cedulas.length)} cédula${file.cedulas.length === 1 ? '' : 's'} ${scopeLabel(some ? [...chosen.map((c) => c.id)] : null, campaigns)}`
              : 'Cruzar'}
        </button>
      </div>
    </div>
  )
}

const Step = ({ n }) => (
  <span
    aria-hidden="true"
    className="inline-flex w-6 h-6 rounded-full bg-purple-600 text-white text-xs font-bold items-center justify-center"
  >
    {n}
  </span>
)

function Choice({ checked, onChange, title, detail }) {
  return (
    <label
      className={`flex items-start gap-3 rounded-xl border-2 p-3 cursor-pointer ${checked ? 'border-purple-600 bg-purple-50/50' : 'border-gray-200'}`}
    >
      <input type="radio" checked={checked} onChange={onChange} className="mt-1 w-4 h-4" />
      <span>
        <span className="block text-[15px] font-semibold text-gray-900">{title}</span>
        <span className="block text-sm text-gray-500">{detail}</span>
      </span>
    </label>
  )
}

const TABS = [
  { id: 'people', label: 'Personas' },
  { id: 'leaders', label: 'Por líder' },
  { id: 'missing', label: 'No encontradas', short: 'No están' },
]

function ListCrossResult({ result, phone, onBack }) {
  const { data, fileName, scope } = result
  const [tab, setTab] = useState('people')
  const [q, setQ] = useState('')
  const [campaignId, setCampaignId] = useState(null)
  const [multi, setMulti] = useState(false)
  const names = new Map(data.campaigns.map((c) => [c.id, c.name]))

  async function download() {
    const { exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    const base = fileName.replace(/\.[^.]+$/, '')
    const safe = base
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .slice(0, 40)
    exportGroupedToExcel(excelSheets(data, fileName, scope), `cruce_lista_${safe}_${todayStamp()}.xlsx`)
  }

  const missing = data.total - data.found
  const counts = { people: data.found, leaders: data.leaders.length, missing }

  return (
    <div className="space-y-4">
      <section aria-label="Resultado del cruce" className="bg-white rounded-lg shadow p-4">
        <div className="flex flex-col sm:flex-row sm:items-start gap-3">
          <div className="flex-1 min-w-0">
            <h3 className="text-[15px] font-semibold text-gray-900 break-all">{fileName}</h3>
            <p className="text-sm text-gray-500">Cruzada {scope}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={download}
              className="h-10 px-4 rounded-full bg-green-600 text-white text-sm font-semibold hover:bg-green-700"
            >
              ⬇ Excel
            </button>
            <button
              type="button"
              onClick={onBack}
              className="h-10 px-4 rounded-full border border-gray-300 text-sm font-medium text-gray-700"
            >
              Otro cruce
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-2">
          <StatBox value={data.total} label={phone ? 'en la lista' : 'cédulas en la lista'} />
          <StatBox value={data.found} label={`están en alguna campaña (${pct(data.found, data.total)})`} tone="green" />
          <StatBox value={missing} label="no están en ninguna" />
          <StatBox value={data.multi} label="están en 2 o más campañas" tone="amber" />
        </div>

        <h4 className="mt-5 text-sm font-semibold text-gray-900">
          Por campaña <span className="font-normal text-gray-500">· toca una para ver solo esa</span>
        </h4>
        {phone ? (
          <ul className="mt-1 divide-y divide-gray-100">
            {data.campaigns.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-pressed={campaignId === c.id}
                  onClick={() => setCampaignId(campaignId === c.id ? null : c.id)}
                  className={`w-full flex items-center gap-3 py-2.5 px-1 text-left ${campaignId === c.id ? 'bg-purple-50' : ''}`}
                >
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-gray-900">{c.name}</span>
                    <span className="block text-xs text-gray-500">
                      {number(c.affiliates)} afiliados · {number(c.leaders)} líderes · {number(c.coordinators)} coord.
                    </span>
                  </span>
                  <span className="text-[15px] font-bold tabular-nums">{number(c.found)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <table className="mt-1 w-full text-sm">
            <thead>
              <tr className="text-right text-xs text-gray-500 border-b border-gray-100">
                <th className="text-left font-semibold py-2">Campaña</th>
                <th className="font-semibold py-2 px-2">Encontradas</th>
                <th className="font-semibold py-2 px-2">Afiliados</th>
                <th className="font-semibold py-2 px-2">Líderes</th>
                <th className="font-semibold py-2 px-2">Coord.</th>
                <th className="font-semibold py-2 pl-2">De la lista</th>
              </tr>
            </thead>
            <tbody>
              {data.campaigns.map((c) => (
                <tr key={c.id} className={`border-b border-gray-50 ${campaignId === c.id ? 'bg-purple-50' : ''}`}>
                  <td className="py-2">
                    <button
                      type="button"
                      aria-pressed={campaignId === c.id}
                      onClick={() => setCampaignId(campaignId === c.id ? null : c.id)}
                      className="text-left font-medium text-gray-900 hover:text-purple-700 hover:underline"
                    >
                      {c.name}
                    </button>
                    {c.responsible?.username && <span className="text-xs text-gray-500"> · {c.responsible.username}</span>}
                  </td>
                  <td className="text-right tabular-nums font-semibold px-2">{number(c.found)}</td>
                  <td className="text-right tabular-nums px-2">{number(c.affiliates)}</td>
                  <td className="text-right tabular-nums px-2">{number(c.leaders)}</td>
                  <td className="text-right tabular-nums px-2">{number(c.coordinators)}</td>
                  <td className="text-right tabular-nums pl-2 whitespace-nowrap">
                    <span
                      aria-hidden="true"
                      className="inline-block h-1.5 rounded-full bg-purple-600 align-middle mr-1.5"
                      style={{ width: `${Math.max(2, Math.round((c.found / Math.max(1, data.total)) * 60))}px` }}
                    />
                    {pct(c.found, data.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-label="Detalle del cruce" className="bg-white rounded-lg shadow p-4">
        <div role="tablist" aria-label="Detalle" className="flex gap-5 border-b border-gray-200 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`shrink-0 whitespace-nowrap pb-2 -mb-px text-sm border-b-2 ${
                tab === t.id ? 'border-purple-600 text-purple-700 font-semibold' : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              {phone && t.short ? t.short : t.label} ({number(counts[t.id])})
            </button>
          ))}
        </div>

        {tab !== 'missing' && (
          <div className="mt-3 flex flex-col sm:flex-row gap-2">
            {tab === 'people' && (
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar por cédula o nombre…"
                aria-label="Buscar por cédula o nombre"
                className="sm:flex-1 h-10 rounded-lg border border-gray-300 px-3 text-base sm:text-sm"
              />
            )}
            <select
              value={campaignId ?? ''}
              onChange={(e) => setCampaignId(e.target.value === '' ? null : Number(e.target.value))}
              aria-label="Campaña"
              className="h-10 rounded-lg border border-gray-300 bg-white px-2 text-sm sm:w-56"
            >
              <option value="">Todas las campañas</option>
              {data.campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {tab === 'people' && data.multi > 0 && (
              <button
                type="button"
                aria-pressed={multi}
                onClick={() => setMulti((v) => !v)}
                className={`h-10 px-4 rounded-full text-sm whitespace-nowrap ${multi ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
              >
                En varias campañas <span className={multi ? 'text-white/80' : 'text-gray-500'}>{number(data.multi)}</span>
              </button>
            )}
          </div>
        )}

        {tab === 'people' && <People people={data.people} names={names} filters={{ q, campaignId, multi }} />}
        {tab === 'leaders' && <Leaders leaders={data.leaders} campaignId={campaignId} phone={phone} />}
        {tab === 'missing' && <Missing cedulas={data.notFound} />}
      </section>
    </div>
  )
}

function StatBox({ value, label, tone }) {
  const bg = tone === 'green' ? 'bg-green-50' : tone === 'amber' ? 'bg-amber-50' : 'bg-gray-50'
  const color = tone === 'green' ? 'text-green-700' : tone === 'amber' ? 'text-amber-700' : 'text-gray-900'
  return (
    <div className={`rounded-lg px-3 py-2.5 ${bg}`}>
      <p className={`text-2xl font-bold tabular-nums ${color}`}>{number(value)}</p>
      <p className="text-xs text-gray-600">{label}</p>
    </div>
  )
}

function People({ people, names, filters }) {
  const shown = filterPeople(people, filters)
  const { visible, remaining, showMore } = useShowMore(shown, `${filters.q}|${filters.campaignId}|${filters.multi}`, 30)
  if (people.length === 0)
    return <p className="mt-4 text-sm text-gray-500 text-center py-6">Ninguna cédula de la lista está en estas campañas.</p>
  return (
    <>
      {shown.length === 0 && <p className="mt-4 text-sm text-gray-500 text-center py-6">Nadie coincide con ese filtro.</p>}
      <ul className="mt-3 space-y-2">
        {visible.map((p) => (
          <li key={p.cedula} className="rounded-lg border border-gray-100 p-3 text-sm">
            <p className="text-gray-900">
              <span className="font-semibold">{p.name ?? 'Sin nombre'}</span>{' '}
              <span className="text-xs text-gray-500 whitespace-nowrap">CC {p.cedula}</span>
              {p.campaigns.length > 1 && (
                <span className="ml-1.5 inline-block rounded px-1.5 py-0.5 text-xs font-semibold bg-amber-50 text-amber-800">
                  En {p.campaigns.length} campañas
                </span>
              )}
            </p>
            <dl className="mt-1 space-y-0.5 text-xs sm:text-sm">
              {p.campaigns.map((c) => (
                <div key={c.id} className="sm:grid sm:grid-cols-[10rem_1fr] sm:gap-2">
                  <dt className="font-medium text-gray-500 sm:font-normal">{names.get(c.id)}</dt>
                  <dd className="text-gray-800">{roleLine(c)}</dd>
                </div>
              ))}
            </dl>
            {p.votingPlace && (
              <p className="mt-1 text-xs text-gray-500">
                Vota en {p.votingPlace}
                {p.votingTable ? `, mesa ${p.votingTable}` : ''}
              </p>
            )}
          </li>
        ))}
      </ul>
      <ShowMoreButton remaining={remaining} onClick={showMore} />
    </>
  )
}

function Leaders({ leaders, campaignId, phone }) {
  const shown = campaignId == null ? leaders : leaders.filter((l) => l.campaignId === campaignId)
  const { visible, remaining, showMore } = useShowMore(shown, String(campaignId), 30)
  if (shown.length === 0) return <p className="mt-4 text-sm text-gray-500 text-center py-6">Ningún líder tiene afiliados en la lista.</p>
  return (
    <>
      {phone ? (
        <ul className="mt-3 divide-y divide-gray-100">
          {visible.map((l) => (
            <li key={`${l.campaignId}|${l.cedula}`} className="py-2.5 flex items-center gap-3">
              <span className="flex-1 min-w-0 text-sm">
                <span className="block font-semibold text-gray-900">{l.name ?? l.cedula}</span>
                <span className="block text-xs text-gray-500">
                  {l.campaign}
                  {l.coordinator ? ` · coord. ${l.coordinator}` : ''}
                </span>
              </span>
              <span className="text-right">
                <span className="block text-[15px] font-bold tabular-nums">{number(l.matches)}</span>
                <span className="block text-xs text-gray-500 tabular-nums">
                  de {number(l.total)} · {l.pct.toLocaleString('es-CO')}%
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-right text-xs text-gray-500 border-b border-gray-100">
              <th className="text-left font-semibold py-2">Líder</th>
              <th className="text-left font-semibold py-2 px-2">Campaña</th>
              <th className="font-semibold py-2 px-2">Coincidencias</th>
              <th className="font-semibold py-2 px-2">De sus afiliados</th>
              <th className="font-semibold py-2 pl-2">%</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((l) => (
              <tr key={`${l.campaignId}|${l.cedula}`} className="border-b border-gray-50">
                <td className="py-2">
                  <span className="font-medium text-gray-900">{l.name ?? l.cedula}</span>
                  {l.coordinator && <span className="text-xs text-gray-500"> · coord. {l.coordinator}</span>}
                </td>
                <td className="px-2 text-gray-700">{l.campaign}</td>
                <td className="text-right tabular-nums font-semibold px-2">{number(l.matches)}</td>
                <td className="text-right tabular-nums px-2">{number(l.total)}</td>
                <td className="text-right tabular-nums pl-2">{l.pct.toLocaleString('es-CO')}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ShowMoreButton remaining={remaining} onClick={showMore} />
    </>
  )
}

function Missing({ cedulas }) {
  const { visible, remaining, showMore } = useShowMore(cedulas, '', 120)
  if (cedulas.length === 0)
    return <p className="mt-4 text-sm text-gray-500 text-center py-6">Todas las cédulas de la lista están en alguna campaña.</p>
  return (
    <>
      <p className="mt-3 text-sm text-gray-600">Están en la lista pero en ninguna de las campañas cruzadas.</p>
      <ul className="mt-2 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-1 text-sm tabular-nums text-gray-800">
        {visible.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <ShowMoreButton remaining={remaining} onClick={showMore} />
    </>
  )
}

export default PlatformListCross
