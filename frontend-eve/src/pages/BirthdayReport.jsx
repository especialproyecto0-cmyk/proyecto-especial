import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import GroupSelect from './GroupSelect.jsx'
import PersonLink from './PersonLink.jsx'
import SortControls from './SortControls.jsx'
import { ShowMoreButton } from './ListControls.jsx'
import useReportSort, { SORT_PARAMS } from '../hooks/useReportSort.js'
import useShowMore from '../hooks/useShowMore.js'
import useUrlTab from '../hooks/useUrlTab.js'
import { groupLabel } from '../utils/groupScope.js'
import { lastNameFirst, personName, sortRows } from '../utils/reportSort.js'
import { orderLine } from '../utils/reportSortFields.js'
import {
  MONTHS,
  NO_DATE,
  SEX_LABELS,
  WHO,
  WINDOWS,
  ageSummary,
  birthdayLabel,
  birthdaySortFields,
  buildPeople,
  daysUntil,
  inWindow,
  matchesWho,
  personRows,
  sectionsOf,
  summaryTable,
  turning,
} from '../utils/birthdays.js'
import { matchesWords } from '../utils/search.js'

// Cumpleaños y Edades (ver utils/birthdays.js): quién cumple hoy, esta semana o
// en el mes que se elija, y cuántos hay de cada edad. La vista, quiénes y el
// mes van en la URL (?vista=edades&quienes=lideres&mes=diciembre), para que el
// link compartido y los formatos guardados abran lo mismo.

const VIEWS = { cumpleanos: 'Cumpleaños', edades: 'Edades' }
const identity = (obj) => Object.fromEntries(Object.keys(obj).map((k) => [k, k]))
const SEXES = { '': 'Todos', F: 'Mujeres', M: 'Hombres' }

const LEVELS = (fields, view) => ({
  orden: { fields, initial: view === 'cumpleanos' ? 'cumple' : 'edad' },
  orden2: { fields, initial: 'nombre' },
})

const fmt = (n) => n.toLocaleString('es-CO')

