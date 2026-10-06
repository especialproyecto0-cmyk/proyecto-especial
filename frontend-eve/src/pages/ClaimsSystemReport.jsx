import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import PersonPicker from './PersonPicker.jsx'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { sortRows } from '../utils/reportSort.js'
import { groupSortFields, orderLine } from '../utils/reportSortFields.js'

// Orden de los cruces, y de los coordinadores cuando va uno por hoja
const CLAIM_FIELDS = [
  {
    id: 'fecha',
    label: 'Fecha del intento',
    type: 'number',
    get: (c) => Date.parse(c.attemptedAt),
    dir: 'desc',
    dirLabels: { asc: 'más antiguos primero', desc: 'más recientes primero' },
  },
  { id: 'nombre', label: 'Nombre', type: 'text', get: (c) => c.name },
  { id: 'cedula', label: 'Cédula', type: 'number', get: (c) => c.cedula },
  { id: 'ingreso', label: 'Líder que ingresó', type: 'text', get: (c) => c.winner.name },
  { id: 'noingreso', label: 'Líder que no ingresó', type: 'text', get: (c) => c.loser.name },
]
const COORD_FIELDS = groupSortFields({ countLabel: 'Cantidad de cruces' })
const LEVELS = {
  grupos: { fields: COORD_FIELDS, initial: 'nombre' },
  orden: { fields: CLAIM_FIELDS, initial: 'fecha-desc' },
  orden2: { fields: CLAIM_FIELDS, initial: '' },
}

