import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import { FichaLink } from './PersonLink.jsx'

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
    const rows = relevant.map(conflictRow)
    if (rows.length > 0) {
      rows.push({
        Cédula: '', Nombre: 'TOTAL', 'Líder que ingresó': '', 'CC líder ingresó': '', 'Coordinador ingresó': '',
        'Líder que no ingresó': '', 'CC líder no ingresó': '', 'Coordinador no ingresó': '', Fecha: `${rows.length} cruces`,
      })
    }
    return rows
  }

  function buildGroups() {
    const targetCoordinators = coordinators.filter((c) => selected.has(c.personCedula))
    return targetCoordinators.map((coord) => {
      const coordName = `${coord.person.firstName} ${coord.person.lastName}`
      const relevant = conflictsFor(coord.personCedula)
      const rows = relevant.map(conflictRow)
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
    if (format === 'combined') {
      exportToPdf('Cruzado ingresado / no ingresado', buildCombinedRows(), `reporte_cruces_${todayStamp()}.pdf`)
    } else {
      exportGroupedToPdf('Cruzado ingresado / no ingresado', buildGroups(), `reporte_cruces_${todayStamp()}.pdf`)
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
              <span className="text-gray-400 text-xs">CC {c.personCedula} · {conflictsFor(c.personCedula).length} cruces</span>
              <FichaLink cedula={c.personCedula} />
            </label>
          ))}
        </div>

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
    </div>
  )
}

export default ClaimsSystemReport
