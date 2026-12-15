import { useState, useEffect, useRef } from 'react'
import api from '../api/axios.js'
import PersonLink from './PersonLink.jsx'
import ClaimsReport from './ClaimsReport.jsx'
import PersonEditButton from './PersonEditButton.jsx'
import PersonPhotos from './PersonPhotos.jsx'
import PersonPhotoHeader from './PersonPhotoHeader.jsx'
import LeaderPhotos from './LeaderPhotos.jsx'
import usePersonPhoto from '../hooks/usePersonPhoto.js'
import { personPhotoCaption } from '../utils/personPhotos.js'
import { STATUS_LABELS, STATUS_BADGE_CLASSES, AFFILIATE_FLAG_REASON_LABEL, formatDate } from '../utils/pedagogyUtils.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { sheetPhoto } from '../utils/sheetPhoto.js'
import { CALL_RESULT_LABEL, CALL_RESULT_CLASS } from '../utils/callUtils.js'
import { CROSS_STATUS, PHOTO_STATUS, ageFrom, formatBirthDate, rolesOf, percent, personName, matchesSearch, enteredByText } from '../utils/personDetail.js'
import PersonNotebookSection from './PersonNotebookSection.jsx'
import AdminPersonNotebook from './AdminPersonNotebook.jsx'
import PersonRemovalHistory from './PersonRemovalHistory.jsx'
import LeaderActivities from './LeaderActivities.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

const LIST_PAGE = 50

function Badge({ className, children }) {
  return <span className={`text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap ${className}`}>{children}</span>
}

function StatTile({ label, value, hint }) {
  return (
    <div className="bg-gray-50 rounded-lg px-3 py-2">
      <p className="text-lg font-bold text-gray-800 leading-tight">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
      {hint && <p className="text-[11px] text-gray-400">{hint}</p>}
    </div>
  )
}

function Field({ label, children }) {
  if (children === null || children === undefined || children === '') return null
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-gray-400">{label}</p>
      <p className="text-sm text-gray-800 break-words">{children}</p>
    </div>
  )
}

function SectionTitle({ children, right }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-2">
      <h4 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">{children}</h4>
      {right}
    </div>
  )
}

// Grupo › Coordinador › Líder, cada eslabón navegable.
function Chain({ group, coordinator, leader }) {
  const parts = []
  if (group)
    parts.push(
      <span key="g" className="text-gray-700">
        {group.name}
      </span>,
    )
  if (coordinator)
    parts.push(
      <PersonLink key="c" cedula={coordinator.cedula}>
        {titleCaseName(coordinator.name)}
      </PersonLink>,
    )
  if (leader)
    parts.push(
      <PersonLink key="l" cedula={leader.cedula}>
        {titleCaseName(leader.name)}
      </PersonLink>,
    )
  if (parts.length === 0) return null
  return (
    <p className="text-sm flex flex-wrap items-center gap-1">
      {parts.map((p, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <span className="text-gray-300">›</span>}
          {p}
        </span>
      ))}
    </p>
  )
}

function PersonCard({ detail, actions, photo, canEdit }) {
  const p = detail.person
  const age = ageFrom(p.birthDate)
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div className="flex items-start gap-3 min-w-0">
          {photo && <PersonPhotoHeader cedula={p.cedula} name={titleCaseName(personName(p))} canEdit={canEdit} state={photo} />}
          <div className="min-w-0">
          <h3 className="text-lg font-bold text-gray-900">{titleCaseName(personName(p))}</h3>
          <p className="text-xs text-gray-500">CC {p.cedula}</p>
          {photo?.photo && <p className="text-xs text-gray-500 mt-0.5">{personPhotoCaption(photo.photo)}</p>}
          {detail.enteredBy && (
            <p className="text-xs text-gray-500 mt-0.5">
              {enteredByText(detail.enteredBy)} · {formatDate(detail.enteredBy.at)}
            </p>
          )}
          {detail.restored && (
            <p className="text-xs text-amber-800 mt-0.5">
              Restaurado el {new Date(detail.restored.at).toLocaleDateString('es-CO')} (respaldo del {detail.restored.from})
              {detail.restored.by ? ` · por ${detail.restored.by}` : ''}
            </p>
          )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {rolesOf(detail).map((r) => (
            <Badge key={r} className="bg-purple-100 text-purple-700">
              {r}
            </Badge>
          ))}
          {rolesOf(detail).length === 0 && <Badge className="bg-gray-100 text-gray-600">Sin rol en la campaña</Badge>}
        </div>
      </div>
      {actions && <div className="mb-3">{actions}</div>}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Field label="Celular">
          {p.phone ? (
            <a href={`tel:${p.phone}`} className="text-purple-700 hover:underline">
              {p.phone}
            </a>
          ) : null}
        </Field>
        <Field label="Teléfono fijo">{p.phone2}</Field>
        <Field label="Email">{p.email}</Field>
        <Field label="Dirección">{p.address}</Field>
        <Field label="Barrio">{p.neighborhood}</Field>
        <Field label="Ciudad">{p.municipality}</Field>
        <Field label="Nacimiento">{p.birthDate ? `${formatBirthDate(p.birthDate)}${age !== null ? ` (${age} años)` : ''}` : null}</Field>
        <Field label="Sexo">{p.sex}</Field>
      </div>
    </div>
  )
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
    />
  )
}

