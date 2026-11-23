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

const OTHER_LABEL = 'OTROS (fuera de Atlántico)'
const NO_CENSUS_LABEL = '(Sin censo: no encontrados o sin cruzar)'

// Orden: los coordinadores elegidos, y las localidades de cada uno
const COORD_FIELDS = groupSortFields()
const PLACE_FIELDS = countSortFields('Localidad')
const SORT_LEVELS = {
  grupos: { fields: COORD_FIELDS, initial: 'nombre' },
  orden: { fields: PLACE_FIELDS, initial: 'cantidad-desc' },
}

// Quita tildes y pasa a mayúsculas, para comparar "Atlántico" == "ATLANTICO" == "Atlantico"
// sin depender de cómo haya quedado escrito exactamente en el divipol.dbf
function normalizeDept(value) {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim()
}

function isAtlantico(departmentName) {
  return normalizeDept(departmentName).includes('ATLANTICO')
}

// Cuántos afiliados de cada Coordinador quedaron en cada Localidad del Atlántico.
// Todo lo que caiga fuera de Atlántico se agrupa en "OTROS", ya que solo interesa el detalle local.
function CoordinatorLocalityReport() {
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
  const sort = useReportSort('locality', SORT_LEVELS)
  const coordByLastName = lastNameFirst([sort.values.grupos])

  useEffect(() => {
    Promise.all([api.get('/coordinators'), getReportAffiliates(api, { set: 'resumen' })]).then(([coordsRes, affiliatesRes]) => {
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

  // Agrupa los afiliados de un coordinador por Localidad — solo Atlántico, el resto a "OTROS"
  function localityDistribution(coordAffiliates) {
    const map = new Map()
    let notFound = 0

    coordAffiliates.forEach((a) => {
      if (a.crossStatus !== 'found') {
        notFound++
        return
      }
      const key = isAtlantico(a.votingDepartment) ? (a.votingLocality || 'SIN LOCALIDAD') : OTHER_LABEL
      map.set(key, (map.get(key) || 0) + 1)
    })

    // Los que no están en el censo van siempre al final, ordenes como ordenes
    return sortRows(
      Array.from(map.entries()).map(([locality, count]) => ({ locality, name: locality, count })),
      [sort.values.orden],
      PLACE_FIELDS,
    ).concat(notFound > 0 ? [{ locality: NO_CENSUS_LABEL, count: notFound }] : [])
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
      const dist = localityDistribution(affiliatesOf(coord.personCedula))
      const sub = dist.reduce((sum, d) => sum + d.count, 0)
      grand += sub

      dist.forEach((d) => {
        counter++
        rows.push({
          '#': counter,
          'CC Coordinador': coord.personCedula,
          'Nombre Coordinador': coordName,
          Localidad: d.locality,
          Cantidad: d.count,
        })
      })
      if (targets.length > 1 && dist.length > 0) {
        rows.push({ '#': '', 'CC Coordinador': '', 'Nombre Coordinador': coordName, Localidad: 'Subtotal', Cantidad: sub })
      }
    })

    if (rows.length > 0) {
      rows.push({ '#': '', 'CC Coordinador': '', 'Nombre Coordinador': targets.length > 1 ? 'TOTAL GENERAL' : '', Localidad: targets.length > 1 ? '' : 'TOTAL', Cantidad: grand })
    }
    return rows
  }

  function buildGroups() {
    return orderedTargets().map((coord) => {
      const coordName = personName(coord.person, coordByLastName)
      const dist = localityDistribution(affiliatesOf(coord.personCedula))

      const rows = dist.map((d, index) => ({
        '#': index + 1,
        Localidad: d.locality,
        Cantidad: d.count,
      }))
      if (rows.length > 0) {
        rows.push({ '#': '', Localidad: 'TOTAL', Cantidad: dist.reduce((sum, d) => sum + d.count, 0) })
      }

      return {
        sheetName: `${coordName} ${coord.personCedula.slice(-4)}`,
        sectionTitle: `Coordinador: ${coordName} (CC ${coord.personCedula}) — por Localidad`,
        rows,
      }
    })
  }

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToExcel(buildCombinedRows(), 'Por Localidad', `coordinador_por_localidad_${todayStamp()}.xlsx`)
    } else {
      exportGroupedToExcel(buildGroups(), `coordinador_por_localidad_${todayStamp()}.xlsx`)
    }
  }

  async function handleDownloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    const options = {
      subtitle: orderLine([
        { who: 'coordinadores', specs: [sort.values.grupos], fields: COORD_FIELDS },
        { who: 'localidades', specs: [sort.values.orden], fields: PLACE_FIELDS },
      ]),
    }
    if (format === 'combined') {
      exportToPdf('Afiliados por Localidad, por Coordinador', buildCombinedRows(), `coordinador_por_localidad_${todayStamp()}.pdf`, options)
    } else {
      exportGroupedToPdf('Afiliados por Localidad, por Coordinador', buildGroups(), `coordinador_por_localidad_${todayStamp()}.pdf`, options)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Coordinador por Localidad</p>
      <p className="text-xs text-gray-500 mb-3">
        Elige uno, varios o todos los coordinadores. Solo se detalla Atlántico — todo lo demás cae en "{OTHER_LABEL}".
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
          <input type="radio" name="localityFormat" checked={format === 'combined'} onChange={() => setFormat('combined')} className="accent-purple-600" />
          <span className="text-gray-700">Todo junto</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="localityFormat" checked={format === 'separate'} onChange={() => setFormat('separate')} className="accent-purple-600" />
          <span className="text-gray-700">Por coordinador (hoja/página aparte)</span>
        </label>
      </div>

      <SortControls
        className="mb-3"
        sort={sort}
        rows={[
          { level: 'grupos', label: 'Coordinadores por', fields: COORD_FIELDS },
          { level: 'orden', label: 'Localidades por', fields: PLACE_FIELDS },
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

export default CoordinatorLocalityReport