function BirthdayReport() {
  const [view, setView] = useUrlTab('vista', identity(VIEWS), 'cumpleanos', SORT_PARAMS)
  const [who, setWho] = useUrlTab('quienes', identity(WHO), 'todos')
  const [windowId, setWindowId] = useUrlTab('mes', identity(WINDOWS), 'este-mes')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [groups, setGroups] = useState([])
  const [groupCode, setGroupCode] = useState('')
  const [coordinatorFilter, setCoordinatorFilter] = useState('')
  const [sex, setSex] = useState('')
  const [ageFrom, setAgeFrom] = useState('')
  const [ageTo, setAgeTo] = useState('')
  const [search, setSearch] = useState('')
  const [separate, setSeparate] = useState(false)
  // "Hoy" se fija al abrir el informe (no cambia mientras se mira)
  const [today] = useState(() => new Date())

  const fields = useMemo(() => birthdaySortFields(view === 'cumpleanos' ? windowId : 'todo', today), [view, windowId, today])
  const sort = useReportSort(`birthdays-${view}`, LEVELS(fields, view))
  const specs = [sort.values.orden, sort.values.orden2]
  const byLastName = lastNameFirst(specs)

  useEffect(() => {
    // Solo lo que muestra (punto 68): nombre, celular, barrio, sexo y fecha; sin direcciones ni puesto
    Promise.all([api.get('/coordinators'), api.get('/leaders'), getReportAffiliates(api, { set: 'cumpleanos' })])
      .then(([c, l, a]) => setData({ coordinators: c.data, leaders: l.data, affiliates: a.data }))
      .catch(() => setError('No se pudo cargar el informe'))
  }, [])

  const people = useMemo(() => (data ? buildPeople(data, today) : []), [data, today])

  const coordinatorOptions = useMemo(
    () =>
      sortRows(
        (data?.coordinators ?? []).filter((c) => !groupCode || c.groupCode === groupCode),
        ['nombre'],
        fields,
        (c) => c.personCedula,
      ).map((c) => ({ cedula: c.personCedula, name: personName(c.person) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el campo "nombre" es el mismo en cualquier vista
    [data, groupCode],
  )

  // Quiénes, grupo, coordinador, sexo y búsqueda: lo común a las dos vistas
  const scoped = useMemo(() => {
    const q = search.trim().toLowerCase()
    return people.filter(
      (p) =>
        matchesWho(p, who) &&
        (!groupCode || p.groupCode === groupCode) &&
        (!coordinatorFilter || p.coordCedula === coordinatorFilter) &&
        (!sex || p.sex === sex) &&
        matchesWords(q, personName(p.person), p.cedula),
    )
  }, [people, who, groupCode, coordinatorFilter, sex, search])

  const windowCounts = useMemo(
    () => Object.fromEntries(Object.keys(WINDOWS).map((id) => [id, scoped.filter((p) => inWindow(p.birth, id, today)).length])),
    [scoped, today],
  )
  const summary = useMemo(() => ageSummary(scoped), [scoped])

  const from = ageFrom === '' ? null : Number(ageFrom)
  const to = ageTo === '' ? null : Number(ageTo)
  const ageFiltered = from !== null || to !== null
  const listed = useMemo(() => {
    const list =
      view === 'cumpleanos'
        ? scoped.filter((p) => inWindow(p.birth, windowId, today))
        : scoped.filter((p) => !ageFiltered || (p.age !== null && (from === null || p.age >= from) && (to === null || p.age <= to)))
    return sortRows(list, specs, fields, (p) => p.cedula)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- specs se arma de sort.values en cada render
  }, [view, scoped, windowId, today, from, to, ageFiltered, fields, sort.values.orden, sort.values.orden2])

  const sections = useMemo(() => sectionsOf(listed, view, sort.values.orden), [listed, view, sort.values.orden])
  const items = useMemo(() => {
    const out = []
    let n = 0
    for (const s of sections) {
      if (s.title && sections.length > 1) out.push({ section: s, key: `s-${s.key}` })
      for (const p of s.people) out.push({ person: p, n: ++n, key: p.cedula })
    }
    return out
  }, [sections])
  const { visible, remaining, showMore } = useShowMore(
    items,
    `${view}|${who}|${windowId}|${groupCode}|${coordinatorFilter}|${sex}|${ageFrom}|${ageTo}|${search}|${specs.join()}`,
    100,
  )

  if (error) return <div className="p-4 text-center text-red-600">{error}</div>
  if (!data) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  const isBirthdays = view === 'cumpleanos'
  const noDate = scoped.filter((p) => !p.birth).length
  const separateAllowed = isBirthdays && sections.length > 1

  // "de 25 a 34 años", "60 años o más", "hasta 30 años"
  const ageText = from !== null && to !== null ? `de ${from} a ${to} años` : from !== null ? `${from} años o más` : `hasta ${to} años`

  // withAge: el resumen por rangos no se recorta por edad (siempre salen todos los rangos)
  function filterLine(withAge = true) {
    return [
      WHO[who],
      groupCode && `Grupo: ${groupLabel(groups, groupCode)}`,
      coordinatorFilter && `Coordinador: ${coordinatorOptions.find((c) => c.cedula === coordinatorFilter)?.name ?? coordinatorFilter}`,
      sex && SEXES[sex],
      withAge && !isBirthdays && ageFiltered && `Edad: ${ageText}`,
      search.trim() && `Búsqueda: "${search.trim()}"`,
    ]
      .filter(Boolean)
      .join(' · ')
  }

  const title = isBirthdays ? `Cumpleaños — ${WINDOWS[windowId]}` : 'Edades'
  const statsOf = (s) =>
    s.average !== null
      ? `Promedio de edad: ${String(s.average).replace('.', ',')} años · el menor tiene ${s.youngest} y el mayor ${s.oldest}`
      : ''
  const stats = statsOf(summary)
  const fileBase = isBirthdays ? `cumpleanos_${windowId}` : 'edades'

  async function exportList(kind) {
    const utils = await import('../utils/reportUtils.js')
    const file = `${fileBase}_${utils.todayStamp()}.${kind === 'pdf' ? 'pdf' : 'xlsx'}`
    const subtitle = [filterLine(), !isBirthdays && statsOf(ageSummary(listed)), orderLine([{ specs, fields }])].filter(Boolean)
    if (separate && separateAllowed) {
      const groupsOut = sections.map((s) => ({
        sheetName: s.title,
        sectionTitle: `${s.title} — ${fmt(s.people.length)} cumpleaños`,
        rows: personRows([s], { view, byLastName, today }),
      }))
      if (kind === 'pdf') utils.exportGroupedToPdf(title, groupsOut, file, { subtitle })
      else utils.exportGroupedToExcel(groupsOut, file)
      return
    }
    const rows = personRows(sections, { view, byLastName, today })
    if (kind === 'pdf') utils.exportToPdf(title, rows, file, { subtitle })
    else utils.exportToExcel(rows, isBirthdays ? 'Cumpleaños' : 'Edades', file)
  }

  async function exportSummary(kind) {
    const utils = await import('../utils/reportUtils.js')
    const rows = summaryTable(summary)
    const file = `edades_resumen_${utils.todayStamp()}.${kind === 'pdf' ? 'pdf' : 'xlsx'}`
    if (kind === 'pdf')
      utils.exportToPdf('Edades — resumen por rango', rows, file, { subtitle: [filterLine(false), stats].filter(Boolean) })
    else utils.exportToExcel(rows, 'Edades', file)
  }

  const select = 'border border-gray-300 rounded px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'
  const chip = (active) =>
    `shrink-0 text-xs px-3 py-1.5 rounded-full border ${
      active ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-700 border-gray-300 hover:border-purple-300'
    }`
  const th = 'px-3 py-2 font-medium text-gray-600 whitespace-nowrap'

  return (
    <div>
      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="font-medium text-gray-800 mb-1">Cumpleaños y Edades</p>
        <p className="text-xs text-gray-500 mb-3">
          Quién cumple hoy, esta semana o en el mes que elijas — para llamar o saludar a tiempo — y cuántas personas hay de cada edad, con
          mujeres y hombres. Sale con su total en el PDF y en el Excel.
        </p>

        <div
          className="flex rounded-lg border border-gray-300 overflow-hidden w-full sm:w-auto sm:inline-flex mb-3"
          role="group"
          aria-label="Vista"
        >
          {Object.entries(VIEWS).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={`flex-1 sm:flex-none text-sm px-5 py-2 ${view === id ? 'bg-purple-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <p className="text-xs text-gray-500 mb-1.5">Quiénes</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 mb-3" role="group" aria-label="Quiénes">
          {Object.entries(WHO).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={who === id} onClick={() => setWho(id)} className={chip(who === id)}>
              {label}
            </button>
          ))}
        </div>

        {isBirthdays && (
          <>
            <p className="text-xs text-gray-500 mb-1.5">Cuándo</p>
            <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 mb-3 sm:flex-wrap" role="group" aria-label="Cuándo">
              {Object.entries(WINDOWS).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={windowId === id}
                  onClick={() => setWindowId(id)}
                  className={chip(windowId === id)}
                >
                  {label} <span className={windowId === id ? 'text-purple-100' : 'text-gray-400'}>{fmt(windowCounts[id])}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <div className="flex flex-wrap items-end gap-3 mb-3">
          <GroupSelect
            label="Grupo"
            value={groupCode}
            onChange={(code) => {
              setGroupCode(code)
              setCoordinatorFilter('')
            }}
            onGroupsLoaded={setGroups}
            className="!py-1.5 !px-2"
          />
          <div className="min-w-0">
            <label className="block text-xs text-gray-500 mb-1">Coordinador</label>
            <select
              value={coordinatorFilter}
              onChange={(e) => setCoordinatorFilter(e.target.value)}
              aria-label="Coordinador"
              className={`${select} max-w-full sm:w-56`}
            >
              <option value="">Todos</option>
              {coordinatorOptions.map((c) => (
                <option key={c.cedula} value={c.cedula}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Sexo</label>
            <select value={sex} onChange={(e) => setSex(e.target.value)} aria-label="Sexo" className={select}>
              {Object.entries(SEXES).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {!isBirthdays && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Edad (años)</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={ageFrom}
                  onChange={(e) => setAgeFrom(e.target.value)}
                  placeholder="desde"
                  aria-label="Edad desde"
                  className={`${select} w-20`}
                />
                <span className="text-gray-400 text-sm">a</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={ageTo}
                  onChange={(e) => setAgeTo(e.target.value)}
                  placeholder="hasta"
                  aria-label="Edad hasta"
                  className={`${select} w-20`}
                />
              </div>
            </div>
          )}
          <div className="flex-1 min-w-48">
            <label className="block text-xs text-gray-500 mb-1">Buscar</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nombre o cédula..."
              className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
          </div>
        </div>

        {separateAllowed && (
          <label className="flex items-center gap-1.5 cursor-pointer text-sm mb-3">
            <input type="checkbox" checked={separate} onChange={(e) => setSeparate(e.target.checked)} className="accent-purple-600" />
            <span className="text-gray-700">Cada mes en hoja aparte</span>
          </label>
        )}

        <SortControls
          sort={sort}
          rows={[
            { level: 'orden', label: 'Ordenar por', fields },
            { level: 'orden2', label: 'luego por', fields, optional: true },
          ]}
        />

        {noDate > 0 && (
          <p className="text-xs text-amber-700 mt-3">
            {fmt(noDate)} {noDate === 1 ? 'persona no tiene' : 'personas no tienen'} fecha de nacimiento
            {isBirthdays ? ' — no salen en los cumpleaños.' : ' — salen aparte, al final.'}
          </p>
        )}
      </div>

      {!isBirthdays && (
        <AgeSummaryCard
          summary={summary}
          stats={stats}
          activeRange={{ from, to }}
          onPick={(range) => {
            if (!range) return
            const same = from === range.min && to === (Number.isFinite(range.max) ? range.max : null)
            setAgeFrom(same ? '' : String(range.min))
            setAgeTo(same || !Number.isFinite(range.max) ? '' : String(range.max))
          }}
          onExport={exportSummary}
        />
      )}

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="flex flex-wrap gap-2 justify-between items-center px-4 py-3 border-b border-gray-100">
          <p className="text-sm text-gray-600">
            {isBirthdays ? (
              <>
                <span className="font-medium text-gray-800">{WINDOWS[windowId]}</span> · {fmt(listed.length)} cumpleaños
              </>
            ) : (
              <>
                <span className="font-medium text-gray-800">{fmt(listed.length)}</span> {listed.length === 1 ? 'persona' : 'personas'}
                {ageFiltered && ` · ${ageText}`}
              </>
            )}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => exportList('excel')}
              disabled={listed.length === 0}
              className="bg-purple-600 text-white text-xs px-3 py-1.5 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              Ver Excel
            </button>
            <button
              onClick={() => exportList('pdf')}
              disabled={listed.length === 0}
              className="bg-gray-700 text-white text-xs px-3 py-1.5 rounded hover:bg-gray-800 disabled:opacity-50"
            >
              Ver PDF
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                <th className={th}>#</th>
                {isBirthdays && <th className={th}>Cumpleaños</th>}
                <th className={th}>{byLastName ? 'Apellidos y nombres' : 'Nombre'}</th>
                <th className={`${th} hidden sm:table-cell`}>Cédula</th>
                <th className={`${th} text-right`}>Edad</th>
                {isBirthdays ? (
                  <th className={`${th} text-right hidden sm:table-cell`}>Cumple</th>
                ) : (
                  <th className={`${th} hidden md:table-cell`}>Nacimiento</th>
                )}
                <th className={`${th} hidden md:table-cell`}>Rol</th>
                <th className={`${th} hidden sm:table-cell`}>Teléfono</th>
                <th className={`${th} hidden lg:table-cell`}>Coordinador · Líder</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) =>
                item.section ? (
                  <tr key={item.key} className="border-t border-gray-200 bg-purple-50/60">
                    <td colSpan={9} className="px-3 py-1.5 text-sm font-semibold text-gray-800">
                      {item.section.title}{' '}
                      <span className="font-normal text-gray-500">
                        · {fmt(item.section.people.length)} {item.section.people.length === 1 ? 'persona' : 'personas'}
                      </span>
                    </td>
                  </tr>
                ) : (
                  <PersonRow key={item.key} p={item.person} n={item.n} isBirthdays={isBirthdays} byLastName={byLastName} today={today} />
                ),
              )}
            </tbody>
          </table>
        </div>
        {listed.length === 0 && (
          <p className="text-center text-gray-400 py-8">
            {isBirthdays ? `Nadie cumple años en «${WINDOWS[windowId].toLowerCase()}» con ese filtro` : 'Nadie coincide con ese filtro'}
          </p>
        )}
        <div className="px-4 pb-4">
          <ShowMoreButton remaining={remaining} onClick={showMore} />
        </div>
      </div>
    </div>
  )
}

function PersonRow({ p, n, isBirthdays, byLastName, today }) {
  const isToday = isBirthdays && p.birth && daysUntil(p.birth, today) === 0
  const td = 'px-3 py-2'
  return (
    <tr className={`border-t border-gray-100 ${isToday ? 'bg-amber-50' : ''}`}>
      <td className={`${td} text-gray-400`}>{n}</td>
      {isBirthdays && (
        <td className={`${td} text-gray-800 whitespace-nowrap`}>
          {/* En el celular, corto: "1 oct" */}
          <span className="sm:hidden">{p.birth ? `${p.birth.day} ${MONTHS[p.birth.month - 1].slice(0, 3)}` : ''}</span>
          <span className="hidden sm:inline">{birthdayLabel(p.birth)}</span>
          {isToday && <span className="ml-1.5 text-[11px] font-medium text-amber-700 bg-amber-100 rounded-full px-1.5 py-0.5">Hoy</span>}
        </td>
      )}
      <td className={`${td} text-gray-800`}>
        <PersonLink asIs cedula={p.cedula}>{personName(p.person, byLastName)}</PersonLink>
        {/* En el celular la cédula y el rol van debajo del nombre */}
        <span className="block sm:hidden text-xs text-gray-400">
          CC {p.cedula} · {p.role}
          {p.person?.phone ? ` · ${p.person.phone}` : ''}
        </span>
      </td>
      <td className={`${td} text-gray-600 hidden sm:table-cell`}>{p.cedula}</td>
      <td className={`${td} text-right tabular-nums text-gray-800`}>{p.age ?? '—'}</td>
      {isBirthdays ? (
        <td className={`${td} text-right tabular-nums text-gray-600 hidden sm:table-cell`}>{p.birth ? turning(p.birth, today) : ''}</td>
      ) : (
        <td className={`${td} text-gray-600 hidden md:table-cell whitespace-nowrap`}>
          {p.birth ? `${String(p.birth.day).padStart(2, '0')}/${String(p.birth.month).padStart(2, '0')}/${p.birth.year}` : '—'}
          {p.sex && <span className="text-gray-400"> · {SEX_LABELS[p.sex]}</span>}
        </td>
      )}
      <td className={`${td} text-gray-600 hidden md:table-cell`}>{p.role}</td>
      <td className={`${td} text-gray-600 hidden sm:table-cell`}>{p.person?.phone || '—'}</td>
      <td className={`${td} text-gray-600 hidden lg:table-cell`}>
        {[p.role === 'Coordinador' ? '' : p.coordName, p.leaderName].filter(Boolean).join(' · ')}
      </td>
    </tr>
  )
}

// Resumen por rango de edad: un clic en un rango filtra la lista de abajo
function AgeSummaryCard({ summary, stats, activeRange, onPick, onExport }) {
  const rows = summaryTable(summary)
  const columns = Object.keys(rows[0])
  const isActive = (r) =>
    r.range && activeRange.from === r.range.min && activeRange.to === (Number.isFinite(r.range.max) ? r.range.max : null)
  const num = (c) => c !== 'Rango de edad'
  // En el celular no caben las columnas de sexo: van en letra pequeña bajo el rango
  const sexCol = (c) => ['Mujeres', 'Hombres', 'Sin dato de sexo'].includes(c)
  const hideOnPhone = (c) => (sexCol(c) ? 'hidden sm:table-cell' : '')
  return (
    <div className="bg-white rounded-lg shadow overflow-hidden mb-4">
      <div className="flex flex-wrap gap-2 justify-between items-center px-4 py-3 border-b border-gray-100">
        <div>
          <p className="text-sm font-medium text-gray-800">Por rango de edad</p>
          {stats && <p className="text-xs text-gray-500">{stats}</p>}
        </div>
        <div className="flex gap-2">
          <button onClick={() => onExport('excel')} className="bg-purple-600 text-white text-xs px-3 py-1.5 rounded hover:bg-purple-700">
            Ver Excel
          </button>
          <button onClick={() => onExport('pdf')} className="bg-gray-700 text-white text-xs px-3 py-1.5 rounded hover:bg-gray-800">
            Ver PDF
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left">
            <tr>
              {columns.map((c) => (
                <th
                  key={c}
                  className={`px-3 py-2 font-medium text-gray-600 whitespace-nowrap ${num(c) ? 'text-right' : ''} ${hideOnPhone(c)}`}
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const source = summary.rows[i]
              const total = row['Rango de edad'] === 'TOTAL'
              const clickable = source?.range && source.total > 0
              return (
                <tr
                  key={row['Rango de edad']}
                  onClick={clickable ? () => onPick(source.range) : undefined}
                  className={`border-t border-gray-100 ${total ? 'bg-purple-50 font-semibold' : ''} ${
                    clickable ? 'cursor-pointer hover:bg-purple-50/60' : ''
                  } ${source && isActive(source) ? 'bg-purple-100' : ''}`}
                  title={clickable ? 'Ver solo este rango en la lista' : undefined}
                >
                  {columns.map((c) => (
                    <td
                      key={c}
                      className={`px-3 py-1.5 ${num(c) ? 'text-right tabular-nums' : ''} ${
                        row['Rango de edad'] === NO_DATE ? 'text-gray-500' : 'text-gray-800'
                      } ${hideOnPhone(c)}`}
                    >
                      {typeof row[c] === 'number' ? fmt(row[c]) : row[c]}
                      {c === 'Rango de edad' && summary.hasSex && (
                        <span className="block sm:hidden text-[11px] font-normal text-gray-500">
                          {fmt(row.Mujeres)} mujeres · {fmt(row.Hombres)} hombres
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-2 text-[11px] text-gray-400">
        Toca un rango para ver solo esas personas en la lista; tócalo otra vez para verlas todas.
      </p>
    </div>
  )
}

export default BirthdayReport
