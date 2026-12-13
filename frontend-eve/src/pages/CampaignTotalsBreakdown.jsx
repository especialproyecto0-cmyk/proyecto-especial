import { useMemo, useState } from 'react'
import PersonLink from './PersonLink.jsx'
import SortControls, { SortHeader } from './SortControls.jsx'
import { ShowMoreButton } from './ListControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import useShowMore from '../hooks/useShowMore.js'
import { lastNameFirst, personName, sortRows } from '../utils/reportSort.js'
import { orderLine } from '../utils/reportSortFields.js'
import { breakdownRows, breakdownSortFields, pctOf, totalsBy } from '../utils/campaignTotals.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Totales de la Campaña con un renglón por coordinador o por líder: las mismas
// cifras del total (ver utils/campaignTotals.js), para comparar a unos con otros.

const FIELDS = { coordinators: breakdownSortFields('coordinators'), leaders: breakdownSortFields('leaders') }
const LEVELS = Object.fromEntries(
  Object.entries(FIELDS).map(([kind, fields]) => [
    kind,
    { orden: { fields, initial: 'ingresados-desc' }, orden2: { fields, initial: 'nombre' } },
  ]),
)
const LABELS = { coordinators: 'coordinadores', leaders: 'líderes' }
const fmt = (n) => n.toLocaleString('es-CO')

// Columnas de cifras: [encabezado, valor, campo para ordenar, se esconde en el celular]
const NUMBER_COLUMNS = [
  ['Ingresados', (r) => fmt(r.total), 'ingresados', false],
  ['En censo', (r) => `${fmt(r.found)} · ${pctOf(r.found, r.total)}%`, 'encenso', false],
  ['No encontrados', (r) => fmt(r.notFound), 'noencontrados', true],
  ['Sin cruzar', (r) => fmt(r.notCrossed), null, true],
  ['En Atlántico', (r) => fmt(r.inAtlantico), null, true],
  ['Fuera del Atlántico', (r) => fmt(r.outsideAtlantico), 'fuera', false],
  ['En Barranquilla', (r) => fmt(r.inBarranquilla), 'barranquilla', false],
  ['Cruces', (r) => fmt(r.claims), 'cruces', false],
]