// Cruces con otros líderes (el mismo reporte que antes solo se veía en el
// modal de editar de Organización) — se carga al abrirlo, no con la ficha, para
// no pedirlo en cada persona que se hojea.
function ClaimsSection({ scope, cedula, name }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-4 border-t border-gray-100 pt-3">
      <button onClick={() => setOpen((v) => !v)} className="text-sm font-medium text-purple-700 hover:text-purple-900">
        {open ? '▾' : '▸'} Cruces con otros líderes
      </button>
      {open && (
        <div className="mt-3">
          <ClaimsReport scope={scope} cedula={cedula} entityName={name} />
        </div>
      )}
    </div>
  )
}

function CoordinatorSection({ data, cedula, name }) {
  const hasPhotos = useCampaignHas('photos')
  const [search, setSearch] = useState('')
  const [visible, setVisible] = useState(LIST_PAGE)
  const t = data.totals
  const leaders = data.leaders.filter((l) => matchesSearch(l, search))

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <SectionTitle>Como Coordinador</SectionTitle>
      {data.group && (
        <p className="text-sm text-gray-600 mb-3">
          Grupo: <span className="font-medium text-gray-800">{data.group.name}</span>
        </p>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        <StatTile label="Líderes" value={t.leaders} />
        <StatTile label="Afiliados" value={t.affiliates} />
        <StatTile label="En censo" value={`${percent(t.inCensus, t.affiliates)}%`} hint={`${t.inCensus} de ${t.affiliates}`} />
        {hasPhotos && (
          <StatTile label="Fotos aprobadas" value={t.photoApproved} hint={t.photoPending > 0 ? `${t.photoPending} por validar` : null} />
        )}
      </div>

      {data.leaders.length > 0 && (
        <LeaderPhotos cedula={cedula} coordinatorName={name} count={data.leaders.length} matches={(l) => matchesSearch(l, search)} />
      )}

      <SectionTitle>Sus líderes</SectionTitle>
      {data.leaders.length > 8 && (
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v)
            setVisible(LIST_PAGE)
          }}
          placeholder="Buscar líder por nombre o cédula..."
        />
      )}
      {data.leaders.length === 0 ? (
        <p className="text-sm text-gray-400">Todavía no tiene líderes.</p>
      ) : (
        <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
          {leaders.slice(0, visible).map((l) => (
            <div key={l.cedula} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <PersonLink cedula={l.cedula} className="text-sm font-medium">
                  {titleCaseName(l.name)}
                </PersonLink>
                <p className="text-xs text-gray-400">
                  CC {l.cedula}
                  {l.phone ? ` · ${l.phone}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-gray-500">
                <span>
                  <span className="font-semibold text-gray-700">{l.counts.affiliates}</span> afiliados
                </span>
                <span>{percent(l.counts.inCensus, l.counts.affiliates)}% en censo</span>
                {l.pedagogyStatus && <Badge className={STATUS_BADGE_CLASSES[l.pedagogyStatus]}>{STATUS_LABELS[l.pedagogyStatus]}</Badge>}
              </div>
            </div>
          ))}
          {leaders.length === 0 && <p className="text-sm text-gray-400 px-3 py-2">Ningún líder coincide.</p>}
        </div>
      )}
      {leaders.length > visible && (
        <button onClick={() => setVisible((v) => v + LIST_PAGE)} className="mt-2 text-sm text-purple-700 hover:underline">
          Ver más ({leaders.length - visible} restantes)
        </button>
      )}
      <ClaimsSection scope="coordinator" cedula={cedula} name={name} />
    </div>
  )
}

const CROSS_FILTERS = [
  { value: 'all', label: 'Todos' },
  { value: 'found', label: 'En censo' },
  { value: 'not_found', label: 'No encontrados' },
  { value: 'not_crossed', label: 'Sin cruzar' },
]

function LeaderSection({ data, cedula, name }) {
  const hasPhotos = useCampaignHas('photos')
  const [search, setSearch] = useState('')
  const [crossFilter, setCrossFilter] = useState('all')
  const [visible, setVisible] = useState(LIST_PAGE)
  const t = data.totals
  const affiliates = data.affiliates.filter((a) => matchesSearch(a, search) && (crossFilter === 'all' || a.crossStatus === crossFilter))

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <SectionTitle
        right={
          data.pedagogyStatus && (
            <Badge className={STATUS_BADGE_CLASSES[data.pedagogyStatus]}>Pedagogía: {STATUS_LABELS[data.pedagogyStatus]}</Badge>
          )
        }
      >
        Como Líder
      </SectionTitle>
      <div className="mb-3">
        <Chain group={data.group} coordinator={data.coordinator} />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        <StatTile label="Afiliados" value={t.affiliates} />
        <StatTile label="En censo" value={`${percent(t.inCensus, t.affiliates)}%`} hint={`${t.inCensus} de ${t.affiliates}`} />
        <StatTile label="No encontrados" value={t.notFound} hint={t.notCrossed > 0 ? `${t.notCrossed} sin cruzar` : null} />
        {hasPhotos && (
          <StatTile label="Fotos aprobadas" value={t.photoApproved} hint={t.photoPending > 0 ? `${t.photoPending} por validar` : null} />
        )}
      </div>

      <SectionTitle>Sus afiliados</SectionTitle>
      {data.affiliates.length > 0 && (
        <>
          {data.affiliates.length > 8 && (
            <SearchBox
              value={search}
              onChange={(v) => {
                setSearch(v)
                setVisible(LIST_PAGE)
              }}
              placeholder="Buscar afiliado por nombre o cédula..."
            />
          )}
          <div className="flex flex-wrap gap-1 mb-2">
            {CROSS_FILTERS.map((f) => (
              <button
                key={f.value}
                onClick={() => {
                  setCrossFilter(f.value)
                  setVisible(LIST_PAGE)
                }}
                className={`text-xs px-2.5 py-1 rounded-full border ${crossFilter === f.value ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-600 border-gray-200 hover:border-purple-300'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </>
      )}
      {data.affiliates.length === 0 ? (
        <p className="text-sm text-gray-400">Todavía no tiene afiliados.</p>
      ) : (
        <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
          {affiliates.slice(0, visible).map((a) => (
            <div key={a.cedula} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <PersonLink cedula={a.cedula} className="text-sm font-medium">
                  {titleCaseName(a.name)}
                </PersonLink>
                {a.isSelf && <span className="ml-1 text-xs text-gray-400">(él mismo)</span>}
                <p className="text-xs text-gray-400">
                  CC {a.cedula}
                  {a.votingPlace ? ` · ${a.votingPlace}${a.votingTable ? `, mesa ${a.votingTable}` : ''}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                <Badge className={CROSS_STATUS[a.crossStatus]?.className}>{CROSS_STATUS[a.crossStatus]?.label}</Badge>
                {hasPhotos && <Badge className={PHOTO_STATUS[a.photoStatus]?.className}>{PHOTO_STATUS[a.photoStatus]?.label}</Badge>}
              </div>
            </div>
          ))}
          {affiliates.length === 0 && <p className="text-sm text-gray-400 px-3 py-2">Ningún afiliado coincide.</p>}
        </div>
      )}
      {affiliates.length > visible && (
        <button onClick={() => setVisible((v) => v + LIST_PAGE)} className="mt-2 text-sm text-purple-700 hover:underline">
          Ver más ({affiliates.length - visible} restantes)
        </button>
      )}
      <ClaimsSection scope="leader" cedula={cedula} name={name} />
    </div>
  )
}

function AffiliateSection({ data, alsoLeader }) {
  // Una campaña Edil no tiene fotos ni llamadas (ver utils/campaignFeatures.js).
  const hasPhotos = useCampaignHas('photos')
  const hasCalls = useCampaignHas('calls')
  const cross = CROSS_STATUS[data.crossStatus]
  const photo = PHOTO_STATUS[data.photoStatus]
  const hasVotingData = data.votingPlace || data.votingMunicipality || data.votingTable

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <SectionTitle>{alsoLeader ? 'Dónde vota' : 'Como Afiliado'}</SectionTitle>
      {!alsoLeader && (
        <div className="mb-3">
          <Chain group={data.group} coordinator={data.coordinator} leader={data.leader} />
        </div>
      )}

      <div className="flex flex-wrap gap-1 mb-3">
        {cross && <Badge className={cross.className}>{cross.label}</Badge>}
        {/* La del volante (día importante); la foto de la persona va arriba */}
        {photo && hasPhotos && <Badge className={photo.className}>Volante: {photo.label.toLowerCase()}</Badge>}
        {data.pedagogyFlagReason && (
          <Badge className="bg-red-100 text-red-700">
            Marcado para eliminar: {AFFILIATE_FLAG_REASON_LABEL[data.pedagogyFlagReason] ?? data.pedagogyFlagReason}
          </Badge>
        )}
      </div>

      {hasVotingData ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-3">
          <Field label="Puesto de votación">{data.votingPlace}</Field>
          <Field label="Mesa">{data.votingTable}</Field>
          <Field label="Dirección del puesto">{data.votingAddress}</Field>
          <Field label="Localidad">{data.votingLocality}</Field>
          <Field label="Zona">{data.votingZone}</Field>
          <Field label="Municipio">{data.votingMunicipality}</Field>
          <Field label="Departamento">{data.votingDepartment}</Field>
        </div>
      ) : (
        <p className="text-sm text-gray-400 mb-3">
          {data.crossStatus === 'not_crossed'
            ? 'Todavía no se ha cruzado contra el censo.'
            : 'No apareció en el censo — sin puesto de votación.'}
        </p>
      )}

      {!alsoLeader && (
        <div className="border-t border-gray-100 pt-3 grid grid-cols-2 gap-3">
          <Field label="Registrado">{data.registeredAt ? formatDate(data.registeredAt) : null}</Field>
          {hasCalls && (
            <Field label="Llamadas">
              {data.calls.total === 0 ? (
                'Nadie lo ha llamado todavía'
              ) : (
                <span className="flex flex-wrap items-center gap-1">
                  {data.calls.total} — última:
                  <Badge className={CALL_RESULT_CLASS[data.calls.last.result]}>{CALL_RESULT_LABEL[data.calls.last.result]}</Badge>
                  <span className="text-xs text-gray-400">
                    {formatDate(data.calls.last.calledAt)}
                    {data.calls.last.callerName ? ` por ${titleCaseName(data.calls.last.callerName)}` : ''}
                  </span>
                </span>
              )}
            </Field>
          )}
        </div>
      )}
    </div>
  )
}

// "Imprimir ficha": la ficha en PDF, por la vista previa (ver utils/personSheetPdf.js),
// con la foto de la persona arriba si tiene (la entrega el servidor: la miniatura; se pide
// aquí y no se toma de la ficha, por si se imprime antes de que la ficha la termine de cargar)
function PrintSheetButton({ detail }) {
  const hasPhotos = useCampaignHas('photos')
  const hasPersonPhotos = useCampaignHas('personPhotos')
  const hasCalls = useCampaignHas('calls')
  const [busy, setBusy] = useState(false)
  async function print() {
    setBusy(true)
    try {
      const [{ printPersonSheet }, image] = await Promise.all([import('../utils/personSheetPdf.js'), hasPersonPhotos ? sheetPhoto(detail.person.cedula) : null])
      printPersonSheet(detail, { hasPhotos, hasCalls }, image)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      onClick={print}
      disabled={busy}
      className="text-xs text-gray-700 border border-gray-300 rounded px-2.5 py-1 hover:bg-gray-100 disabled:opacity-50"
    >
      {busy ? 'Preparando…' : '🖨 Imprimir ficha'}
    </button>
  )
}

// Ficha de consulta (solo lectura) — se abre encima de cualquier pantalla
// desde PersonDetailProvider. stack es el camino recorrido (cédulas); la
// última es la que se muestra.
// canEdit: Admin y Supervisor ven "Editar" en la ficha (el Visor no).
// notebook: el Visor ve «Anotar», sus notas y sus reuniones (ver PersonNotebookSection).
// visorNotebook: el Admin ve las reuniones del Visor y cuántas notas tiene (ver AdminPersonNotebook).
function PersonDetailPanel({ stack, onBack, onJump, onClose, canEdit = false, notebook = false, visorNotebook = false }) {
  const current = stack[stack.length - 1]
  const personPhoto = usePersonPhoto(current)
  const [loaded, setLoaded] = useState({ cedula: null, data: null, error: null })
  const [names, setNames] = useState({})
  const [version, setVersion] = useState(0)
  const cache = useRef(new Map())

  // Después de editar: se olvida todo lo guardado (una transferencia cambia
  // también la ficha del coordinador/líder de antes y del de ahora) y se
  // vuelve a pedir la ficha actual.
  function reload() {
    cache.current.clear()
    setVersion((v) => v + 1)
  }

  useEffect(() => {
    let cancelled = false
    const cached = cache.current.get(current)
    const request = cached ? Promise.resolve(cached) : api.get(`/lookup/person/${encodeURIComponent(current)}`).then((res) => res.data)
    request
      .then((data) => {
        cache.current.set(current, data)
        if (cancelled) return
        setLoaded({ cedula: current, version, data, error: null })
        setNames((prev) => ({ ...prev, [current]: titleCaseName(personName(data.person)) }))
      })
      .catch((err) => {
        if (cancelled) return
        setLoaded({
          cedula: current,
          version,
          data: null,
          error: err.response?.status === 404 ? 'No encontramos a nadie con esta cédula.' : 'No se pudo cargar la ficha. Intenta de nuevo.',
        })
      })
    return () => {
      cancelled = true
    }
  }, [current, version])

  useEffect(() => {
    function onKey(e) {
      // Con el formulario de Editar (o una ventana de la foto) abierto encima, Escape no cierra la ficha
      // (se perdería lo que se estaba escribiendo).
      if (e.key === 'Escape' && !document.querySelector('[data-modal="entity-edit"].z-\\[1200\\], [data-photo-viewer], [data-over-ficha]')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const loading = loaded.cedula !== current || loaded.version !== version
  const detail = loading ? null : loaded.data

  return (
    <div className="fixed inset-0 bg-black/40 z-[1100] flex justify-end" onClick={onClose}>
      <div className="bg-gray-50 w-full max-w-3xl h-full overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-2 z-10">
          {stack.length > 1 && (
            <button onClick={onBack} className="text-sm text-purple-700 hover:text-purple-900 shrink-0">
              ← Atrás
            </button>
          )}
          <nav className="flex-1 min-w-0 flex items-center gap-1 text-sm overflow-x-auto whitespace-nowrap">
            {stack.map((cedula, i) => {
              const isLast = i === stack.length - 1
              const label = names[cedula] || cedula
              return (
                <span key={`${cedula}-${i}`} className="flex items-center gap-1">
                  {i > 0 && <span className="text-gray-300">›</span>}
                  {isLast ? (
                    <span className="font-semibold text-gray-800">{label}</span>
                  ) : (
                    <button onClick={() => onJump(i)} className="text-gray-500 hover:text-purple-700 hover:underline">
                      {label}
                    </button>
                  )}
                </span>
              )
            })}
          </nav>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-2xl leading-none shrink-0" aria-label="Cerrar">
            ×
          </button>
        </div>

        <div className="p-4 space-y-4">
          <p className="text-xs text-gray-400">
            {canEdit
              ? 'Ficha de la persona — para cambiar sus datos o transferirla, usa Editar.'
              : 'Ficha de consulta — aquí solo se mira.'}
          </p>

          {loading && (
            <div className="flex justify-center py-16">
              <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
            </div>
          )}

          {!loading && loaded.error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-4 py-3">{loaded.error}</p>}

          {detail && (
            <>
              <PersonCard
                detail={detail}
                photo={personPhoto}
                canEdit={canEdit}
                actions={
                  <div className="flex flex-wrap gap-2">
                    {canEdit && <PersonEditButton key={current} detail={detail} onSaved={reload} onDeleted={reload} />}
                    <PrintSheetButton detail={detail} />
                  </div>
                }
              />
              {/* Si se eliminó antes como afiliado (Admin y Supervisor) */}
              {canEdit && <PersonRemovalHistory key={`r-${current}`} cedula={current} />}
              {notebook && (
                <PersonNotebookSection
                  key={`n-${current}`}
                  cedula={current}
                  name={personName(detail.person)}
                  role={detail.coordinator ? 'coordinator' : detail.leader ? 'leader' : detail.affiliate ? 'affiliate' : 'other'}
                />
              )}
              {visorNotebook && <AdminPersonNotebook key={`v-${current}`} cedula={current} name={personName(detail.person)} />}
              <PersonPhotos
                cedula={current}
                meetingPhotosPath={
                  notebook
                    ? `/notebook/person/${encodeURIComponent(current)}/photos`
                    : visorNotebook
                      ? `/notebook-admin/person/${encodeURIComponent(current)}/photos`
                      : null
                }
              />
              <LeaderActivities key={`a-${current}`} cedula={current} />
              {detail.coordinator && (
                <CoordinatorSection key={`c-${current}`} data={detail.coordinator} cedula={current} name={personName(detail.person)} />
              )}
              {detail.leader && (
                <LeaderSection key={`l-${current}`} data={detail.leader} cedula={current} name={personName(detail.person)} />
              )}
              {detail.affiliate && <AffiliateSection data={detail.affiliate} alsoLeader={!!detail.leader && detail.affiliate.isSelf} />}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default PersonDetailPanel
