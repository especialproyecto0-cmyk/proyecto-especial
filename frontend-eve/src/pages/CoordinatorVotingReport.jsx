import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import { FichaLink } from './PersonLink.jsx'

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

  useEffect(() => {
    Promise.all([api.get('/coordinators'), api.get('/affiliates')]).then(([coordsRes, affiliatesRes]) => {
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

  function toggle(cedula) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  }

  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev)
      const allSelected = filteredCoordinators.every((c) => next.has(c.personCedula))
      filteredCoordinators.forEach((c) => {
        if (allSelected) next.delete(c.personCedula)
        else next.add(c.personCedula)
      })
      return next
    })
  }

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
      if (!map.has(key)) map.set(key, { place, municipality: a.votingMunicipality, count: 0 })
      map.get(key).count++
    })

    const rows = Array.from(map.values()).sort((a, b) => b.count - a.count)
    return { rows, notFound }
  }

  function buildCombinedRows() {
    const targets = coordinators.filter((c) => selected.has(c.personCedula))
    const rows = []
    let counter = 0

    targets.forEach((coord) => {
      const coordName = `${coord.person.firstName} ${coord.person.lastName}`
      const { rows: dist, notFound } = votingDistribution(affiliatesOf(coord.personCedula))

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
          'Puesto de Votación': '(Sin censo: no encontrados o sin cruzar)',
          Municipio: '',
          Cantidad: notFound,
        })
      }
    })

    return rows
  }

  function buildGroups() {
    const targets = coordinators.filter((c) => selected.has(c.personCedula))

    return targets.map((coord) => {
      const coordName = `${coord.person.firstName} ${coord.person.lastName}`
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
          'Puesto de Votación': '(Sin censo: no encontrados o sin cruzar)',
          Municipio: '',
          Cantidad: notFound,
        })
      }

      return {
        sheetName: `${coordName} ${coord.personCedula.slice(-4)}`,
        sectionTitle: `Coordinador: ${coordName} (CC ${coord.personCedula}) — dónde vota su gente`,
        rows,
      }
    })
  }

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToExcel(buildCombinedRows(), 'Por Coordinador', `votacion_por_coordinador_${todayStamp()}.xlsx`)
    } else {
      exportGroupedToExcel(buildGroups(), `votacion_por_coordinador_${todayStamp()}.xlsx`)
    }
  }

  async function handleDownloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToPdf('Dónde Vota la Gente de Cada Coordinador', buildCombinedRows(), `votacion_por_coordinador_${todayStamp()}.pdf`)
    } else {
      exportGroupedToPdf('Dónde Vota la Gente de Cada Coordinador', buildGroups(), `votacion_por_coordinador_${todayStamp()}.pdf`)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Dónde vota la gente de cada Coordinador</p>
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

      <div className="flex justify-between items-center mb-2">
        <p className="text-xs text-gray-500">{selected.size} seleccionados</p>
        <button onClick={toggleAll} className="text-xs text-purple-600 hover:underline">
          {filteredCoordinators.every((c) => selected.has(c.personCedula)) && filteredCoordinators.length > 0
            ? 'Deseleccionar todos'
            : 'Seleccionar todos'}
        </button>
      </div>

      <div className="max-h-48 overflow-y-auto space-y-1 mb-3 border border-gray-100 rounded p-2">
        {filteredCoordinators.map((c) => (
          <label key={c.personCedula} className="flex items-center gap-2 text-sm py-1 cursor-pointer hover:bg-gray-50 rounded px-1">
            <input
              type="checkbox"
              checked={selected.has(c.personCedula)}
              onChange={() => toggle(c.personCedula)}
              className="accent-purple-600"
            />
            <span className="text-gray-700">
              {c.person.firstName} {c.person.lastName}
            </span>
            <span className="text-gray-400 text-xs">CC {c.personCedula}</span>
            <FichaLink cedula={c.personCedula} />
          </label>
        ))}
      </div>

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

      <div className="flex gap-2">
        <button
          onClick={handleDownloadExcel}
          disabled={selected.size === 0}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Descargar Excel
        </button>
        <button
          onClick={handleDownloadPdf}
          disabled={selected.size === 0}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          Descargar PDF
        </button>
      </div>
    </div>
  )
}

export default CoordinatorVotingReport