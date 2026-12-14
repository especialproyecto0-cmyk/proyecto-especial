import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import {
  leaderState,
  groupState,
  toggleLeader,
  toggleGroup,
  toggleAffiliate,
  togglePedagogo,
  pedagogoAllSelected,
  isAffiliateSelected,
  selectionTotals,
  removeBody,
  roundPhotoTotal,
  pedagogosText,
  filterGroups,
} from '../utils/roundPhotos.js'
import { photosText, leadersText } from '../utils/leaderSelection.js'
import { shortDate } from '../utils/personPhotos.js'
import { TriCheckbox } from './ListControls.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import PhotoViewer from './PhotoViewer.jsx'
import PhotoThumb from './PhotoThumb.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

const toggleIn = (set, key) => {
  const next = new Set(set)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

// Quitar fotos de una ronda (solo Admin): toda la ronda, o las de unos
// Coordinadores, Líderes o Afiliados puntuales — cada foto dice qué Pedagogo
// la subió (ej. "me salen 5 fotos que subió Pedro": se despliega el líder y
// se marcan esas). Pide el código de seguridad y el servidor guarda un
// respaldo antes. No toca las asignaciones: el Pedagogo sigue con sus líderes
// y esos afiliados vuelven a quedar sin foto en la ronda.
function RoundPhotosRemover({ round, onClose }) {
  // Pregunta y código de seguridad en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [groups, setGroups] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState('pick') // 'pick' | 'all'
  const [selected, setSelected] = useState(() => new Map())
  const [openGroups, setOpenGroups] = useState(() => new Set())
  const [openLeaders, setOpenLeaders] = useState(() => new Set())
  const [affiliatesByLeader, setAffiliatesByLeader] = useState(() => new Map())
  const [loadingLeaders, setLoadingLeaders] = useState(() => new Set())
  const [search, setSearch] = useState('')
  const [result, setResult] = useState('')
  const [viewing, setViewing] = useState(null) // { photos, index } en el visor
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let alive = true
    api
      .get(`/affiliate-pedagogy/rounds/${round.id}/photos`)
      .then((res) => alive && setGroups(res.data))
      .catch(() => alive && setLoadError('No se pudieron cargar las fotos de esta ronda.'))
    return () => {
      alive = false
    }
  }, [round.id, reload])

  if (loadError)
    return (
      <Frame onClose={onClose}>
        <p className="text-sm text-red-600">{loadError}</p>
      </Frame>
    )
  if (!groups)
    return (
      <Frame onClose={onClose}>
        <p className="text-sm text-gray-500">Cargando fotos...</p>
      </Frame>
    )

  const total = roundPhotoTotal(groups)
  const picked = selectionTotals(groups, selected)
  const toRemove = mode === 'all' ? total : picked.photos
  const shown = filterGroups(groups, search)
  const searching = search.trim() !== ''

  async function loadLeader(leaderCedula) {
    if (affiliatesByLeader.has(leaderCedula) || loadingLeaders.has(leaderCedula)) return
    setLoadingLeaders((prev) => new Set(prev).add(leaderCedula))
    try {
      const { data } = await api.get(`/affiliate-pedagogy/rounds/${round.id}/photos/${encodeURIComponent(leaderCedula)}`)
      setAffiliatesByLeader((prev) => new Map(prev).set(leaderCedula, data))
    } catch {
      setAffiliatesByLeader((prev) => new Map(prev).set(leaderCedula, null))
    } finally {
      setLoadingLeaders((prev) => {
        const next = new Set(prev)
        next.delete(leaderCedula)
        return next
      })
    }
  }

  function toggleOpenLeader(leaderCedula) {
    if (!openLeaders.has(leaderCedula)) loadLeader(leaderCedula)
    setOpenLeaders((prev) => toggleIn(prev, leaderCedula))
  }

  async function handleRemove() {
    const who = mode === 'all' ? 'de toda la ronda' : `de ${leadersText(picked.leaders)}`
    const body = mode === 'all' ? { all: true } : removeBody(selected)
    setResult('')
    const data = await confirm({
      title: `¿Quitar ${photosText(toRemove)} ${who}?`,
      message: `En «${round.name}». Esos afiliados quedan sin foto en esta ronda; las asignaciones no se tocan. Se guarda un respaldo antes.`,
      confirmLabel: 'Quitar',
      danger: true,
      code: true,
      busyLabel: 'Quitando…',
      action: (specialCode) =>
        api.delete(`/affiliate-pedagogy/rounds/${round.id}/photos`, { data: { ...body, specialCode } }).then((r) => r.data),
    })
    if (!data) return
    setResult(`✓ Se quitaron ${photosText(data.removed)}.`)
    setSelected(new Map())
    setAffiliatesByLeader(new Map())
    setOpenLeaders(new Set())
    setGroups(null)
    setReload((n) => n + 1)
  }

  return (
    <Frame onClose={onClose}>
      {confirmDialog}
      {result && <p className="text-sm text-green-700 mb-2">{result}</p>}
      {total === 0 ? (
        <p className="text-sm text-gray-500">Esta ronda no tiene fotos.</p>
      ) : (
        <>
          <div
            className="flex text-xs rounded-full border border-gray-300 overflow-hidden w-fit mb-3"
            role="group"
            aria-label="Qué fotos quitar"
          >
            {[
              ['pick', 'Elegir a quién'],
              ['all', `Toda la ronda (${photosText(total)})`],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => setMode(id)}
                className={`px-3 py-1.5 ${mode === id ? 'bg-red-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === 'all' ? (
            <p className="text-sm text-gray-700 mb-3">
              Se quitan las {photosText(total)} de la ronda, de {leadersText(groups.reduce((n, g) => n + g.leaders.length, 0))}.
            </p>
          ) : (
            <>
              <p className="text-xs text-gray-600 mb-2">
                Marca un coordinador o un líder entero, o despliega el líder para escoger afiliado por afiliado. Cada foto dice qué Pedagogo
                la subió.
              </p>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar coordinador, líder o pedagogo..."
                aria-label="Buscar coordinador, líder o pedagogo"
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
              />
              <div className="space-y-1.5 max-h-[28rem] overflow-y-auto mb-3">
                {shown.length === 0 && <p className="text-sm text-gray-400">Nadie coincide</p>}
                {shown.map((g) => {
                  const key = g.coordinatorCedula ?? ''
                  const full = groups.find((x) => (x.coordinatorCedula ?? '') === key) ?? g
                  const expanded = searching || openGroups.has(key)
                  return (
                    <div key={key} className="border border-gray-200 rounded-lg bg-white">
                      <div className="flex items-center gap-2 px-3 py-2">
                        <TriCheckbox
                          state={groupState(full, selected)}
                          onChange={() => setSelected((s) => toggleGroup(full, s))}
                          label={`Todas las fotos de ${g.coordinatorName}`}
                          className="accent-red-600"
                        />
                        <button
                          type="button"
                          onClick={() => setOpenGroups((prev) => toggleIn(prev, key))}
                          aria-expanded={expanded}
                          className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left"
                        >
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-gray-800 truncate">{titleCaseName(g.coordinatorName)}</span>
                            <span className="block text-xs text-gray-500">
                              {photosText(full.photos)} · {leadersText(full.leaders.length)}
                            </span>
                          </span>
                          <span className="text-gray-400 text-xs shrink-0">{expanded ? '▾' : '▸'}</span>
                        </button>
                      </div>
                      {expanded && (
                        <div className="border-t border-gray-100">
                          {g.leaders.map((l) => (
                            <LeaderPhotos
                              key={l.leaderCedula}
                              leader={l}
                              selected={selected}
                              open={openLeaders.has(l.leaderCedula)}
                              loading={loadingLeaders.has(l.leaderCedula)}
                              affiliates={affiliatesByLeader.get(l.leaderCedula)}
                              onToggleOpen={() => toggleOpenLeader(l.leaderCedula)}
                              onSelect={setSelected}
                              onView={setViewing}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <p className="text-sm text-gray-700 sm:flex-1">
              {toRemove === 0 ? 'Marca a quién quitarle las fotos.' : `Se quitarían ${photosText(toRemove)}.`}
            </p>
            <button
              type="button"
              onClick={handleRemove}
              disabled={toRemove === 0}
              className="self-start sm:self-auto bg-red-600 text-white text-sm px-4 py-2 rounded hover:bg-red-700 disabled:opacity-50"
            >
              {toRemove === 0 ? 'Quitar fotos' : `Quitar ${photosText(toRemove)}`}
            </button>
          </div>
        </>
      )}
      {viewing && (
        <PhotoViewer
          photos={viewing.photos}
          index={viewing.index}
          onIndex={(i) => setViewing((v) => ({ ...v, index: i }))}
          onClose={() => setViewing(null)}
        />
      )}
    </Frame>
  )
}

// Un líder: casilla para todas sus fotos y, desplegado, sus afiliados con foto
// en la ronda (miniatura, quién la subió) para escoger uno por uno.
function LeaderPhotos({ leader, selected, open, loading, affiliates, onToggleOpen, onSelect, onView }) {
  const many = leader.pedagogos.length > 1
  return (
    <div className="border-b border-gray-100 last:border-b-0">
      <div className="flex items-center gap-2 pl-4 sm:pl-6 pr-3 py-2">
        <TriCheckbox
          state={leaderState(leader, selected)}
          onChange={() => onSelect((s) => toggleLeader(leader, s))}
          label={`Todas las fotos de ${leader.leaderName}`}
          className="accent-red-600"
        />
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left"
        >
          <span className="min-w-0">
            <span className="block text-sm text-gray-800 truncate">{titleCaseName(leader.leaderName)}</span>
            <span className="block text-xs text-gray-500">
              {photosText(leader.photos)} ·{' '}
              {many ? `subidas por ${pedagogosText(leader.pedagogos)}` : `subidas por ${leader.pedagogos[0]?.name}`}
            </span>
          </span>
          <span className="text-gray-400 text-xs shrink-0">{open ? '▾' : '▸'}</span>
        </button>
      </div>
      {open && (
        <div className="pl-4 sm:pl-12 pr-2 sm:pr-3 pb-2">
          {loading || affiliates === undefined ? (
            <p className="text-xs text-gray-500 py-1">Cargando afiliados...</p>
          ) : affiliates === null ? (
            <p className="text-xs text-red-600 py-1">No se pudieron cargar los afiliados. Ciérralo y ábrelo otra vez.</p>
          ) : (
            <>
              {many && (
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {leader.pedagogos.map((p) => {
                    const on = pedagogoAllSelected(leader, affiliates, p.cedula, selected)
                    return (
                      <button
                        key={p.cedula}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onSelect((s) => togglePedagogo(leader, affiliates, p.cedula, s))}
                        className={`text-xs rounded-full border px-2.5 py-1 ${
                          on ? 'bg-red-600 border-red-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {on ? 'Desmarcar' : 'Marcar'} las de {titleCaseName(p.name)} ({p.photos})
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="space-y-0.5">
                {affiliates.map((a, i) => (
                  <label key={a.affiliateCedula} className="flex items-center gap-2 py-1 rounded hover:bg-gray-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isAffiliateSelected(leader.leaderCedula, a.affiliateCedula, selected)}
                      onChange={() => onSelect((s) => toggleAffiliate(leader, affiliates, a.affiliateCedula, s))}
                      className="accent-red-600 w-4 h-4 shrink-0"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        onView({
                          photos: affiliates.map((x) => ({
                            url: x.url,
                            caption: `${x.affiliateName} · ${shortDate(x.uploadedAt)} · ${x.pedagogoName}`,
                          })),
                          index: i,
                        })
                      }}
                      aria-label={`Ver la foto de ${a.affiliateName}`}
                      className="shrink-0"
                    >
                      <PhotoThumb
                        thumbUrl={a.thumbUrl}
                        url={a.url}
                        className="w-9 h-9 rounded border border-gray-200 object-cover bg-gray-100"
                      />
                    </button>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm text-gray-800 sm:truncate">
                        {titleCaseName(a.affiliateName)} <span className="text-xs text-gray-400">CC {a.affiliateCedula}</span>
                      </span>
                      <span className="block text-xs text-gray-500 sm:truncate">
                        Subida por {titleCaseName(a.pedagogoName)} · {shortDate(a.uploadedAt)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function Frame({ onClose, children }) {
  return (
    <div className="mt-2 rounded-lg border border-red-200 bg-red-50/60 p-3">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <p className="text-sm font-semibold text-red-800">Quitar fotos de esta ronda</p>
          <p className="text-xs text-red-700">Pide el código de seguridad y se guarda un respaldo antes.</p>
        </div>
        <button type="button" onClick={onClose} className="text-xs text-gray-600 hover:underline shrink-0">
          Cerrar
        </button>
      </div>
      {children}
    </div>
  )
}

export default RoundPhotosRemover
