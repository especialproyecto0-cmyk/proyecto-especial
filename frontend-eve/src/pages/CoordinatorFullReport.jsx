import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { PHOTO_COLUMNS, omitColumnsInGroups } from '../utils/photoColumns.js'
import useConfirm from '../hooks/useConfirm.jsx'
import useCoordinatorAffiliates from '../hooks/useCoordinatorAffiliates.js'
import { bigSelectionQuestion, countsByCoordinator } from '../utils/coordinatorScope.js'
import { plural } from '../utils/plural.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import PersonPicker from './PersonPicker.jsx'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personFields, personName, sortRows } from '../utils/reportSort.js'
import { affiliateSortFields, countSortFields, groupSortFields, orderLine } from '../utils/reportSortFields.js'

const OTHER_LABEL = 'OTROS (fuera de Atlántico)'

// Orden de cada parte del informe: los coordinadores (con varios), los líderes
// del resumen, las localidades y puestos, y la gente de "No encontrados".
const COORD_FIELDS = groupSortFields()
const LEADER_FIELDS = [
  ...personFields(
    (r) => r.leader.person,
    (r) => r.leader.personCedula,
  ),
  { id: 'afiliados', label: 'Afiliados', type: 'number', get: (r) => r.total, dir: 'desc' },
  { id: 'encenso', label: 'En censo', type: 'number', get: (r) => r.found, dir: 'desc' },
  { id: 'noencenso', label: 'No en censo', type: 'number', get: (r) => r.notFound, dir: 'desc' },
]
const PLACE_FIELDS = countSortFields('Nombre', { municipality: true })
const PERSON_FIELDS = affiliateSortFields({ photos: false }).filter((f) => ['lider', 'apellido', 'nombre', 'cedula'].includes(f.id))
const SORT_LEVELS = {
  grupos: { fields: COORD_FIELDS, initial: 'nombre' },
  orden: { fields: LEADER_FIELDS, initial: 'nombre' },
  lugares: { fields: PLACE_FIELDS, initial: 'cantidad-desc' },
  personas: { fields: PERSON_FIELDS, initial: 'lider' },
}

