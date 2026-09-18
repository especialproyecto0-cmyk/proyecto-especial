import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { exportGroupedToExcel, exportGroupedToPdf, todayStamp } from '../utils/reportUtils.js'

const OTHER_LABEL = 'OTROS (fuera de Atlántico)'

function normalizeDept(value) {
  return (value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim()
}
function isAtlantico(departmentName) {
  return normalizeDept(departmentName).includes('ATLANTICO')
}

// El "expediente" completo de UN coordinador — junta en un solo archivo lo que
// hoy está repartido en varias pestañas (Resumen, Localidad, Puesto, No
// encontrados, Cruces), para no tener que pasar por cada una a mano cuando lo
// que se quiere es "todo de este coordinador". Reusa exportGroupedToExcel /
// exportGroupedToPdf tal cual: cada sección de abajo es una hoja de Excel o
// una página de PDF aparte.
function CoordinatorFullReport() {
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [selectedCedula, setSelectedCedula] = useState(null)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([api.get('/coordinators'), api.get('/leaders'), api.get('/affiliates')]).then(
      ([coordsRes, leadersRes, affiliatesRes]) => {
        setCoordinators(coordsRes.data)
        setLeaders(leadersRes.data)
        setAffiliates(affiliatesRes.data)
        setLoading(false)
      },
    )
  }, [])

  const filteredCoordinators = coordinators.filter((c) => {
    if (search === '') return true
    const fullName = `${c.person.firstName} ${c.person.lastName}`.toLowerCase()
    return fullName.includes(search.toLowerCase()) || c.personCedula.includes(search)
  })

  const selected = coordinators.find((c) => c.personCedula === selectedCedula) || null

  async function buildSections(coord) {
    const coordName = `${coord.person.firstName} ${coord.person.lastName}`
    const coordLeaders = leaders.filter((l) => l.coordinatorCedula === coord.personCedula)
    const coordAffiliates = affiliates.filter((a) => a.leader?.coordinator?.personCedula === coord.personCedula)

    // ---- Resumen: cada líder, con censo y estado de foto ----
    const resumenRows = coordLeaders.map((leader) => {
      const la = coordAffiliates.filter((a) => a.leaderCedula === leader.personCedula)
      return {
        Líder: `${leader.person.firstName} ${leader.person.lastName}`,
        'CC Líder': leader.personCedula,
        Afiliados: la.length,
        'En Censo': la.filter((a) => a.crossStatus === 'found').length,
        'No en Censo': la.filter((a) => a.crossStatus !== 'found').length,
        Aprobados: la.filter((a) => a.photoStatus === 'approved').length,
        Rechazados: la.filter((a) => a.photoStatus === 'rejected').length,
        'Por validar': la.filter((a) => a.photoStatus === 'uploaded').length,
        'Sin foto': la.filter((a) => a.photoStatus === 'pending').length,
      }
    })
    if (resumenRows.length > 0) {
      const sum = (key) => resumenRows.reduce((s, r) => s + r[key], 0)
      resumenRows.push({
        Líder: 'TOTAL', 'CC Líder': '',
        Afiliados: sum('Afiliados'), 'En Censo': sum('En Censo'), 'No en Censo': sum('No en Censo'),
        Aprobados: sum('Aprobados'), Rechazados: sum('Rechazados'), 'Por validar': sum('Por validar'), 'Sin foto': sum('Sin foto'),
      })
    }

    // ---- Por Localidad (solo Atlántico; resto a OTROS) ----
    const localityMap = new Map()
    let localityNotFound = 0
    coordAffiliates.forEach((a) => {
      if (a.crossStatus !== 'found') {
        localityNotFound++
        return
      }
      const key = isAtlantico(a.votingDepartment) ? (a.votingLocality || 'SIN LOCALIDAD') : OTHER_LABEL
      localityMap.set(key, (localityMap.get(key) || 0) + 1)
    })
    const localidadRows = Array.from(localityMap.entries())
      .map(([Localidad, Cantidad]) => ({ Localidad, Cantidad }))
      .sort((a, b) => b.Cantidad - a.Cantidad)
    if (localityNotFound > 0) localidadRows.push({ Localidad: '(No encontrados en censo)', Cantidad: localityNotFound })

    // ---- Por Puesto de votación ----
    const placeMap = new Map()
    coordAffiliates.forEach((a) => {
      if (a.crossStatus !== 'found' || !a.votingPlace) return
      if (!placeMap.has(a.votingPlace)) {
        placeMap.set(a.votingPlace, { Puesto: a.votingPlace, Municipio: a.votingMunicipality, Cantidad: 0 })
      }
      placeMap.get(a.votingPlace).Cantidad++
    })
    const puestoRows = Array.from(placeMap.values()).sort((a, b) => b.Cantidad - a.Cantidad)

    // ---- No encontrados en censo ----
    const noEncontradosRows = coordAffiliates
      .filter((a) => a.crossStatus === 'not_found')
      .map((a) => ({
        'CC Afiliado': a.personCedula,
        Nombre: `${a.person.firstName} ${a.person.lastName}`,
        Teléfono: a.person.phone || '',
        Líder: a.leader?.person ? `${a.leader.person.firstName} ${a.leader.person.lastName}` : '',
      }))
    const notCrossedCount = coordAffiliates.filter((a) => a.crossStatus === 'not_crossed').length
    if (notCrossedCount > 0) {
      noEncontradosRows.push({
        'CC Afiliado': '', Nombre: `(+ ${notCrossedCount} aún sin cruzar — corre "Cruzar Censo")`, Teléfono: '', Líder: '',
      })
    }

    // ---- Cruces (cruzado ingresado / no ingresado) ----
    const claimsRes = await api.get(`/affiliates/claims/by-coordinator/${coord.personCedula}`)
    const cruceRows = [
      ...claimsRes.data.ingresados.map((e) => ({
        Tipo: 'Cruzado ingresado', Cédula: e.cedula, Nombre: e.name,
        Detalle: `Líder ${e.leader?.name || '—'} — lo intentaron: ${e.otherLeaders.map((l) => l.name).join(', ')}`,
      })),
      ...claimsRes.data.noIngresados.map((e) => ({
        Tipo: 'Cruzado no ingresado', Cédula: e.cedula, Nombre: e.name,
        Detalle: `Ya es de ${e.owner.name}${e.owner.coordinatorName ? ` (coordinador ${e.owner.coordinatorName})` : ''}`,
      })),
    ]

    // ---- Detalle completo de afiliados ----
    const detalleRows = coordAffiliates.map((a) => ({
      'CC Afiliado': a.personCedula,
      Nombre: `${a.person.firstName} ${a.person.lastName}`,
      Teléfono: a.person.phone || '',
      Líder: a.leader?.person ? `${a.leader.person.firstName} ${a.leader.person.lastName}` : '',
      'Estado foto': a.photoStatus,
      Censo: a.crossStatus,
      Puesto: a.votingPlace || '',
      Localidad: a.votingLocality || '',
      Municipio: a.votingMunicipality || '',
      Mesa: a.votingTable || '',
    }))

    return [
      { sheetName: 'Resumen', sectionTitle: `${coordName} — Resumen por líder`, rows: resumenRows },
      { sheetName: 'Por Localidad', sectionTitle: `${coordName} — Por Localidad`, rows: localidadRows },
      { sheetName: 'Por Puesto', sectionTitle: `${coordName} — Por Puesto de votación`, rows: puestoRows },
      { sheetName: 'No encontrados', sectionTitle: `${coordName} — No encontrados en censo`, rows: noEncontradosRows },
      { sheetName: 'Cruces', sectionTitle: `${coordName} — Cruzado ingresado / no ingresado`, rows: cruceRows },
      { sheetName: 'Detalle afiliados', sectionTitle: `${coordName} — Todos los afiliados`, rows: detalleRows },
    ]
  }

  async function handleDownload(kind) {
    if (!selected) return
    setGenerating(true)
    setError('')
    try {
      const sections = await buildSections(selected)
      const coordName = `${selected.person.firstName} ${selected.person.lastName}`.replace(/\s+/g, '_')
      const filename = `informe_${coordName}_${todayStamp()}`
      if (kind === 'excel') exportGroupedToExcel(sections, `${filename}.xlsx`)
      else exportGroupedToPdf(`Informe general — ${selected.person.firstName} ${selected.person.lastName}`, sections, `${filename}.pdf`)
    } catch {
      setError('No se pudo generar el informe completo')
    } finally {
      setGenerating(false)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Informe General por Coordinador</p>
      <p className="text-xs text-gray-500 mb-3">
        Elige UN coordinador y baja todo lo suyo en un solo archivo: resumen, censo, localidad, puesto, no
        encontrados y cruces — sin pasar pestaña por pestaña.
      </p>

      <input
        type="text"
        placeholder="Buscar coordinador..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      <div className="max-h-56 overflow-y-auto space-y-1 mb-3 border border-gray-100 rounded p-2">
        {filteredCoordinators.map((c) => (
          <label
            key={c.personCedula}
            className={`flex items-center gap-2 text-sm py-1.5 px-2 rounded cursor-pointer ${
              selectedCedula === c.personCedula ? 'bg-purple-50' : 'hover:bg-gray-50'
            }`}
          >
            <input
              type="radio"
              name="coordinatorFullReport"
              checked={selectedCedula === c.personCedula}
              onChange={() => setSelectedCedula(c.personCedula)}
              className="accent-purple-600"
            />
            <span className="text-gray-700">
              {c.person.firstName} {c.person.lastName}
            </span>
            <span className="text-gray-400 text-xs">CC {c.personCedula}</span>
          </label>
        ))}
      </div>

      {error && <p className="text-sm text-red-600 mb-2">{error}</p>}

      <div className="flex gap-2">
        <button
          onClick={() => handleDownload('excel')}
          disabled={!selected || generating}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {generating ? 'Generando...' : 'Descargar Excel (todo en hojas)'}
        </button>
        <button
          onClick={() => handleDownload('pdf')}
          disabled={!selected || generating}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          {generating ? 'Generando...' : 'Descargar PDF (todo en páginas)'}
        </button>
      </div>
    </div>
  )
}

export default CoordinatorFullReport
