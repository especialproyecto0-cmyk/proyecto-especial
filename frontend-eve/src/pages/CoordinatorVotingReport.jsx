import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import PersonPicker from './PersonPicker.jsx'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personName, sortRows } from '../utils/reportSort.js'
import { countSortFields, groupSortFields, orderLine } from '../utils/reportSortFields.js'

const NO_CENSUS_LABEL = '(Sin censo: no encontrados o sin cruzar)'

// Orden: los coordinadores elegidos, y los puestos de cada uno
const COORD_FIELDS = groupSortFields()
const PLACE_FIELDS = countSortFields('Puesto', { municipality: true })
const SORT_LEVELS = {
  grupos: { fields: COORD_FIELDS, initial: 'nombre' },
  orden: { fields: PLACE_FIELDS, initial: 'cantidad-desc' },
}

function CoordinatorVotingReport() {
  const [allCoordinators, setCoordinators] = useState([])
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [groupCode, setGroupCode] = useState('')

  const coordinators = useMemo(() => scopeByGroup({ coordinators: allCoordinators }, groupCode).coordinators, [allCoordinators, groupCode])

  function handleGroupChange(code) {
    setGroupCode(code)
    setSelected(new Set())
  }
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(new Set())
  const [format, setFormat] = useState('combined')
  const sort = useReportSort('byCoordinatorVoting', SORT_LEVELS)
  const coordByLastName = lastNameFirst([sort.values.grupos])

  useEffect(() => {
    Promise.all([api.get('/coordinators'), getReportAffiliates(api, { set: 'conteos' })]).then(([coordsRes, affiliatesRes]) => {
      setCoordinators(coordsRes.data)
      setAffiliates(affiliatesRes.data)
      setLoading(false)
    })
  }, [])

  const filteredCoordinators = coordinators.filter((c) => {
    if (search === '') return true
    const fullName = `${c.person.firstName} ${c.person.lastName}`.toLowerCase()
    return fullName.includes(search.toLowerCase()) || c.personCedula.includes(search)
  })



  // Afiliados de un coordinador puntual: recorre la cadena a.leader.coordinator.personCedula
  function affiliatesOf(coordinatorCedula) {
    return affiliates.filter((a) => a.leader?.coordinator?.personCedula === coordinatorCedula)
  }

  // Agrupa los afiliados de un coordinador por Puesto de votación, ordenado de mayor a menor
  function votingDistribution(coordAffiliates) {
    const map = new Map()
    let notFound = 0

    coordAffiliates.forEach((a) => {
      if (a.crossStatus !== 'found') {
        notFound++
        return
      }
      const place = a.votingPlace || 'Sin puesto'
      const key = `${a.votingMunicipality ?? ''}|${place}`
      if (!map.has(key)) map.set(key, { place, name: place, municipality: a.votingMunicipality, count: 0 })
      map.get(key).count++
    })

    const rows = sortRows(Array.from(map.values()), [sort.values.orden], PLACE_FIELDS)
    return { rows, notFound }
  }

  // Los coordinadores elegidos, en el orden elegido
  function orderedTargets() {
    return sortRows(
      coordinators
        .filter((c) => selected.has(c.personCedula))
        .map((c) => ({ ...c, cedula: c.personCedula, count: affiliatesOf(c.personCedula).length })),
      [sort.values.grupos],
      COORD_FIELDS,
      (c) => c.personCedula,
    )
  }

  function buildCombinedRows() {
    const targets = orderedTargets()
    const rows = []
    let counter = 0
    let grand = 0

    targets.forEach((coord) => {
      const coordName = personName(coord.person, coordByLastName)
      const { rows: dist, notFound } = votingDistribution(affiliatesOf(coord.personCedula))
      const sub = dist.reduce((sum, d) => sum + d.count, 0) + notFound
      grand += sub

      dist.forEach((d) => {
        counter++
        rows.push({
          '#': counter,
          'CC Coordinador': coord.personCedula,
          'Nombre Coordinador': coordName,
          'Puesto de Votación': d.place,
          Municipio: d.municipality,
          Cantidad: d.count,
        })
      })

      if (notFound > 0) {
        counter++
        rows.push({
          '#': counter,
          'CC Coordinador': coord.personCedula,
          'Nombre Coordinador': coordName,
          'Puesto de Votación': NO_CENSUS_LABEL,
          Municipio: '',
          Cantidad: notFound,
        })
      }
      if (targets.length > 1 && sub > 0) {
        rows.push({ '#': '', 'CC Coordinador': '', 'Nombre Coordinador': coordName, 'Puesto de Votación': 'Subtotal', Municipio: '', Cantidad: sub })
      }
    })

    if (rows.length > 0) {
      rows.push({
        '#': '',
        'CC Coordinador': '',
        'Nombre Coordinador': targets.length > 1 ? 'TOTAL GENERAL' : '',
        'Puesto de Votación': targets.length > 1 ? '' : 'TOTAL',
        Municipio: '',
        Cantidad: grand,
      })
    }
    return rows
  }

  function buildGroups() {
    return orderedTargets().map((coord) => {
      const coordName = personName(coord.person, coordByLastName)
      const { rows: dist, notFound } = votingDistribution(affiliatesOf(coord.personCedula))

      const rows = dist.map((d, index) => ({
        '#': index + 1,
        'Puesto de Votación': d.place,
        Municipio: d.municipality,
        Cantidad: d.count,
      }))

      if (notFound > 0) {
        rows.push({
          '#': rows.length + 1,
          'Puesto de Votación': NO_CENSUS_LABEL,
          Municipio: '',
          Cantidad: notFound,
        })
      }
      if (rows.length > 0) {
        rows.push({ '#': '', 'Puesto de Votación': 'TOTAL', Municipio: '', Cantidad: rows.reduce((sum, r) => sum + r.Cantidad, 0) })
      }

      return {
        sheetName: `${coordName} ${coord.personCedula.slice(-4)}`,
        sectionTitle: `Coordinador: ${coordName} (CC ${coord.personCedula}) — puestos de votación de sus afiliados`,
        rows,
      }
    })
  }

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToExcel(buildCombinedRows(), 'Puestos por Coordinador', `puestos_por_coordinador_${todayStamp()}.xlsx`)
    } else {
      exportGroupedToExcel(buildGroups(), `puestos_por_coordinador_${todayStamp()}.xlsx`)
    }
  }

  async function handleDownloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    const options = {
      subtitle: orderLine([
        { who: 'coordinadores', specs: [sort.values.grupos], fields: COORD_FIELDS },
        { who: 'puestos', specs: [sort.values.orden], fields: PLACE_FIELDS },
      ]),
    }
    if (format === 'combined') {
      exportToPdf('Puestos de Votación por Coordinador', buildCombinedRows(), `puestos_por_coordinador_${todayStamp()}.pdf`, options)
    } else {
      exportGroupedToPdf('Puestos de Votación por Coordinador', buildGroups(), `puestos_por_coordinador_${todayStamp()}.pdf`, options)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Puestos de votación por Coordinador</p>
      <p className="text-xs text-gray-500 mb-3">
        Elige uno, varios o todos los coordinadores, y ve cómo se distribuyen sus afiliados por puesto de votación.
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

      <PersonPicker people={filteredCoordinators} selected={selected} onChange={setSelected} />

      <div className="flex gap-4 mb-3 text-sm">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="votingFormat" checked={format === 'combined'} onChange={() => setFormat('combined')} className="accent-purple-600" />
          <span className="text-gray-700">Todo junto</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="votingFormat" checked={format === 'separate'} onChange={() => setFormat('separate')} className="accent-purple-600" />
          <span className="text-gray-700">Por coordinador (hoja/página aparte)</span>
        </label>
      </div>

      <SortControls
        className="mb-3"
        sort={sort}
        rows={[
          { level: 'grupos', label: 'Coordinadores por', fields: COORD_FIELDS },
          { level: 'orden', label: 'Puestos por', fields: PLACE_FIELDS },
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
  )
}

export default CoordinatorVotingReport