// Filas que no se numeran ni se suman: subtotales, totales y notas ("+ N aún sin cruzar")
const isCounted = (row) => !Object.values(row).some((v) => /^(SUB)?TOTAL\b/i.test(String(v)) || String(v).startsWith('(+'))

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
  // Campaña Edil: sin fotos, así que sin sus columnas (ver utils/photoColumns.js).
  const hiddenColumns = useCampaignHas('photos') ? [] : PHOTO_COLUMNS
  const [allCoordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [leaderCounts, setLeaderCounts] = useState([])
  const [loading, setLoading] = useState(true)
  const [confirm, confirmDialog] = useConfirm()
  // La gente de los marcados se trae al pedir el Excel o el PDF (punto 68), no toda la campaña al abrir
  const scope = useCoordinatorAffiliates(allCoordinators)
  const countByCoordinator = useMemo(() => countsByCoordinator(leaders, leaderCounts), [leaders, leaderCounts])
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(new Set())
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [groupCode, setGroupCode] = useState('')
  const sort = useReportSort('fullCoordinator', SORT_LEVELS)
  const coordByLastName = lastNameFirst([sort.values.grupos])
  const leaderSpecs = [sort.values.orden]
  const leaderByLastName = lastNameFirst(leaderSpecs)
  const placeSpecs = [sort.values.lugares]
  const personSpecs = [sort.values.personas, 'apellido']
  const personByLastName = lastNameFirst(personSpecs)
  const personNameHeader = personByLastName ? 'Apellidos y nombres' : 'Nombre'

  const coordinators = useMemo(() => scopeByGroup({ coordinators: allCoordinators }, groupCode).coordinators, [allCoordinators, groupCode])

  function handleGroupChange(code) {
    setGroupCode(code)
    setSelected(new Set())
  }

  useEffect(() => {
    Promise.all([api.get('/coordinators'), api.get('/leaders'), api.get('/affiliates/counts-by-leader')]).then(
      ([coordsRes, leadersRes, countsRes]) => {
        setCoordinators(coordsRes.data)
        setLeaders(leadersRes.data)
        setLeaderCounts(countsRes.data)
        setLoading(false)
      },
    )
  }, [])

  const filteredCoordinators = coordinators.filter((c) => {
    if (search === '') return true
    const fullName = `${c.person.firstName} ${c.person.lastName}`.toLowerCase()
    return fullName.includes(search.toLowerCase()) || c.personCedula.includes(search)
  })



  // byCoordinator: coordinador → sus afiliados (lo que trajo scope.load)
  async function buildSections(unorderedTargets, byCoordinator) {
    // Coordinadores en el orden elegido; cada sección los recorre en ese orden
    const targetCoordinators = sortRows(
      unorderedTargets.map((c) => ({
        ...c,
        cedula: c.personCedula,
        count: (byCoordinator.get(c.personCedula) ?? []).length,
      })),
      [sort.values.grupos],
      COORD_FIELDS,
      (c) => c.personCedula,
    )
    const several = targetCoordinators.length > 1
    const resumenRows = []
    const localidadRows = []
    const puestoRows = []
    const noEncontradosRows = []
    const cruceRows = []

    // Una sección de conteo (localidad o puesto) de un coordinador: filas en el
    // orden elegido y, con varios coordinadores, su subtotal.
    function pushCounts(target, coordName, map, nameKey, extra) {
      const counted = sortRows(Array.from(map.values()), placeSpecs, PLACE_FIELDS, (r) => r.name)
      counted.forEach((r) => target.push({ Coordinador: coordName, [nameKey]: r.name, ...extra(r), Cantidad: r.count }))
      if (several && counted.length > 0) {
        const blank = Object.fromEntries(Object.keys(extra({})).map((k) => [k, '']))
        target.push({ Coordinador: coordName, [nameKey]: 'Subtotal', ...blank, Cantidad: counted.reduce((sum, r) => sum + r.count, 0) })
      }
    }

    for (const coord of targetCoordinators) {
      const coordName = personName(coord.person, coordByLastName)
      const coordLeaders = leaders.filter((l) => l.coordinatorCedula === coord.personCedula)
      const coordAffiliates = byCoordinator.get(coord.personCedula) ?? []

      // ---- Resumen: cada líder, con censo y estado de foto ----
      const leaderStats = sortRows(
        coordLeaders.map((leader) => {
          const la = coordAffiliates.filter((a) => a.leaderCedula === leader.personCedula)
          return {
            leader,
            total: la.length,
            found: la.filter((a) => a.crossStatus === 'found').length,
            notFound: la.filter((a) => a.crossStatus !== 'found').length,
            approved: la.filter((a) => a.photoStatus === 'approved').length,
            rejected: la.filter((a) => a.photoStatus === 'rejected').length,
            uploaded: la.filter((a) => a.photoStatus === 'uploaded').length,
            pending: la.filter((a) => a.photoStatus === 'pending').length,
          }
        }),
        leaderSpecs,
        LEADER_FIELDS,
        (r) => r.leader.personCedula,
      )
      const leaderRows = leaderStats.map((r) => ({
        Coordinador: coordName,
        Líder: personName(r.leader.person, leaderByLastName),
        Afiliados: r.total,
        'En Censo': r.found,
        'No en Censo': r.notFound,
        Aprobados: r.approved,
        Rechazados: r.rejected,
        'Por validar': r.uploaded,
        'Sin foto': r.pending,
      }))
      resumenRows.push(...leaderRows)
      if (leaderRows.length > 0) {
        const sum = (key) => leaderRows.reduce((s, r) => s + r[key], 0)
        resumenRows.push({
          Coordinador: coordName, Líder: several ? 'Subtotal' : 'TOTAL',
          Afiliados: sum('Afiliados'), 'En Censo': sum('En Censo'), 'No en Censo': sum('No en Censo'),
          Aprobados: sum('Aprobados'), Rechazados: sum('Rechazados'), 'Por validar': sum('Por validar'), 'Sin foto': sum('Sin foto'),
        })
      }

      // ---- Por Localidad (solo Atlántico; resto a OTROS) ----
      const localidadMap = new Map()
      coordAffiliates.forEach((a) => {
        const locality =
          a.crossStatus !== 'found'
            ? '(Sin censo: no encontrados o sin cruzar)'
            : isAtlantico(a.votingDepartment)
              ? a.votingLocality || 'SIN LOCALIDAD'
              : OTHER_LABEL
        if (!localidadMap.has(locality)) localidadMap.set(locality, { name: locality, count: 0 })
        localidadMap.get(locality).count++
      })
      pushCounts(localidadRows, coordName, localidadMap, 'Localidad', () => ({}))

      // ---- Por Puesto de votación ----
      const puestoMap = new Map()
      coordAffiliates.forEach((a) => {
        if (a.crossStatus !== 'found' || !a.votingPlace) return
        const key = `${a.votingMunicipality ?? ''}||${a.votingPlace}`
        if (!puestoMap.has(key)) puestoMap.set(key, { name: a.votingPlace, municipality: a.votingMunicipality, count: 0 })
        puestoMap.get(key).count++
      })
      pushCounts(puestoRows, coordName, puestoMap, 'Puesto', (r) => ({ Municipio: r.municipality ?? '' }))

      // ---- No encontrados en censo ----
      sortRows(
        coordAffiliates.filter((a) => a.crossStatus === 'not_found'),
        personSpecs,
        PERSON_FIELDS,
        (a) => a.personCedula,
      ).forEach((a) => {
        noEncontradosRows.push({
          Coordinador: coordName,
          'CC Afiliado': a.personCedula,
          [personNameHeader]: personName(a.person, personByLastName),
          Teléfono: a.person.phone || '',
          Líder: personName(a.leader?.person),
        })
      })
      const notCrossedCount = coordAffiliates.filter((a) => a.crossStatus === 'not_crossed').length
      if (notCrossedCount > 0) {
        noEncontradosRows.push({
          Coordinador: coordName, 'CC Afiliado': '',
          [personNameHeader]: `(+ ${notCrossedCount} aún sin cruzar — corre "Cruzar Censo")`, Teléfono: '', Líder: '',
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

    if (several && resumenRows.length > 0) {
      const sum = (key) => resumenRows.filter((r) => r.Líder !== 'Subtotal').reduce((s, r) => s + r[key], 0)
      resumenRows.push({
        Coordinador: 'TOTAL GENERAL', Líder: '',
        Afiliados: sum('Afiliados'), 'En Censo': sum('En Censo'), 'No en Censo': sum('No en Censo'),
        Aprobados: sum('Aprobados'), Rechazados: sum('Rechazados'), 'Por validar': sum('Por validar'), 'Sin foto': sum('Sin foto'),
      })
    }

    // TOTAL al final de cada sección (los totales son lo primero que se busca en la hoja)
    const counted = (rows, key) => rows.filter((r) => isCounted(r)).reduce((s, r) => s + (r[key] ?? 0), 0)
    if (localidadRows.length > 0) localidadRows.push({ Coordinador: several ? 'TOTAL GENERAL' : '', Localidad: several ? '' : 'TOTAL', Cantidad: counted(localidadRows, 'Cantidad') })
    if (puestoRows.length > 0) {
      const places = puestoRows.filter((r) => isCounted(r)).length
      puestoRows.push({ Coordinador: several ? 'TOTAL GENERAL' : '', Puesto: several ? `${places} puestos` : 'TOTAL', Municipio: several ? '' : `${places} puestos`, Cantidad: counted(puestoRows, 'Cantidad') })
    }
    const notFoundTotal = noEncontradosRows.filter((r) => isCounted(r)).length
    if (notFoundTotal > 0) {
      noEncontradosRows.push({ Coordinador: several ? 'TOTAL GENERAL' : '', 'CC Afiliado': '', [personNameHeader]: `TOTAL: ${notFoundTotal} no encontrados`, Teléfono: '', Líder: '' })
    }
    if (cruceRows.length > 0) {
      const ingresados = cruceRows.filter((r) => r.Tipo === 'Cruzado ingresado').length
      cruceRows.push({
        Coordinador: several ? 'TOTAL GENERAL' : '', Tipo: `TOTAL: ${cruceRows.length} cruces`, Cédula: '', Nombre: '',
        Detalle: `${ingresados} ingresados · ${cruceRows.length - ingresados} no ingresados`,
      })
    }

    // Con un solo coordinador, la columna "Coordinador" no aporta nada — se quita
    const dropCoordCol = (rows) =>
      several ? rows : rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'Coordinador')))

    // Columna "#" al principio, para contar y señalar en la hoja impresa.
    const numbered = (rows) => {
      let n = 0
      return rows.map((row) => ({ '#': isCounted(row) ? ++n : '', ...row }))
    }

    return [
      { sheetName: 'Resumen', sectionTitle: 'Resumen por líder', rows: numbered(dropCoordCol(resumenRows)), emptyText: 'Sin líderes asignados' },
      { sheetName: 'Por Localidad', sectionTitle: 'Por Localidad', rows: numbered(dropCoordCol(localidadRows)), emptyText: 'Sin afiliados' },
      { sheetName: 'Por Puesto', sectionTitle: 'Por Puesto de votación', rows: numbered(dropCoordCol(puestoRows)), emptyText: 'Ningún afiliado en el censo todavía' },
      { sheetName: 'No encontrados', sectionTitle: 'No encontrados en censo', rows: numbered(dropCoordCol(noEncontradosRows)), emptyText: 'Ninguno — todos coinciden en el censo' },
      { sheetName: 'Cruces', sectionTitle: 'Cruzado ingresado / no ingresado', rows: numbered(dropCoordCol(cruceRows)), emptyText: 'Ninguno' },
    ]
  }

  async function handleDownload(kind) {
    const targetCoordinators = coordinators.filter((c) => selected.has(c.personCedula))
    if (targetCoordinators.length === 0) return
    const cedulas = new Set(targetCoordinators.map((c) => c.personCedula))
    // Más de 50 mil afiliados por traer: la ventana de la app antes (punto 68)
    if (!scope.isLoaded(cedulas)) {
      const question = bigSelectionQuestion(cedulas, new Set(), { coordinators: allCoordinators, countByCoordinator })
      if (question && !(await confirm(question))) return
    }
    setGenerating(true)
    setError('')
    try {
      const byCoordinator = await scope.load(cedulas)
      const sections = omitColumnsInGroups(await buildSections(targetCoordinators, byCoordinator), hiddenColumns)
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
      else
        exportGroupedToPdf(title, sections, `${filename}.pdf`, {
          subtitle: orderLine([
            ...(targetCoordinators.length > 1 ? [{ who: 'coordinadores', specs: [sort.values.grupos], fields: COORD_FIELDS }] : []),
            { who: 'líderes', specs: leaderSpecs, fields: LEADER_FIELDS },
            { who: 'localidades y puestos', specs: placeSpecs, fields: PLACE_FIELDS },
            { who: 'no encontrados', specs: [sort.values.personas], fields: PERSON_FIELDS },
          ]),
        })
    } catch {
      setError('No se pudo generar el informe completo')
    } finally {
      setGenerating(false)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      {confirmDialog}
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

      <PersonPicker
        people={filteredCoordinators}
        selected={selected}
        onChange={setSelected}
        detail={(c) => plural(countByCoordinator.get(c.personCedula) ?? 0, 'afiliado', 'afiliados')}
        listClassName="max-h-56"
      />

      <SortControls
        className="mb-3"
        sort={sort}
        rows={[
          { level: 'grupos', label: 'Coordinadores por', fields: COORD_FIELDS },
          { level: 'orden', label: 'Líderes por', fields: LEADER_FIELDS },
          { level: 'lugares', label: 'Localidades y puestos por', fields: PLACE_FIELDS },
          { level: 'personas', label: 'No encontrados por', fields: PERSON_FIELDS },
        ]}
      />

      {error && <p className="text-sm text-red-600 mb-2">{error}</p>}

      <div className="flex gap-2">
        <button
          onClick={() => handleDownload('excel')}
          disabled={selected.size === 0 || generating}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {generating ? 'Generando...' : 'Ver Excel (todo en hojas)'}
        </button>
        <button
          onClick={() => handleDownload('pdf')}
          disabled={selected.size === 0 || generating}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          {generating ? 'Generando...' : 'Ver PDF (todo en páginas)'}
        </button>
      </div>
    </div>
  )
}

export default CoordinatorFullReport