function CampaignTotalsBreakdown({ kind, data, groupName }) {
  const [coordinatorFilter, setCoordinatorFilter] = useState('')
  const [coordinatorKind, setCoordinatorKind] = useState(kind)
  if (coordinatorKind !== kind) {
    // al pasar de líderes a coordinadores el filtro de coordinador se suelta
    setCoordinatorKind(kind)
    setCoordinatorFilter('')
  }
  const fields = FIELDS[kind]
  const sort = useReportSort(`campaign-totals-${kind}`, LEVELS[kind])
  const specs = [sort.values.orden, sort.values.orden2]
  const byLastName = lastNameFirst(specs)

  const scoped = useMemo(() => {
    if (!coordinatorFilter) return data
    return {
      ...data,
      leaders: data.leaders.filter((l) => l.coordinatorCedula === coordinatorFilter),
      affiliates: data.affiliates.filter((a) => a.leader?.coordinatorCedula === coordinatorFilter),
      conflicts: data.conflicts.filter(
        (c) => c.winner?.coordinatorCedula === coordinatorFilter || c.loser?.coordinatorCedula === coordinatorFilter,
      ),
    }
  }, [data, coordinatorFilter])

  const { rows: unsorted, totals } = useMemo(() => totalsBy(kind, scoped), [kind, scoped])
  const rows = useMemo(
    () => {
      // "Sin coordinador / Sin líder" siempre al final
      const sorted = sortRows(
        unsorted.filter((r) => !r.orphan),
        specs,
        fields,
        (r) => r.cedula,
      )
      return [...sorted, ...unsorted.filter((r) => r.orphan)]
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- specs se arma de sort.values en cada render
    [unsorted, fields, sort.values.orden, sort.values.orden2],
  )
  const { visible, remaining, showMore } = useShowMore(rows, `${kind}|${coordinatorFilter}|${specs.join()}`, 100)

  const coordinatorOptions = useMemo(
    () => sortRows(data.coordinators, ['nombre'], FIELDS.coordinators, (c) => c.personCedula),
    [data.coordinators],
  )
  const coordinatorLabel = coordinatorFilter ? personName(data.coordinators.find((c) => c.personCedula === coordinatorFilter)?.person) : ''

  function subtitle() {
    return [
      [groupName, coordinatorLabel && `Coordinador: ${coordinatorLabel}`].filter(Boolean).join(' · '),
      orderLine([{ specs, fields }]),
      'Un cruce cuenta para cada lado que toca (quien se quedó con la cédula y quien la perdió); en el TOTAL se cuenta una sola vez.',
    ]
  }

  async function exportAs(type) {
    const utils = await import('../utils/reportUtils.js')
    const list = breakdownRows(rows, totals, { kind, byLastName })
    const file = `totales_campana_por_${kind === 'leaders' ? 'lider' : 'coordinador'}_${utils.todayStamp()}.${type === 'pdf' ? 'pdf' : 'xlsx'}`
    const title = `Totales de la Campaña por ${kind === 'leaders' ? 'Líder' : 'Coordinador'}`
    if (type === 'pdf') utils.exportToPdf(title, list, file, { subtitle: subtitle() })
    else utils.exportToExcel(list, 'Totales', file)
  }

  const th = 'px-3 py-2 font-medium text-gray-600 whitespace-nowrap'
  const select = 'border border-gray-300 rounded px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'
  return (
    <div>
      {kind === 'leaders' && (
        <div className="mb-3 max-w-xs">
          <label className="block text-xs text-gray-500 mb-1">Coordinador</label>
          <select
            value={coordinatorFilter}
            onChange={(e) => setCoordinatorFilter(e.target.value)}
            aria-label="Coordinador"
            className={`${select} w-full`}
          >
            <option value="">Todos los coordinadores</option>
            {coordinatorOptions.map((c) => (
              <option key={c.personCedula} value={c.personCedula}>
                {personName(c.person)}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="mb-3">
        <SortControls
          sort={sort}
          rows={[
            { level: 'orden', label: 'Ordenar por', fields },
            { level: 'orden2', label: 'luego por', fields, optional: true },
          ]}
        />
      </div>

      <div className="border border-gray-200 rounded-lg overflow-hidden">
        <div className="flex flex-wrap gap-2 justify-between items-center px-3 py-2.5 border-b border-gray-100">
          <p className="text-sm text-gray-600">
            {fmt(totals.count)} {LABELS[kind]} · <span className="font-medium text-gray-800">{fmt(totals.total)} ingresados</span>
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => exportAs('excel')}
              disabled={rows.length === 0}
              className="bg-purple-600 text-white text-xs px-3 py-1.5 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              Ver Excel
            </button>
            <button
              onClick={() => exportAs('pdf')}
              disabled={rows.length === 0}
              className="bg-gray-700 text-white text-xs px-3 py-1.5 rounded hover:bg-gray-800 disabled:opacity-50"
            >
              Ver PDF
            </button>
          </div>
        </div>
        {/* En el celular: una tarjeta por persona con sus cifras (la tabla no cabe) */}
        <div className="sm:hidden divide-y divide-gray-100">
          {visible.map((r, i) => (
            <MobileCard key={r.cedula || 'sin'} row={r} n={r.orphan ? null : i + 1} kind={kind} byLastName={byLastName} />
          ))}
          {remaining === 0 && rows.length > 0 && (
            <MobileCard row={totals} total kind={kind} label={`TOTAL · ${fmt(totals.count)} ${LABELS[kind]}`} />
          )}
        </div>

        <div className="overflow-x-auto hidden sm:block">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                <th className={th}>#</th>
                <SortHeader fieldId={byLastName ? 'apellido' : 'nombre'} fields={fields} sort={sort} className="!px-3">
                  {kind === 'leaders' ? 'Líder' : 'Coordinador'}
                </SortHeader>
                {kind === 'leaders' && (
                  <SortHeader fieldId="coordinador" fields={fields} sort={sort} className="!px-3 hidden lg:table-cell">
                    Coordinador
                  </SortHeader>
                )}
                {NUMBER_COLUMNS.map(([label, , fieldId, phoneHidden]) =>
                  fieldId ? (
                    <SortHeader
                      key={label}
                      fieldId={fieldId}
                      fields={fields}
                      sort={sort}
                      className={`!px-3 text-right ${phoneHidden ? 'hidden md:table-cell' : ''}`}
                    >
                      {label}
                    </SortHeader>
                  ) : (
                    <th key={label} className={`${th} text-right ${phoneHidden ? 'hidden md:table-cell' : ''}`}>
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => (
                <tr key={r.cedula || 'sin'} className={`border-t border-gray-100 ${r.orphan ? 'text-gray-500 italic' : ''}`}>
                  <td className="px-3 py-2 text-gray-400">{r.orphan ? '' : i + 1}</td>
                  <td className="px-3 py-2 text-gray-800 whitespace-nowrap">
                    {r.orphan ? personName(r.person) : <PersonLink cedula={r.cedula}>{personName(r.person, byLastName)}</PersonLink>}
                    {r.cedula && <span className="block text-xs text-gray-400">CC {r.cedula}</span>}
                  </td>
                  {kind === 'leaders' && <td className="px-3 py-2 text-gray-600 hidden lg:table-cell whitespace-nowrap">{titleCaseName(r.coordName)}</td>}
                  {NUMBER_COLUMNS.map(([label, value, , phoneHidden]) => (
                    <td
                      key={label}
                      className={`px-3 py-2 text-right tabular-nums text-gray-800 whitespace-nowrap ${phoneHidden ? 'hidden md:table-cell' : ''}`}
                    >
                      {value(r)}
                    </td>
                  ))}
                </tr>
              ))}
              {remaining === 0 && rows.length > 0 && (
                <tr className="border-t border-gray-200 bg-purple-50 font-semibold">
                  <td className="px-3 py-2"></td>
                  <td className="px-3 py-2 text-gray-900 whitespace-nowrap">
                    TOTAL · {fmt(totals.count)} {LABELS[kind]}
                  </td>
                  {kind === 'leaders' && <td className="hidden lg:table-cell"></td>}
                  {NUMBER_COLUMNS.map(([label, value, , phoneHidden]) => (
                    <td
                      key={label}
                      className={`px-3 py-2 text-right tabular-nums text-gray-900 whitespace-nowrap ${phoneHidden ? 'hidden md:table-cell' : ''}`}
                    >
                      {value(totals)}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="text-center text-gray-400 py-8">No hay {LABELS[kind]} con ese filtro</p>}
        <div className="px-3 pb-3">
          <ShowMoreButton remaining={remaining} onClick={showMore} />
        </div>
      </div>
      <p className="text-[11px] text-gray-400 mt-2">
        Un cruce cuenta para cada lado que toca (quien se quedó con la cédula y quien la perdió); en el TOTAL se cuenta una sola vez.
      </p>
    </div>
  )
}

function MobileCard({ row, n, kind, byLastName, total = false, label }) {
  const figures = [
    ['Ingresados', fmt(row.total)],
    ['En censo', `${fmt(row.found)} · ${pctOf(row.found, row.total)}%`],
    ['No encontrados', fmt(row.notFound)],
    ['Fuera del Atlántico', fmt(row.outsideAtlantico)],
    ['En Barranquilla', fmt(row.inBarranquilla)],
    ['Cruces', fmt(row.claims)],
  ]
  return (
    <div className={`px-3 py-2.5 ${total ? 'bg-purple-50' : ''} ${row.orphan ? 'italic text-gray-500' : ''}`}>
      <p className={`text-sm ${total ? 'font-semibold text-gray-900' : 'text-gray-800'}`}>
        {n && <span className="text-gray-400 mr-1.5">{n}</span>}
        {total ? (
          label
        ) : row.orphan ? (
          personName(row.person)
        ) : (
          <PersonLink cedula={row.cedula}>{personName(row.person, byLastName)}</PersonLink>
        )}
      </p>
      {!total && row.cedula && (
        <p className="text-xs text-gray-400">
          CC {row.cedula}
          {kind === 'leaders' && row.coordName ? ` · ${titleCaseName(row.coordName)}` : ''}
        </p>
      )}
      <dl className="grid grid-cols-3 gap-x-2 gap-y-1 mt-1.5">
        {figures.map(([name, value]) => (
          <div key={name}>
            <dt className="text-[10px] text-gray-400 leading-tight">{name}</dt>
            <dd className={`text-sm tabular-nums ${total ? 'font-semibold text-gray-900' : 'text-gray-800'}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export default CampaignTotalsBreakdown
