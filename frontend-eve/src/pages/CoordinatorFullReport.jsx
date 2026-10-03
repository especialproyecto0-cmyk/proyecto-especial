import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import { FichaLink } from './PersonLink.jsx'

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

// El "expediente" completo de uno, varios o todos los coordinadores — junta en
// un solo archivo lo que hoy está repartido en varias pestañas (Resumen,
// Localidad, Puesto, No encontrados, Cruces), para no tener que pasar por cada
// una a mano. Con varios coordinadores elegidos, cada sección trae a TODOS
// juntos (con columna Coordinador y su subtotal) — no un archivo aparte por
// cada uno. Reusa exportGroupedToExcel/exportGroupedToPdf: cada sección de
// abajo es una hoja de Excel o una página de PDF.
function CoordinatorFullReport() {
  const [allCoordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(new Set())
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [groupCode, setGroupCode] = useState('')

  const coordinators = useMemo(() => scopeByGroup({ coordinators: allCoordinators }, groupCode).coordinators, [allCoordinators, groupCode])

  function handleGroupChange(code) {
    setGroupCode(code)
    setSelected(new Set())
  }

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

  async function buildSections(targetCoordinators) {
    const resumenRows = []
    const localidadMap = new Map() // "Coordinador||Localidad" -> {Coordinador, Localidad, Cantidad}
    const puestoMap = new Map() // "Coordinador||Puesto" -> {Coordinador, Puesto, Municipio, Cantidad}
    const noEncontradosRows = []
    const cruceRows = []

    for (const coord of targetCoordinators) {
      const coordName = `${coord.person.firstName} ${coord.person.lastName}`
      const coordLeaders = leaders.filter((l) => l.coordinatorCedula === coord.personCedula)
      const coordAffiliates = affiliates.filter((a) => a.leader?.coordinator?.personCedula === coord.personCedula)

      // ---- Resumen: cada líder, con censo y estado de foto ----
      const leaderRows = coordLeaders.map((leader) => {
        const la = coordAffiliates.filter((a) => a.leaderCedula === leader.personCedula)
        return {
          Coordinador: coordName,
          Líder: `${leader.person.firstName} ${leader.person.lastName}`,
          Afiliados: la.length,
          'En Censo': la.filter((a) => a.crossStatus === 'found').length,
          'No en Censo': la.filter((a) => a.crossStatus !== 'found').length,
          Aprobados: la.filter((a) => a.photoStatus === 'approved').length,
          Rechazados: la.filter((a) => a.photoStatus === 'rejected').length,
          'Por validar': la.filter((a) => a.photoStatus === 'uploaded').length,
          'Sin foto': la.filter((a) => a.photoStatus === 'pending').length,
        }
      })
      resumenRows.push(...leaderRows)
      if (leaderRows.length > 0) {
        const sum = (key) => leaderRows.reduce((s, r) => s + r[key], 0)
        resumenRows.push({
          Coordinador: coordName, Líder: targetCoordinators.length > 1 ? 'Subtotal' : 'TOTAL',
          Afiliados: sum('Afiliados'), 'En Censo': sum('En Censo'), 'No en Censo': sum('No en Censo'),
          Aprobados: sum('Aprobados'), Rechazados: sum('Rechazados'), 'Por validar': sum('Por validar'), 'Sin foto': sum('Sin foto'),
        })
      }

      // ---- Por Localidad (solo Atlántico; resto a OTROS) ----
      coordAffiliates.forEach((a) => {
        if (a.crossStatus !== 'found') {
          const label = '(Sin censo: no encontrados o sin cruzar)'
          const key = `${coord.personCedula}||${label}`
          if (!localidadMap.has(key)) localidadMap.set(key, { Coordinador: coordName, Localidad: label, Cantidad: 0 })
          localidadMap.get(key).Cantidad++
          return
        }
        const locality = isAtlantico(a.votingDepartment) ? (a.votingLocality || 'SIN LOCALIDAD') : OTHER_LABEL
        const key = `${coord.personCedula}||${locality}`
        if (!localidadMap.has(key)) localidadMap.set(key, { Coordinador: coordName, Localidad: locality, Cantidad: 0 })
        localidadMap.get(key).Cantidad++
      })

      // ---- Por Puesto de votación ----
      coordAffiliates.forEach((a) => {
        if (a.crossStatus !== 'found' || !a.votingPlace) return
        const key = `${coord.personCedula}||${a.votingMunicipality ?? ''}||${a.votingPlace}`
        if (!puestoMap.has(key)) {
          puestoMap.set(key, { Coordinador: coordName, Puesto: a.votingPlace, Municipio: a.votingMunicipality, Cantidad: 0 })
        }
        puestoMap.get(key).Cantidad++
      })

      // ---- No encontrados en censo ----
      coordAffiliates
        .filter((a) => a.crossStatus === 'not_found')
        .forEach((a) => {
          noEncontradosRows.push({
            Coordinador: coordName,
            'CC Afiliado': a.personCedula,
            Nombre: `${a.person.firstName} ${a.person.lastName}`,
            Teléfono: a.person.phone || '',
            Líder: a.leader?.person ? `${a.leader.person.firstName} ${a.leader.person.lastName}` : '',
          })
        })
      const notCrossedCount = coordAffiliates.filter((a) => a.crossStatus === 'not_crossed').length
      if (notCrossedCount > 0) {
        noEncontradosRows.push({
          Coordinador: coordName, 'CC Afiliado': '',
          Nombre: `(+ ${notCrossedCount} aún sin cruzar — corre "Cruzar Censo")`, Teléfono: '', Líder: '',
        })
      }

      // ---- Cruces (cruzado ingresado / no ingresado) ----
      const claimsRes = await api.get(`/affiliates/claims/by-coordinator/${coord.personCedula}`)
      claimsRes.data.ingresados.forEach((e) => {
        cruceRows.push({
          Coordinador: coordName, Tipo: 'Cruzado ingresado', Cédula: e.cedula, Nombre: e.name,
          Detalle: `Líder ${e.leader?.name || '—'} — lo intentaron: ${e.otherLeaders.map((l) => l.name).join(', ')}`,
        })
      })
      claimsRes.data.noIngresados.forEach((e) => {
        cruceRows.push({
          Coordinador: coordName, Tipo: 'Cruzado no ingresado', Cédula: e.cedula, Nombre: e.name,
          Detalle: `Ya es de ${e.owner.name}${e.owner.coordinatorName ? ` (coordinador ${e.owner.coordinatorName})` : ''}`,
        })
      })
    }

    if (targetCoordinators.length > 1 && resumenRows.length > 0) {
      const sum = (key) => resumenRows.filter((r) => r.Líder !== 'Subtotal').reduce((s, r) => s + r[key], 0)
      resumenRows.push({
        Coordinador: 'TOTAL GENERAL', Líder: '',
        Afiliados: sum('Afiliados'), 'En Censo': sum('En Censo'), 'No en Censo': sum('No en Censo'),
        Aprobados: sum('Aprobados'), Rechazados: sum('Rechazados'), 'Por validar': sum('Por validar'), 'Sin foto': sum('Sin foto'),
      })
    }

    const localidadRows = Array.from(localidadMap.values()).sort((a, b) => b.Cantidad - a.Cantidad)
    const puestoRows = Array.from(puestoMap.values()).sort((a, b) => b.Cantidad - a.Cantidad)

    // Con un solo coordinador, la columna "Coordinador" no aporta nada — se quita
    const dropCoordCol = (rows) =>
      targetCoordinators.length > 1
        ? rows
        : rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'Coordinador')))

    return [
      { sheetName: 'Resumen', sectionTitle: 'Resumen por líder', rows: dropCoordCol(resumenRows) },
      { sheetName: 'Por Localidad', sectionTitle: 'Por Localidad', rows: dropCoordCol(localidadRows) },
      { sheetName: 'Por Puesto', sectionTitle: 'Por Puesto de votación', rows: dropCoordCol(puestoRows) },
      { sheetName: 'No encontrados', sectionTitle: 'No encontrados en censo', rows: dropCoordCol(noEncontradosRows) },
      { sheetName: 'Cruces', sectionTitle: 'Cruzado ingresado / no ingresado', rows: dropCoordCol(cruceRows) },
    ]
  }

  async function handleDownload(kind) {
    const targetCoordinators = coordinators.filter((c) => selected.has(c.personCedula))
    if (targetCoordinators.length === 0) return
    setGenerating(true)
    setError('')
    try {
      const sections = await buildSections(targetCoordinators)
      const { exportGroupedToExcel, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
      const label =
        targetCoordinators.length === 1
          ? `${targetCoordinators[0].person.firstName}_${targetCoordinators[0].person.lastName}`
          : `${targetCoordinators.length}_coordinadores`
      const filename = `informe_${label}_${todayStamp()}`
      const title =
        targetCoordinators.length === 1
          ? `Informe general — ${targetCoordinators[0].person.firstName} ${targetCoordinators[0].person.lastName}`
          : `Informe general — ${targetCoordinators.length} coordinadores`
      if (kind === 'excel') exportGroupedToExcel(sections, `${filename}.xlsx`)
      else exportGroupedToPdf(title, sections, `${filename}.pdf`)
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
        Elige uno, varios o todos los coordinadores y baja todo lo suyo en un solo archivo: resumen, censo,
        localidad, puesto, no encontrados y cruces — sin pasar pestaña por pestaña.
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

      <div className="max-h-56 overflow-y-auto space-y-1 mb-3 border border-gray-100 rounded p-2">
        {filteredCoordinators.map((c) => (
          <label key={c.personCedula} className="flex items-center gap-2 text-sm py-1.5 px-2 rounded cursor-pointer hover:bg-gray-50">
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

      {error && <p className="text-sm text-red-600 mb-2">{error}</p>}

      <div className="flex gap-2">
        <button
          onClick={() => handleDownload('excel')}
          disabled={selected.size === 0 || generating}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {generating ? 'Generando...' : 'Descargar Excel (todo en hojas)'}
        </button>
        <button
          onClick={() => handleDownload('pdf')}
          disabled={selected.size === 0 || generating}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          {generating ? 'Generando...' : 'Descargar PDF (todo en páginas)'}
        </button>
      </div>
    </div>
  )
}

export default CoordinatorFullReport
