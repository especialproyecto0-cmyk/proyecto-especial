import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import { FichaLink } from './PersonLink.jsx'

function LeadersReport() {
  const [allLeaders, setLeaders] = useState([])
  const [allAffiliates, setAffiliates] = useState([])
  const [allCoordinators, setCoordinators] = useState([])
  const [loading, setLoading] = useState(true)
  const [groupCode, setGroupCode] = useState('')

  const { coordinators, leaders, affiliates } = useMemo(
    () => scopeByGroup({ coordinators: allCoordinators, leaders: allLeaders, affiliates: allAffiliates }, groupCode),
    [allCoordinators, allLeaders, allAffiliates, groupCode],
  )

  function handleGroupChange(code) {
    setGroupCode(code)
    setCoordinatorFilter('todos')
    setSelected(new Set())
  }

  const [search, setSearch] = useState('')
  const [coordinatorFilter, setCoordinatorFilter] = useState('todos')
  const [selected, setSelected] = useState(new Set())
  const [format, setFormat] = useState('combined')

  useEffect(() => {
    Promise.all([api.get('/leaders'), api.get('/affiliates'), api.get('/coordinators')]).then(
      ([leadersRes, affiliatesRes, coordsRes]) => {
        setLeaders(leadersRes.data)
        setAffiliates(affiliatesRes.data)
        setCoordinators(coordsRes.data)
        setLoading(false)
      },
    )
  }, [])

  const filteredLeaders = leaders
    .filter((l) => coordinatorFilter === 'todos' || l.coordinatorCedula === coordinatorFilter)
    .filter((l) => {
      if (search === '') return true
      const fullName = `${l.person.firstName} ${l.person.lastName}`.toLowerCase()
      return fullName.includes(search.toLowerCase()) || l.personCedula.includes(search)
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
      const allSelected = filteredLeaders.every((l) => next.has(l.personCedula))
      filteredLeaders.forEach((l) => {
        if (allSelected) next.delete(l.personCedula)
        else next.add(l.personCedula)
      })
      return next
    })
  }

  function statusLabel(status) {
    const labels = { pending: 'Sin foto', uploaded: 'Por validar', approved: 'Aprobado', rejected: 'Rechazado' }
    return labels[status] || status
  }

  // ---- Todo junto: una tabla con los afiliados de TODOS los líderes seleccionados ----
  function buildCombinedRows() {
    const targetLeaders = leaders.filter((l) => selected.has(l.personCedula))
    const rows = []
    let counter = 0
    const grand = { total: 0, approved: 0, rejected: 0, uploaded: 0, noPhoto: 0 }

    targetLeaders.forEach((leader) => {
      const coord = coordinators.find((c) => c.personCedula === leader.coordinatorCedula)
      const leaderAffiliates = affiliates.filter((a) => a.leaderCedula === leader.personCedula)

      leaderAffiliates.forEach((a) => {
        counter++
        grand.total++
        if (a.photoStatus === 'approved') grand.approved++
        if (a.photoStatus === 'rejected') grand.rejected++
        if (a.photoStatus === 'uploaded') grand.uploaded++
        if (a.photoStatus === 'pending') grand.noPhoto++

        rows.push({
          '#': counter,
          'CC Coordinador': coord?.personCedula || '',
          'Nombre Coordinador': coord ? `${coord.person.firstName} ${coord.person.lastName}` : '',
          'CC Líder': leader.personCedula,
          'Nombre Líder': `${leader.person.firstName} ${leader.person.lastName}`,
          'CC Afiliado': a.personCedula,
          'Nombre Afiliado': `${a.person.firstName} ${a.person.lastName}`,
          Teléfono: a.person.phone || '',
          Estado: statusLabel(a.photoStatus),
        })
      })
    })

    if (rows.length > 0) {
      rows.push({
        '#': '',
        'CC Coordinador': '',
        'Nombre Coordinador': '',
        'CC Líder': '',
        'Nombre Líder': '',
        'CC Afiliado': '',
        'Nombre Afiliado': `TOTAL: ${grand.total} afiliados`,
        Teléfono: '',
        Estado: `${grand.approved} aprob. / ${grand.rejected} rech. / ${grand.uploaded} por validar / ${grand.noPhoto} sin foto`,
      })
    }

    return rows
  }

  // ---- Por líder: cada líder seleccionado en su propia hoja/página ----
  function buildGroups() {
    const targetLeaders = leaders.filter((l) => selected.has(l.personCedula))

    return targetLeaders.map((leader) => {
      const coord = coordinators.find((c) => c.personCedula === leader.coordinatorCedula)
      const leaderName = `${leader.person.firstName} ${leader.person.lastName}`
      const leaderAffiliates = affiliates.filter((a) => a.leaderCedula === leader.personCedula)

      const grand = { approved: 0, rejected: 0, uploaded: 0, noPhoto: 0 }

      const rows = leaderAffiliates.map((a, index) => {
        if (a.photoStatus === 'approved') grand.approved++
        if (a.photoStatus === 'rejected') grand.rejected++
        if (a.photoStatus === 'uploaded') grand.uploaded++
        if (a.photoStatus === 'pending') grand.noPhoto++

        return {
          '#': index + 1,
          'CC Afiliado': a.personCedula,
          'Nombre Afiliado': `${a.person.firstName} ${a.person.lastName}`,
          Teléfono: a.person.phone || '',
          Estado: statusLabel(a.photoStatus),
        }
      })

      if (rows.length > 0) {
        rows.push({
          '#': '',
          'CC Afiliado': '',
          'Nombre Afiliado': 'TOTAL',
          Teléfono: '',
          Estado: `${grand.approved} aprob. / ${grand.rejected} rech. / ${grand.uploaded} por validar / ${grand.noPhoto} sin foto`,
        })
      }

      return {
        sheetName: `${leaderName} ${leader.personCedula.slice(-4)}`,
        sectionTitle: `Líder: ${leaderName} (CC ${leader.personCedula}) — Coordinador: ${coord ? `${coord.person.firstName} ${coord.person.lastName}` : '—'} — ${leaderAffiliates.length} afiliados`,
        rows,
      }
    })
  }

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToExcel(buildCombinedRows(), 'Líderes', `reporte_lideres_${todayStamp()}.xlsx`)
    } else {
      exportGroupedToExcel(buildGroups(), `reporte_lideres_${todayStamp()}.xlsx`)
    }
  }

  async function handleDownloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToPdf('Reporte por Líder', buildCombinedRows(), `reporte_lideres_${todayStamp()}.pdf`)
    } else {
      exportGroupedToPdf('Reporte por Líder', buildGroups(), `reporte_lideres_${todayStamp()}.pdf`)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Reporte por Líder</p>
      <p className="text-xs text-gray-500 mb-3">Lista completa de afiliados de cada líder, con su estado de verificación.</p>

      <div className="flex flex-wrap gap-2 mb-2">
        <GroupSelect value={groupCode} onChange={handleGroupChange} />
        <input
          type="text"
          placeholder="Buscar líder..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <select
          value={coordinatorFilter}
          onChange={(e) => setCoordinatorFilter(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los coordinadores</option>
          {coordinators.map((c) => (
            <option key={c.personCedula} value={c.personCedula}>
              {c.person.firstName} {c.person.lastName}
            </option>
          ))}
        </select>
      </div>

      <div className="flex justify-between items-center mb-2">
        <p className="text-xs text-gray-500">{selected.size} seleccionados</p>
        <button onClick={toggleAll} className="text-xs text-purple-600 hover:underline">
          {filteredLeaders.every((l) => selected.has(l.personCedula)) && filteredLeaders.length > 0
            ? 'Deseleccionar todos'
            : 'Seleccionar todos'}
        </button>
      </div>

      <div className="max-h-48 overflow-y-auto space-y-1 mb-3 border border-gray-100 rounded p-2">
        {filteredLeaders.map((l) => (
          <label key={l.personCedula} className="flex items-center gap-2 text-sm py-1 cursor-pointer hover:bg-gray-50 rounded px-1">
            <input
              type="checkbox"
              checked={selected.has(l.personCedula)}
              onChange={() => toggle(l.personCedula)}
              className="accent-purple-600"
            />
            <span className="text-gray-700">
              {l.person.firstName} {l.person.lastName}
            </span>
            <span className="text-gray-400 text-xs">CC {l.personCedula}</span>
            <FichaLink cedula={l.personCedula} />
          </label>
        ))}
      </div>

      <div className="flex gap-4 mb-3 text-sm">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="leaderFormat" checked={format === 'combined'} onChange={() => setFormat('combined')} className="accent-purple-600" />
          <span className="text-gray-700">Todo junto (una sola tabla)</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="leaderFormat" checked={format === 'separate'} onChange={() => setFormat('separate')} className="accent-purple-600" />
          <span className="text-gray-700">Por líder (hoja/página aparte)</span>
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

export default LeadersReport