import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import api from '../api/axios.js'
import EntityDetailModal from './EntityDetailModal.jsx'
import { SortableHeader, EditButton, MobileSortBar, MobileRowCard } from './tableShared.jsx'
import { pageSizeForScreen } from '../utils/screen.js'
import useIsPhone from '../hooks/useIsPhone.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import PersonLink from './PersonLink.jsx'
import { ENTITY_EDIT, initialValues, parentProps, DATA_CHANGED_EVENT } from '../utils/entityEdit.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Con hasta 40 mil afiliados, la pantalla ya no los baja todos: antes pedía
// GET /affiliates entero (~70 MB, 15 s en un celular) para mostrar 200 filas.
// Ahora la búsqueda, los filtros y el orden los hace el servidor
// (GET /affiliates/page) y llegan de a PAGE_SIZE, con "Ver más" para traer la
// siguiente página. Se ve y se usa igual que antes.
const PAGE_SIZE = pageSizeForScreen(200)
const SEARCH_DELAY_MS = 300

function AffiliatesPanel({ initialLeaderFilter, readOnly = false }) {
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [grandTotal, setGrandTotal] = useState(0)
  const [leadersByCedula, setLeadersByCedula] = useState({})
  const [allLeaders, setAllLeaders] = useState([])
  const [leaderCedulasWithAffiliates, setLeaderCedulasWithAffiliates] = useState([])
  const [loadingLeaders, setLoadingLeaders] = useState(true)
  const [searching, setSearching] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  const [reloadToken, setReloadToken] = useState(0)

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [leaderFilter, setLeaderFilter] = useState(initialLeaderFilter || 'todos')
  const [statusFilter, setStatusFilter] = useState('todos')
  const [sortField, setSortField] = useState('name')
  const [sortDirection, setSortDirection] = useState('asc')
  const requestId = useRef(0)
  // Una campaña Edil no tiene fotos: sin columna ni filtro de estado de foto.
  const hasPhotos = useCampaignHas('photos')
  const phone = useIsPhone()

  // Si llegamos a este panel desde "ver afiliados" de otro líder, respetamos ese filtro.
  // Ajuste durante el render (no en un efecto) para no disparar un re-render extra.
  const [prevInitialLeaderFilter, setPrevInitialLeaderFilter] = useState(initialLeaderFilter)
  if (initialLeaderFilter !== prevInitialLeaderFilter) {
    setPrevInitialLeaderFilter(initialLeaderFilter)
    if (initialLeaderFilter) setLeaderFilter(initialLeaderFilter)
  }

  // Nombres de líderes (para la columna y el filtro) y cuáles tienen afiliados —
  // lo mismo que antes salía de recorrer los 40 mil afiliados.
  const loadLeaders = useCallback(async () => {
    try {
      const [leadersRes, countsRes] = await Promise.all([api.get('/leaders'), api.get('/affiliates/counts-by-leader')])
      setAllLeaders(leadersRes.data)
      setLeadersByCedula(Object.fromEntries(leadersRes.data.map((l) => [l.personCedula, `${l.person.firstName} ${l.person.lastName}`])))
      setLeaderCedulasWithAffiliates(countsRes.data.filter((c) => c.total > 0).map((c) => c.leaderCedula))
    } catch (err) {
      console.error('Error cargando líderes', err)
    } finally {
      setLoadingLeaders(false)
    }
  }, [])

  // Recargar todo (después de editar/borrar, o si se edita desde la ficha)
  const reloadAll = useCallback(() => {
    loadLeaders()
    setReloadToken((t) => t + 1)
  }, [loadLeaders])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async (los setState llegan después del await)
    loadLeaders()
    window.addEventListener(DATA_CHANGED_EVENT, reloadAll)
    return () => window.removeEventListener(DATA_CHANGED_EVENT, reloadAll)
  }, [loadLeaders, reloadAll])

  // El servidor busca cuando se deja de escribir un momento, no con cada letra.
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(id)
  }, [search])

  const pageParams = useCallback(
    (offset) => ({
      search: debouncedSearch,
      leaderCedula: leaderFilter,
      photoStatus: statusFilter === 'todos' ? '' : statusFilter,
      sort: sortField,
      dir: sortDirection,
      limit: PAGE_SIZE,
      offset,
    }),
    [debouncedSearch, leaderFilter, statusFilter, sortField, sortDirection],
  )

  // Primera página cada vez que cambia un filtro o el orden. requestId descarta
  // respuestas viejas que lleguen tarde (ej. escribir rápido en el buscador).
  useEffect(() => {
    const id = ++requestId.current
    Promise.resolve().then(() => {
      setSearching(true)
      setError('')
    })
    api
      .get('/affiliates/page', { params: pageParams(0) })
      .then((res) => {
        if (id !== requestId.current) return
        setRows(res.data.rows)
        setTotal(res.data.total)
        setGrandTotal(res.data.grandTotal)
      })
      .catch(() => id === requestId.current && setError('No se pudieron cargar los afiliados. Intenta de nuevo.'))
      .finally(() => id === requestId.current && setSearching(false))
  }, [pageParams, reloadToken])

  async function loadMore() {
    const id = requestId.current
    setLoadingMore(true)
    try {
      const res = await api.get('/affiliates/page', {
        params: pageParams(rows.length),
      })
      if (id === requestId.current) setRows((prev) => [...prev, ...res.data.rows])
    } catch {
      setError('No se pudo traer la siguiente página. Intenta de nuevo.')
    } finally {
      setLoadingMore(false)
    }
  }

  const uniqueLeaders = useMemo(
    () =>
      leaderCedulasWithAffiliates
        .filter((cedula) => leadersByCedula[cedula])
        .map((cedula) => [cedula, leadersByCedula[cedula]])
        .sort((x, y) => x[1].localeCompare(y[1], 'es')),
    [leaderCedulasWithAffiliates, leadersByCedula],
  )

  function handleSort(field) {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }

  // Cada filtro vuelve a la página 1 al cambiar (lo hace solo el efecto de arriba)
  const updateSearch = setSearch
  const updateLeaderFilter = setLeaderFilter
  const updateStatusFilter = setStatusFilter

  if (loadingLeaders) {
    return <div className="p-4 text-center text-gray-500">Cargando afiliados...</div>
  }

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Afiliados</h2>

      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 mb-4">
        <input
          type="text"
          placeholder="Buscar por nombre, cédula, celular o barrio..."
          value={search}
          onChange={(e) => updateSearch(e.target.value)}
          className="sm:flex-1 sm:min-w-40 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <select
          value={leaderFilter}
          onChange={(e) => updateLeaderFilter(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los líderes</option>
          {uniqueLeaders.map(([cedula, name]) => (
            <option key={cedula} value={cedula}>
              {titleCaseName(name)}
            </option>
          ))}
        </select>
        {hasPhotos && (
          <select
            value={statusFilter}
            onChange={(e) => updateStatusFilter(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="todos">Todos los estados</option>
            <option value="pending">Sin foto</option>
            <option value="uploaded">Por validar</option>
            <option value="approved">Validado</option>
            <option value="rejected">Rechazado</option>
          </select>
        )}
      </div>

      <p className="text-sm text-gray-500 mb-2">
        {searching ? 'Buscando…' : `Mostrando ${rows.length.toLocaleString('es-CO')} de ${Number(total).toLocaleString('es-CO')} filtrados (${Number(grandTotal).toLocaleString('es-CO')} en total)`}
      </p>
      {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2 mb-2">{error}</p>}

      <MobileSortBar
        fields={[
          { field: 'name', label: 'Nombre' },
          { field: 'cedula', label: 'Cédula' },
          { field: 'leader', label: 'Líder' },
          ...(hasPhotos ? [{ field: 'status', label: 'Estado' }] : []),
        ]}
        sortField={sortField}
        sortDirection={sortDirection}
        onSort={handleSort}
      />
      {phone && (
        <div className={`space-y-2 transition-opacity ${searching ? 'opacity-60' : ''}`}>
          {rows.map((a) => (
            <MobileRowCard
              key={a.personCedula}
              title={
                <PersonLink cedula={a.personCedula}>
                  {titleCaseName(`${a.person?.firstName ?? ''} ${a.person?.lastName ?? ''}`)}
                </PersonLink>
              }
              action={!readOnly && <EditButton onClick={() => setSelected(a)} />}
            >
              <p>
                CC {a.personCedula}
                {a.person.phone && ` · Tel ${a.person.phone}`}
              </p>
              <p>
                Líder:{' '}
                {leadersByCedula[a.leaderCedula] ? <PersonLink cedula={a.leaderCedula}>{leadersByCedula[a.leaderCedula]}</PersonLink> : '—'}
              </p>
              {hasPhotos && <PhotoStatusBadge status={a.photoStatus} />}
            </MobileRowCard>
          ))}
        </div>
      )}

      {!phone && (
        <div className={`bg-white rounded-lg shadow overflow-hidden transition-opacity ${searching ? 'opacity-60' : ''}`}>
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <SortableHeader label="Nombre" field="name" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
                <SortableHeader label="Cédula" field="cedula" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
                <th className="text-left px-4 py-3 font-medium text-gray-600">Teléfono</th>
                <SortableHeader label="Líder" field="leader" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
                {hasPhotos && (
                  <SortableHeader label="Estado" field="status" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
                )}
                {!readOnly && <th className="px-4 py-3" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.personCedula} className="border-t border-gray-100 hover:bg-gray-50">
                  <td className="px-4 py-3 text-gray-800">
                    <PersonLink cedula={a.personCedula}>
                      {titleCaseName(`${a.person?.firstName ?? ''} ${a.person?.lastName ?? ''}`)}
                    </PersonLink>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{a.personCedula}</td>
                  <td className="px-4 py-3 text-gray-600">{a.person.phone || '—'}</td>
                  <td className="px-4 py-3 text-gray-600">
                    {leadersByCedula[a.leaderCedula] ? (
                      <PersonLink cedula={a.leaderCedula}>{leadersByCedula[a.leaderCedula]}</PersonLink>
                    ) : (
                      '—'
                    )}
                  </td>
                  {hasPhotos && (
                    <td className="px-4 py-3">
                      <PhotoStatusBadge status={a.photoStatus} />
                    </td>
                  )}
                  {!readOnly && (
                    <td className="px-4 py-3 text-right">
                      <EditButton onClick={() => setSelected(a)} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!searching && rows.length === 0 && !error && (
        <p className="text-center text-gray-400 py-8">No se encontraron afiliados con ese filtro</p>
      )}

      {!searching && rows.length < total && (
        <button
          onClick={loadMore}
          disabled={loadingMore}
          className="mt-3 w-full text-sm text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg py-2 disabled:opacity-60"
        >
          {loadingMore ? 'Cargando…' : `Ver más (${total - rows.length} restantes)`}
        </button>
      )}

      {selected && !readOnly && (
        <EntityDetailModal
          title={ENTITY_EDIT.affiliate.title}
          cedula={selected.personCedula}
          endpoint={ENTITY_EDIT.affiliate.endpoint}
          initial={initialValues('affiliate', selected.person)}
          fields={ENTITY_EDIT.affiliate.fields}
          parent={parentProps('affiliate', selected.leaderCedula, allLeaders)}
          extra={<VotingInfoBlock affiliate={selected} />}
          askDeleteReason={ENTITY_EDIT.affiliate.askDeleteReason}
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null)
            reloadAll()
          }}
          onDeleted={() => {
            setSelected(null)
            reloadAll()
          }}
        />
      )}
    </div>
  )
}

// Datos que llena el cruce contra el censo (CensusService) — puesto, mesa,
// etc. Solo lectura a propósito: cambiarlos a mano no tendría sentido, salen
// siempre del cruce, así que se muestran aparte de los campos editables.
function VotingInfoBlock({ affiliate }) {
  const statusLabels = {
    found: 'Encontrado en censo',
    not_found: 'No encontrado en censo',
    not_crossed: 'Sin cruzar todavía',
  }
  const rows = [
    {
      label: 'Estado en censo',
      value: statusLabels[affiliate.crossStatus] || affiliate.crossStatus,
    },
    { label: 'Departamento', value: affiliate.votingDepartment },
    { label: 'Municipio', value: affiliate.votingMunicipality },
    { label: 'Zona', value: affiliate.votingZone },
    { label: 'Localidad', value: affiliate.votingLocality },
    { label: 'Puesto de votación', value: affiliate.votingPlace },
    { label: 'Dirección del puesto', value: affiliate.votingAddress },
    { label: 'Mesa', value: affiliate.votingTable },
  ]

  return (
    <div>
      <p className="font-medium text-gray-800 mb-1">Censo y Votación</p>
      <p className="text-xs text-gray-400 mb-3">Lo calcula el cruce contra el censo — no se puede editar a mano.</p>
      <div className="grid grid-cols-2 gap-3">
        {rows.map((r) => (
          <div key={r.label}>
            <p className="text-xs text-gray-500">{r.label}</p>
            <p className="text-sm text-gray-800">{r.value || '—'}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function PhotoStatusBadge({ status }) {
  const config = {
    pending: { label: 'Sin foto', style: 'bg-red-100 text-red-700' },
    uploaded: { label: 'Por validar', style: 'bg-yellow-100 text-yellow-700' },
    approved: { label: '✓ Validado', style: 'bg-green-100 text-green-700' },
    rejected: { label: '✗ Rechazado', style: 'bg-red-100 text-red-700' },
  }
  const { label, style } = config[status] || config.pending
  return <span className={`text-xs px-2 py-0.5 rounded font-medium ${style}`}>{label}</span>
}

export default AffiliatesPanel