// Cruzado ingresado / no ingresado, a nivel de todo el sistema — misma idea que
// la tarjeta de Organización, pero exportable en bloque. Cada intento ya trae
// los dos lados (quién se quedó con la cédula y quién la intentó), así que
// "por coordinador" muestra las filas donde ESE coordinador aparece en
// cualquiera de los dos lados: sus ingresados Y sus no ingresados juntos.
function ClaimsSystemReport() {
  const [allConflicts, setConflicts] = useState([])
  const [allCoordinators, setCoordinators] = useState([])
  const [loading, setLoading] = useState(true)
  const [groupCode, setGroupCode] = useState('')

  const coordinators = useMemo(() => scopeByGroup({ coordinators: allCoordinators }, groupCode).coordinators, [allCoordinators, groupCode])
  // Un cruce cae en el grupo si CUALQUIERA de sus dos lados es de un coordinador del grupo.
  const conflicts = useMemo(() => {
    if (!groupCode) return allConflicts
    const inGroup = new Set(coordinators.map((c) => c.personCedula))
    return allConflicts.filter((c) => inGroup.has(c.winner.coordinatorCedula) || inGroup.has(c.loser.coordinatorCedula))
  }, [allConflicts, coordinators, groupCode])

  function handleGroupChange(code) {
    setGroupCode(code)
    setSelected(new Set())
  }

  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(new Set())
  const [format, setFormat] = useState('combined') // 'combined' | 'separate'
  const sort = useReportSort('claims', LEVELS)
  const claimSpecs = [sort.values.orden, sort.values.orden2]
  const sortClaims = (list) => sortRows(list, claimSpecs, CLAIM_FIELDS, (c) => c.cedula)

  useEffect(() => {
    Promise.all([api.get('/affiliates/claims'), api.get('/coordinators')]).then(([claimsRes, coordsRes]) => {
      setConflicts(claimsRes.data)
      setCoordinators(coordsRes.data)
      setLoading(false)
    })
  }, [])

  const filteredCoordinators = coordinators.filter((c) => {
    if (search === '') return true
    const fullName = `${c.person.firstName} ${c.person.lastName}`.toLowerCase()
    return fullName.includes(search.toLowerCase()) || c.personCedula.includes(search)
  })



  function conflictRow(c) {
    return {
      Cédula: c.cedula,
      Nombre: c.name,
      'Líder que ingresó': c.winner.name,
      'CC líder ingresó': c.winner.cedula ?? '',
      'Coordinador ingresó': c.winner.coordinatorName,
      'Líder que no ingresó': c.loser.name,
      'CC líder no ingresó': c.loser.cedula,
      'Coordinador no ingresó': c.loser.coordinatorName,
      Fecha: new Date(c.attemptedAt).toLocaleString('es-CO'),
    }
  }

  // Cruces donde el coordinador aparece de cualquier lado — ingresados o no ingresados
  function conflictsFor(coordinatorCedula) {
    return conflicts.filter(
      (c) => c.winner.coordinatorCedula === coordinatorCedula || c.loser.coordinatorCedula === coordinatorCedula,
    )
  }

  function buildCombinedRows() {
    const targetCedulas = new Set(selected)
    const relevant = conflicts.filter(
      (c) => targetCedulas.has(c.winner.coordinatorCedula) || targetCedulas.has(c.loser.coordinatorCedula),
    )
    const rows = sortClaims(relevant).map(conflictRow)
    if (rows.length > 0) {
      rows.push({
        Cédula: '', Nombre: 'TOTAL', 'Líder que ingresó': '', 'CC líder ingresó': '', 'Coordinador ingresó': '',
        'Líder que no ingresó': '', 'CC líder no ingresó': '', 'Coordinador no ingresó': '', Fecha: `${rows.length} cruces`,
      })
    }
    return rows
  }

  function buildGroups() {
    const targetCoordinators = sortRows(
      coordinators
        .filter((c) => selected.has(c.personCedula))
        .map((c) => ({ ...c, cedula: c.personCedula, count: conflictsFor(c.personCedula).length })),
      [sort.values.grupos],
      COORD_FIELDS,
      (c) => c.personCedula,
    )
    return targetCoordinators.map((coord) => {
      const coordName = `${coord.person.firstName} ${coord.person.lastName}`
      const relevant = conflictsFor(coord.personCedula)
      const rows = sortClaims(relevant).map(conflictRow)
      if (rows.length > 0) {
        rows.push({
          Cédula: '', Nombre: 'TOTAL', 'Líder que ingresó': '', 'CC líder ingresó': '', 'Coordinador ingresó': '',
          'Líder que no ingresó': '', 'CC líder no ingresó': '', 'Coordinador no ingresó': '', Fecha: `${rows.length} cruces`,
        })
      }
      return {
        sheetName: `${coordName} ${coord.personCedula.slice(-4)}`,
        sectionTitle: `Coordinador: ${coordName} (CC ${coord.personCedula}) — ${relevant.length} cruces`,
        rows,
      }
    })
  }

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToExcel(buildCombinedRows(), 'Cruces', `reporte_cruces_${todayStamp()}.xlsx`)
    } else {
      exportGroupedToExcel(buildGroups(), `reporte_cruces_${todayStamp()}.xlsx`)
    }
  }

  async function handleDownloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    const options = {
      subtitle: orderLine([
        ...(format === 'separate' ? [{ who: 'coordinadores', specs: [sort.values.grupos], fields: COORD_FIELDS }] : []),
        { who: format === 'separate' ? 'cruces' : undefined, specs: claimSpecs, fields: CLAIM_FIELDS },
      ]),
    }
    if (format === 'combined') {
      exportToPdf('Cruzado ingresado / no ingresado', buildCombinedRows(), `reporte_cruces_${todayStamp()}.pdf`, options)
    } else {
      exportGroupedToPdf('Cruzado ingresado / no ingresado', buildGroups(), `reporte_cruces_${todayStamp()}.pdf`, options)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div>
      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="font-medium text-gray-800 mb-1">Cruzado ingresado / no ingresado</p>
        <p className="text-xs text-gray-500 mb-3">
          Cédulas que más de un líder intentó subir: quién se la quedó (entró primero) y quién no. {conflicts.length} cruces en total{groupCode ? ' en este grupo' : ' en el sistema'}.
        </p>

        <div className="flex flex-wrap gap-2 mb-2">
          <GroupSelect value={groupCode} onChange={handleGroupChange} />
          <input
            type="text"
            placeholder="Buscar coordinador..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
        </div>

        <PersonPicker
          people={filteredCoordinators}
          selected={selected}
          onChange={setSelected}
          detail={(c) => `${conflictsFor(c.personCedula).length} cruces`}
        />

        <div className="flex gap-4 mb-3 text-sm">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="claimsFormat" checked={format === 'combined'} onChange={() => setFormat('combined')} className="accent-purple-600" />
            <span className="text-gray-700">Todo junto (una sola tabla)</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="claimsFormat" checked={format === 'separate'} onChange={() => setFormat('separate')} className="accent-purple-600" />
            <span className="text-gray-700">Por coordinador (hoja/página aparte)</span>
          </label>
        </div>

        <SortControls
          className="mb-3"
          sort={sort}
          rows={[
            ...(format === 'separate' ? [{ level: 'grupos', label: 'Coordinadores por', fields: COORD_FIELDS }] : []),
            { level: 'orden', label: format === 'separate' ? 'Cruces por' : 'Ordenar por', fields: CLAIM_FIELDS },
            { level: 'orden2', label: 'luego por', fields: CLAIM_FIELDS, optional: true },
          ]}
        />

        <div className="flex gap-2">
          <button
            onClick={handleDownloadExcel}
            disabled={selected.size === 0}
            className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            Ver Excel
          </button>
          <button
            onClick={handleDownloadPdf}
            disabled={selected.size === 0}
            className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
          >
            Ver PDF
          </button>
        </div>
      </div>
    </div>
  )
}

export default ClaimsSystemReport
