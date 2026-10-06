import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup, groupLabel } from '../utils/groupScope.js'
import PersonLink from './PersonLink.jsx'
import SortControls, { SortHeader } from './SortControls.jsx'
import { ShowMoreButton } from './ListControls.jsx'
import useShowMore from '../hooks/useShowMore.js'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personName, sortRows } from '../utils/reportSort.js'
import { affiliateSortFields, orderLine } from '../utils/reportSortFields.js'

// Todos están "no encontrados", así que no hay orden por estado en censo
const FIELDS = affiliateSortFields({ photos: false }).filter((f) => f.id !== 'censo')
const LEVELS = { orden: { fields: FIELDS, initial: 'lider' }, orden2: { fields: FIELDS, initial: 'apellido' } }

function NotFoundReport() {
  const [allAffiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [groupCode, setGroupCode] = useState('')
  const [groups, setGroups] = useState([])
  const sort = useReportSort('notFound', LEVELS)
  const specs = [sort.values.orden, sort.values.orden2]
  const byLastName = lastNameFirst(specs)
  const nameHeader = byLastName ? 'Afiliado (apellidos, nombres)' : 'Nombre Afiliado'

  const affiliates = useMemo(() => scopeByGroup({ affiliates: allAffiliates }, groupCode).affiliates, [allAffiliates, groupCode])

  useEffect(() => {
    getReportAffiliates(api).then((res) => {
      setAffiliates(res.data)
      setLoading(false)
    })
  }, [])

  // not_found: se cruzó pero la cédula no está en el censo.
  // not_crossed: todavía no se ha corrido el cruce para este afiliado.
  const notFound = affiliates.filter((a) => a.crossStatus === 'not_found')
  const notCrossed = affiliates.filter((a) => a.crossStatus === 'not_crossed')

  const filtered = sortRows(
    notFound.filter((a) => {
      if (search === '') return true
      const fullName = `${a.person.firstName} ${a.person.lastName}`.toLowerCase()
      return fullName.includes(search.toLowerCase()) || a.personCedula.includes(search)
    }),
    specs,
    FIELDS,
    (a) => a.personCedula,
  )

  // En pantalla de a 100 (con miles de filas el navegador se congelaba); el PDF y el Excel traen todas
  const { visible, remaining, showMore } = useShowMore(filtered, `${groupCode}|${search}|${specs.join()}`, 100)

  function buildRows() {
    const rows = filtered.map((a, index) => ({
      '#': index + 1,
      'CC Afiliado': a.personCedula,
      [nameHeader]: personName(a.person, byLastName),
      Teléfono: a.person.phone || '',
      'CC Líder': a.leaderCedula || '',
      'Nombre Líder': personName(a.leader?.person),
      'CC Coordinador': a.leader?.coordinator?.personCedula || '',
      'Nombre Coordinador': personName(a.leader?.coordinator?.person),
    }))
    if (rows.length > 0) {
      const leaders = new Set(filtered.map((a) => a.leaderCedula)).size
      rows.push({
        '#': '',
        'CC Afiliado': '',
        [nameHeader]: `TOTAL: ${rows.length} no encontrados`,
        Teléfono: '',
        'CC Líder': '',
        'Nombre Líder': `${leaders} líder${leaders === 1 ? '' : 'es'}`,
        'CC Coordinador': '',
        'Nombre Coordinador': '',
      })
    }
    return rows
  }

  async function handleDownloadExcel() {
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportToExcel(buildRows(), 'No encontrados', `no_encontrados_censo_${todayStamp()}.xlsx`)
  }

  async function handleDownloadPdf() {
    const { exportToPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportToPdf(`No Encontrados en el Censo — ${groupLabel(groups, groupCode)}`, buildRows(), `no_encontrados_censo_${todayStamp()}.pdf`, {
      subtitle: [
        search.trim() && `Búsqueda: "${search.trim()}"`,
        notCrossed.length > 0 && `Además, ${notCrossed.length} afiliados aún sin cruzar con el censo (no salen aquí)`,
        orderLine([{ specs, fields: FIELDS }]),
      ].filter(Boolean),
    })
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Afiliados que no aparecen en el censo</p>
      <p className="text-xs text-gray-500 mb-3">
        Su cédula no fue encontrada al cruzar — puede ser un error de digitación, o la persona no está habilitada
        para votar en este censo. {notFound.length} sin encontrar
        {notCrossed.length > 0 && ` · ${notCrossed.length} aún no se han cruzado (corre "Cruzar Censo" de nuevo)`}.
      </p>

      <div className="flex flex-wrap gap-2 mb-3">
        <GroupSelect value={groupCode} onChange={setGroupCode} onGroupsLoaded={setGroups} />
        <input
          type="text"
          placeholder="Buscar por nombre o cédula..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
      </div>

      <SortControls
        className="mb-3"
        sort={sort}
        rows={[
          { level: 'orden', label: 'Ordenar por', fields: FIELDS },
          { level: 'orden2', label: 'luego por', fields: FIELDS, optional: true },
        ]}
      />

      <div className="flex gap-2 mb-4">
        <button
          onClick={handleDownloadExcel}
          disabled={filtered.length === 0}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Ver Excel
        </button>
        <button
          onClick={handleDownloadPdf}
          disabled={filtered.length === 0}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          Ver PDF
        </button>
      </div>

      <div className="max-h-96 overflow-y-auto border border-gray-100 rounded">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 sticky top-0">
            <tr>
              <SortHeader fieldId={byLastName ? 'apellido' : 'nombre'} fields={FIELDS} sort={sort} className="!px-3 text-left">
                {byLastName ? 'Apellidos y nombres' : 'Nombre'}
              </SortHeader>
              <SortHeader fieldId="cedula" fields={FIELDS} sort={sort} className="!px-3 text-left">
                Cédula
              </SortHeader>
              <SortHeader fieldId="lider" fields={FIELDS} sort={sort} className="!px-3 text-left">
                Líder
              </SortHeader>
              <th className="text-left px-3 py-2 font-medium text-gray-600">Coordinador</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((a) => (
              <tr key={a.personCedula} className="border-t border-gray-100">
                <td className="px-3 py-2 text-gray-800">
                  <PersonLink cedula={a.personCedula}>{personName(a.person, byLastName)}</PersonLink>
                </td>
                <td className="px-3 py-2 text-gray-600">{a.personCedula}</td>
                <td className="px-3 py-2 text-gray-600">
                  {a.leader?.person ? (
                    <PersonLink cedula={a.leaderCedula}>
                      {a.leader.person.firstName} {a.leader.person.lastName}
                    </PersonLink>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-2 text-gray-600">
                  {a.leader?.coordinator?.person ? (
                    <PersonLink cedula={a.leader.coordinatorCedula}>
                      {a.leader.coordinator.person.firstName} {a.leader.coordinator.person.lastName}
                    </PersonLink>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ShowMoreButton remaining={remaining} onClick={showMore} />

      {filtered.length === 0 && (
        <p className="text-center text-gray-400 py-8">
          {notFound.length > 0
            ? 'Nadie coincide con la búsqueda'
            : notCrossed.length > 0
              ? 'Ninguno de los ya cruzados quedó sin encontrar — falta cruzar a los demás'
              : 'Todos los afiliados están en el censo'}
        </p>
      )}
    </div>
  )
}

export default NotFoundReport