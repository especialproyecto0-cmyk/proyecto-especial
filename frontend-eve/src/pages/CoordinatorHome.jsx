import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import api from '../api/axios.js'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useHashRoute, { navigate } from '../hooks/useHashRoute.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import useOfflineQueue from '../hooks/useOfflineQueue.js'
import useConfirm from '../hooks/useConfirm.jsx'
import usePersonPhotoQueue from '../hooks/usePersonPhotoQueue.js'
import { SearchBox } from './assignmentsUi.jsx'
import { FieldPage, NoticeBox, StatusTag } from './FieldUi.jsx'
import { cleanRequired, focusField, missingFields, missingSummary } from '../utils/requiredFields.js'
import { OfflineBanner, OfflinePill, OfflineReview } from './OfflineQueueBar.jsx'
import { PersonFields, PersonProblem } from './PersonFormFields.jsx'
import CoordinatorDashboard from './CoordinatorDashboard.jsx'
import CoordinatorTransport from './CoordinatorTransport.jsx'
import FieldActivities from './FieldActivities.jsx'
import { pendingActivityOps } from '../utils/activityQueue.js'
import { campaignHas } from '../utils/campaignFeatures.js'
import { RoleSwitch } from './Header.jsx'
import { canSwitchRole, canSwitchToLeader } from '../utils/roleSwitch.js'
import NoSignalBanner from './NoSignalBanner.jsx'
import Sheet from './Sheet.jsx'
import { PersonAvatar, PhotoConfirm, PhotoSources } from './PersonPhotoPicker.jsx'
import OptionalPhotoField from './OptionalPhotoField.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { getKept, readDraft, writeDraft } from '../utils/offlineData.js'
import { isUnreachable, ownerOf, pendingFor, pendingText } from '../utils/offlineQueue.js'
import { cleanPayload, personProblem } from '../utils/personForm.js'
import { correctionPayload, matchesPerson, whenText } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { coordinatorNotice, digitBanner, DRAFT_STATES, longDay, returnedText } from '../utils/coordinatorDigit.js'
import { ACCESS_UNTIL_EVENT, hideAccessBanner, timeText } from '../utils/accessDeadline.js'
import { uploadCoordinatorDraftPhoto } from '../utils/photoUpload.js'
import { DEFAULT_ALERTS, typingWarnings } from '../utils/coordinatorAlerts.js'
import ReturnedFlow from './ReturnedFlow.jsx'
import CoordinatorHelpersCard from './CoordinatorHelpersCard.jsx'
import { coordinatorFirstName, helperLacksPhotosText } from '../utils/coordinatorHelpers.js'
import CoordinatorSearch from './CoordinatorSearch.jsx'
import LeaderDashboard from './LeaderDashboard.jsx'
import { slug as slugOf, useWords, words } from '../utils/words.js'
import { leaderDigitTag, leaderInviteText } from '../utils/leaderDigit.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import {
  draftChipOptions,
  draftMatchesChip,
  leaderChipOptions,
  leaderMatchesChip,
  leaderTotals,
  leaderTotalsText,
  pendingText as leaderPendingText,
} from '../utils/coordinatorLists.js'
import {
  allTypists,
  correctedText,
  hasTeam,
  leaderFor,
  matchesWho,
  returnedSplitText,
  teamChips,
  typedByText,
  typistFirst,
  typistsLine,
  whoChips,
} from '../utils/coordinatorTeam.js'

// El coordinador con su cuenta. Lo que ve lo decide el Admin, coordinador por
// coordinador (Cargas › Digitadores › Coordinadores): «Digitar» los afiliados
// de sus propios líderes (con fecha límite), «Lo que no entró» (con el motivo)
// y «Mis Líderes» (su pantalla de siempre). Lo que digita va a su planilla y
// lo revisa un verificador antes de entrar a la base; para corregir algo que
// no entró, lo vuelve a digitar completo. Sin señal, se guarda en el equipo y
// se sube solo (ver useOfflineQueue). Ver coordinator-digit.service.ts.
//
// En Digitar se ve un solo plazo: el que se vence primero, el de digitar o el
// de su cuenta (ver digitBanner). Con «Foto obligatoria para digitar», primero
// pone su foto y, antes de digitarle a un líder, la de ese líder (solo si no
// tienen; después solo el admin la cambia). Sin señal, la foto se guarda en el
// equipo y se sube sola (ver usePersonPhotoQueue).
//
// El Ayudante de un coordinador (me.helperOf) usa esta misma pantalla: digita
// para los líderes de su coordinador, con su plazo; sin «Mis Líderes» ni fotos
// obligatorias. Al coordinador que tiene ayudantes le sale «Tus ayudantes para
// digitar», con el usuario y la contraseña de cada uno y cómo va cada uno
// (CoordinatorHelpersCard). El coordinador ve y maneja toda su lista: lo suyo y lo
// de sus ayudantes, cada registro con quién lo digitó, y puede ver lo de uno solo
// («Quién digitó»). El ayudante sigue viendo solo lo suyo (ver utils/coordinatorTeam.js).

// affiliates: el líder que digita su propia gente (punto 91) tiene también su «Mis afiliados».
// Con las palabras neutras (punto 94, utils/words.js): «Mis promotores» y #/mis-promotores; las
// direcciones de siempre (#/mis-lideres, #/mis-afiliados) siguen sirviendo.
const slugs = (w = words()) => ({
  affiliates: `mis-${slugOf(w.affiliate.many)}`,
  digit: 'digitar',
  notIn: 'no-entraron',
  leaders: `mis-${slugOf(w.leader.many)}`,
  transport: 'transporte',
  activities: 'actividades',
})
const OLD_SLUGS = { 'mis-afiliados': 'affiliates', 'mis-lideres': 'leaders' }
const labels = (w) => ({
  affiliates: `Mis ${w.affiliate.many}`,
  digit: 'Digitar',
  notIn: 'Lo que no entró',
  leaders: `Mis ${w.leader.many}`,
  transport: 'Transporte',
  activities: 'Actividades',
})
// En la barra de abajo del celular, con 5 pestañas, «Lo que no entró» no cabe
const SHORT_LABELS = { notIn: 'No entró' }
const POST = '/coordinator-digit/affiliates'
const KIND = 'coordinator-affiliate'
// Los mismos campos que el digitador en la planilla de un líder
const OMIT = ['phone2', 'email', 'sex', 'birthDate']
const EMPTY = { cedula: '', firstName: '', lastName: '', phone: '', address: '', neighborhood: '', municipality: '' }
const BLOCKING = ['same', 'other', 'invalid', 'pending-same']
const SAVE_TIMEOUT_MS = 15_000
const STEP = 30
const TONES = { warn: 'bg-warn/10 text-ink border-warn/40', bad: 'bg-bad/10 text-ink border-bad/40' }
const n = (value) => (value ?? 0).toLocaleString('es-CO')

// El líder que digita su propia gente (punto 91) usa esta misma pantalla, con «Mis afiliados»,
// «Digitar» (solo para él) y «Lo que no entró» (ver LeaderHome).
function CoordinatorHome({ user, onLogout, onSwitchRole }) {
  useHeartbeat()
  const leaderMode = user?.role === 'leader'
  const route = useHashRoute()
  const [me, setMe] = useState(null)
  const [error, setError] = useState('')
  // Transporte: sus carros para el día de elecciones (sale solo si la campaña le dio carros)
  const [transport, setTransport] = useState(null)

  const hasMe = useRef(false)
  const loadMe = useCallback(() => {
    getKept(() => api.get('/coordinator-digit/me'), 'coordinador')
      .then((data) => {
        hasMe.current = true
        setMe(data)
        setError('')
      })
      .catch((err) => {
        // 403: ya no puede entrar aquí (por ejemplo, el ayudante cuyo coordinador se suspendió, punto 92):
        // se le dice aunque ya tuviera la pantalla abierta
        if (err.response?.status === 403) {
          hasMe.current = false
          setMe(null)
        } else if (hasMe.current) return
        setError(
          isUnreachable(err)
            ? 'Sin señal. La primera vez en este equipo necesitas internet.'
            : err.response?.data?.message || 'No se pudo cargar tu cuenta',
        )
      })
  }, [])
  useEffect(() => {
    loadMe()
  }, [loadMe])
  const loadTransport = useCallback(() => {
    if (user?.role !== 'coordinator') return
    api
      .get('/transport/mine')
      .then((r) => setTransport(r.data))
      .catch(() => undefined)
  }, [user?.role])
  useEffect(() => {
    loadTransport()
  }, [loadTransport])
  // Actividades con sus líderes (punto 64): la pestaña sale solo mientras haya una abierta para
  // los coordinadores (y no en una campaña Edil). Sin señal, la última que se vio.
  const [activities, setActivities] = useState(null)
  const loadActivities = useCallback(() => {
    if (user?.role !== 'coordinator' || !campaignHas(user?.campaign?.type ?? 'concejal', 'activities')) return
    getKept(() => api.get('/activities/mine'), 'actividades')
      .then((data) => setActivities(data?.activities ?? []))
      .catch(() => undefined)
  }, [user?.role, user?.campaign?.type])
  useEffect(() => {
    loadActivities()
  }, [loadActivities])
  useVisibleInterval(loadActivities, 60_000)
  // Entregas que quedaron en el celular (o que no entraron): la pestaña sigue saliendo aunque ya no haya
  // ninguna abierta, para subirlas o decir por qué no entraron
  const [activityQueue, setActivityQueue] = useState(0)
  useEffect(() => {
    if (user?.role !== 'coordinator') return
    pendingActivityOps(ownerOf(user))
      .then((ops) => setActivityQueue(ops.length))
      .catch(() => undefined)
  }, [user])
  // Si el Admin le cambia algo (le abre o le cierra el plazo), se entera solo
  useVisibleInterval(loadMe, 60_000)

  // Las palabras de las pestañas y sus direcciones (palabras neutras, punto 94)
  const w = useWords()
  const SLUGS = slugs(w)
  const LABELS = labels(w)
  // Las pestañas que el Admin le habilitó, en este orden
  const views = !me
    ? []
    : leaderMode
      ? [
          'affiliates',
          ...(me.digit !== 'off' ? ['digit'] : []),
          ...(me.showRejected && (me.digit !== 'off' || me.leaderSelf?.typedBefore) ? ['notIn'] : []),
        ]
      : [
        ...(me.digit !== 'off' ? ['digit'] : []),
        ...(me.showRejected ? ['notIn'] : []),
        ...(me.showLeaders ? ['leaders'] : []),
        // Transporte: si tiene carros, si el admin lo habilitó para recomendar o si ya recomendó alguno
        ...(transport && (transport.cars > 0 || transport.canRecommend || transport.list?.length > 0) ? ['transport'] : []),
        ...(activities?.length > 0 || activityQueue > 0 ? ['activities'] : []),
      ]
  const [slug, target] = route.path
  const view = views.find((v) => SLUGS[v] === slug || OLD_SLUGS[slug] === v) ?? views[0]

  // Sus líderes con lo de cada uno (enviados, por corregir, lo que no entró): los usa «Digitar» y de
  // aquí salen los números de sus pestañas, así se ven desde cualquier pestaña. Se piden al entrar y
  // al pasar a «Digitar» o «Lo que no entró», o salir de ahí. Sin señal, lo último que se vio.
  const usesDigitLeaders = Boolean(me && (me.digit !== 'off' || me.showRejected))
  const onDigitView = view === 'digit' || view === 'notIn'
  const [digitLeaders, setDigitLeaders] = useState(null)
  const loadDigitLeaders = useCallback(() => {
    getKept(() => api.get('/coordinator-digit/leaders'), 'lideres-coordinador')
      .then(setDigitLeaders)
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (usesDigitLeaders) loadDigitLeaders()
  }, [usesDigitLeaders, onDigitView, loadDigitLeaders])

  if (!me) {
    return (
      <FieldPage
        title={leaderMode ? `Mis ${w.affiliate.many}` : w.coordinator.One}
        name={titleCaseName(user?.username ?? '')}
        avatar={<PersonAvatar name={user?.name ?? user?.username} size="w-9 h-9 text-[12px]" />}
        onLogout={onLogout}
      >
        <NoSignalBanner inline />
        {error ? (
          <NoticeBox tone="bad" role="alert">
            {error}
          </NoticeBox>
        ) : (
          <p role="status" className="text-[14px] text-ink-2">
            Cargando…
          </p>
        )}
      </FieldPage>
    )
  }

  // Si también es Líder: «Ver como» solo con «Mis Líderes» (ver canSwitchToLeader). El líder que
  // también es coordinador vuelve a su vista de coordinador como siempre.
  const switchRole = leaderMode || canSwitchToLeader(me) ? onSwitchRole : undefined
  // Los números de las pestañas: lo que tiene por corregir (en rojo), lo que no entró y las
  // actividades abiertas
  const sumOf = (key) => (digitLeaders ?? []).reduce((sum, l) => sum + (l[key] ?? 0), 0)
  const counts = { digit: sumOf('returned'), notIn: sumOf('notIn'), activities: activities?.length ?? 0 }
  // La misma página en todas las pestañas (punto 79): el encabezado con su foto, el nombre de la
  // pestaña y el suyo, las pestañas abajo y «Ver como» si también es Líder
  const shell = {
    title: view ? LABELS[view] : me.helperOf ? 'Ayudante' : w.coordinator.One,
    name: personLine(me, w),
    avatar: <PersonAvatar src={me.photo?.thumbUrl} name={me.name} size="w-9 h-9 text-[12px]" />,
    onLogout,
    tabs: views.map((v) => ({ id: v, label: LABELS[v], short: SHORT_LABELS[v], count: counts[v], alert: v === 'digit' })),
    activeTab: view,
    onTab: (v) => navigate({ path: [SLUGS[v]] }, { replace: true }),
    roleSwitch: canSwitchRole(user, switchRole) ? <RoleSwitch current={user.role} onSwitchRole={switchRole} /> : null,
  }

  if (!view) {
    return (
      <FieldPage {...shell}>
        <NoSignalBanner inline />
        <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
          <p className="text-[17px] font-semibold text-ink">
            {me.helperOf ? `${titleCaseName(me.helperOf.name)} todavía no tiene habilitado digitar` : 'Todavía no tienes nada habilitado'}
          </p>
          <p className="text-[14px] text-ink-2 mt-1">
            Cuando el admin {me.helperOf ? 'se lo habilite' : 'te habilite algo'}, te aparece aquí. Puedes cerrar y volver a entrar más tarde.
          </p>
        </div>
      </FieldPage>
    )
  }
  if (view === 'transport') {
    return (
      <FieldPage {...shell}>
        <NoSignalBanner inline />
        <CoordinatorTransport data={transport} onChanged={setTransport} />
      </FieldPage>
    )
  }
  if (view === 'activities') {
    return (
      <FieldPage {...shell}>
        <NoSignalBanner inline />
        <FieldActivities user={user} activities={activities ?? []} onCountsChanged={loadActivities} onQueueChanged={setActivityQueue} />
      </FieldPage>
    )
  }
  if (view === 'leaders') {
    return (
      <FieldPage {...shell}>
        <NoSignalBanner inline />
        <CoordinatorDashboard user={user} />
      </FieldPage>
    )
  }
  // El líder: sus afiliados y la foto del volante, como siempre, con el aviso de que ya puede digitar
  if (view === 'affiliates') {
    const invite = leaderInviteText(me)
    return (
      <FieldPage {...shell}>
        <NoSignalBanner inline />
        {invite && (
          <NoticeBox
            tone="ok"
            icon="📝"
            action={
              <button
                type="button"
                onClick={() => navigate({ path: [SLUGS.digit] }, { replace: true })}
                className="shrink-0 min-h-10 px-3 rounded-full bg-accent text-white text-[14px] font-semibold"
              >
                Ir a Digitar
              </button>
            }
          >
            {invite}
          </NoticeBox>
        )}
        <LeaderDashboard user={user} embedded />
      </FieldPage>
    )
  }
  return (
    <DigitPage
      user={user}
      me={me}
      view={view}
      target={target}
      shell={shell}
      leaders={digitLeaders}
      loadLeaders={loadDigitLeaders}
      onReloadMe={loadMe}
    />
  )
}

// Debajo del título: su nombre (el Ayudante, también de quién es ayudante; el líder, «líder»)
const personLine = (me, w) =>
  me.helperOf
    ? `${titleCaseName(me.name)} · ayudante de ${titleCaseName(me.helperOf.name)}`
    : me.leaderSelf
      ? `${titleCaseName(me.name)} · ${w.leader.one}`
      : titleCaseName(me.name)

// shell: lo de la página de campo (encabezado, pestañas y «Ver como», ver CoordinatorHome). leaders y
// loadLeaders: sus líderes con lo de cada uno (los trae CoordinatorHome, para los números de las pestañas).
function DigitPage({ user, me, view, target, shell, leaders, loadLeaders, onReloadMe }) {
  const w = useWords()
  const SLUGS = slugs(w)
  const [reviewing, setReviewing] = useState(false)
  // «Corregir ahora»: { leader } (null: de todos sus líderes); version: para recargar lo de un líder después
  const [fixing, setFixing] = useState(null)
  const [version, setVersion] = useState(0)
  // La cédula que buscó en «Buscar en todo lo que enviaste»: al abrir su líder, queda a la vista
  const [focus, setFocus] = useState('')
  // «Quién digitó» en sus líderes: 'all', 'me' o el usuario de un ayudante
  const [who, setWho] = useState('all')
  const queue = useOfflineQueue(ownerOf(user), { onUploaded: loadLeaders })
  const reloadPhotos = useCallback(() => {
    loadLeaders()
    onReloadMe()
  }, [loadLeaders, onReloadMe])
  const photos = usePersonPhotoQueue(ownerOf(user), { onUploaded: reloadPhotos })

  // Un solo plazo a la vista: el de la cuenta va en la misma línea que el de digitar
  useEffect(() => hideAccessBanner(), [])
  const [accessUntil, setAccessUntil] = useState(undefined)
  useEffect(() => {
    const onUpdate = (e) => setAccessUntil(e.detail ?? null)
    window.addEventListener(ACCESS_UNTIL_EVENT, onUpdate)
    return () => window.removeEventListener(ACCESS_UNTIL_EVENT, onUpdate)
  }, [])
  const banner = digitBanner({ ...me, accessUntil: accessUntil === undefined ? me.accessUntil : accessUntil })

  const open = (cedula) => navigate({ path: [SLUGS.digit, cedula] }, { state: { fromList: true } })
  function back() {
    setFocus('')
    loadLeaders()
    if (window.history.state?.fromList) window.history.back()
    else navigate({ path: [SLUGS.digit] }, { replace: true })
  }
  // El líder digita solo para sí mismo: su planilla de una vez, con sus pestañas
  const self = me.leaderSelf ?? null
  const inPlanilla = view === 'digit' && Boolean(target || self)
  const hideShell = inPlanilla && !self
  const closed = me.digit === 'closed'
  const ownPending = photos.pending[me.cedula]
  const needsOwnPhoto = view === 'digit' && me.photoRequired && me.digit === 'open' && !me.helperOf && !me.photo && !ownPending
  // El Ayudante con la foto obligatoria: sin la foto del coordinador tampoco digita
  const waitsForCoordinator = view === 'digit' && me.photoRequired && me.digit === 'open' && Boolean(me.helperOf) && !me.helperOf.hasPhoto
  const blocked = needsOwnPhoto || waitsForCoordinator
  const ownPhoto = ownPending ?? me.photo?.thumbUrl
  const totalReturned = (leaders ?? []).reduce((sum, l) => sum + (l.returned ?? 0), 0)
  // Con ayudantes que ya digitaron, su lista es de todos: cada cosa dice quién la digitó
  const team = !me.helperOf && hasTeam(leaders)
  function seeHelper(username) {
    setWho(username)
    document.getElementById('tus-lideres')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // En la planilla de un líder: sin las pestañas ni «Ver como» (vuelve con «Volver»)
  return (
    <FieldPage
      {...shell}
      avatar={<PersonAvatar src={ownPhoto} name={me.name} size="w-9 h-9 text-[12px]" />}
      tabs={hideShell ? [] : shell.tabs}
      roleSwitch={hideShell ? null : shell.roleSwitch}
      pill={<OfflinePill queue={queue} onOpen={() => setReviewing(true)} />}
      logoutMessage={
        queue.pending.length > 0
          ? `Tienes ${pendingText(queue.pending.length)} sin subir. No se pierden: se suben cuando vuelvas a entrar con tu usuario en este equipo.`
          : undefined
      }
    >
      <OfflineBanner queue={queue} onOpen={() => setReviewing(true)} />
      {reviewing && <OfflineReview queue={queue} onClose={() => setReviewing(false)} />}

      {view === 'digit' && closed && (
        <NoticeBox
          tone="warn"
          role="note"
          title={`${me.helperOf ? `El plazo para digitar de ${titleCaseName(me.helperOf.name)}` : 'El plazo para digitar'} se cerró el ${longDay(me.digitUntil)} a las ${timeText(me.digitUntil)}`}
        >
          {me.helperOf
            ? `Lo que enviaste sigue su camino: lo revisa el verificador. Cuando el admin le dé más tiempo a ${titleCaseName(me.helperOf.name)}, puedes seguir.`
            : self
              ? `Lo que enviaste sigue su camino: lo revisa el verificador de tu ${w.coordinator.one}. Si necesitas más tiempo, díselo a tu ${w.coordinator.one}.`
              : 'Lo que enviaste sigue su camino: lo revisa el verificador. Si necesitas más tiempo, comunícate con el admin.'}
        </NoticeBox>
      )}
      {view === 'digit' && !closed && banner && (
        <NoticeBox tone={banner.tone === 'soon' ? 'warn' : 'info'} icon={banner.tone === 'soon' ? '⏱' : '📅'}>
          <span className={banner.tone === 'soon' ? 'font-semibold' : ''}>{banner.text}</span>
        </NoticeBox>
      )}
      {photos.notice && (
        <NoticeBox
          tone="warn"
          action={
            <button type="button" onClick={photos.clearNotice} aria-label="Cerrar aviso" className="text-lg leading-none text-ink-2 hover:text-ink">
              ×
            </button>
          }
        >
          {photos.notice}
        </NoticeBox>
      )}
      {view === 'digit' && ownPending && (
        <NoticeBox tone="warn" icon="📶">
          Sin señal: tu foto quedó guardada en este celular y se sube sola cuando vuelva la señal.
        </NoticeBox>
      )}

      {needsOwnPhoto && <PersonPhotoStep own cedula={me.cedula} name={titleCaseName(me.name)} photos={photos} onSaved={reloadPhotos} />}
      {waitsForCoordinator && <WaitingCoordinatorPhoto first={coordinatorFirstName(me.helperOf.name)} onRecheck={reloadPhotos} />}

      {view === 'digit' && !blocked && !inPlanilla && totalReturned > 0 && (
        <ReturnedBanner
          count={totalReturned}
          split={team ? returnedSplitText(allTypists(leaders)) : ''}
          closed={closed}
          onFix={() => setFixing({ leader: null })}
        />
      )}
      {fixing && (
        <ReturnedFlow
          leaderCedula={fixing.leader}
          initialWho={fixing.who ?? 'all'}
          leaders={leaders ?? []}
          me={me}
          onClose={() => setFixing(null)}
          onDone={() => {
            setFixing(null)
            loadLeaders()
            setVersion((v) => v + 1)
          }}
          renderPhoto={(draft, done) => <PhotoSheet draft={draft} onClose={done} onDone={done} />}
        />
      )}
      {view === 'digit' && !blocked && self && !closed && (
        <NoticeBox role="note" icon="📋">
          Digita a tu gente. Lo que guardas lo revisa el verificador de tu {w.coordinator.one} antes de entrar a la base.
        </NoticeBox>
      )}
      {view === 'digit' &&
        !blocked &&
        (target || self ? (
          <LeaderDigit
            cedula={self ? self.cedula : target}
            leaders={leaders}
            me={me}
            closed={closed}
            queue={queue}
            photos={photos}
            version={version}
            focusCedula={focus}
            team={team}
            onFix={() => setFixing({ leader: self ? self.cedula : target })}
            onBack={self ? null : back}
            onSaved={loadLeaders}
            onPhotoSaved={reloadPhotos}
          />
        ) : (
          <>
            {!me.helperOf && (
              <CoordinatorHelpersCard onSee={seeHelper} onFix={closed ? null : (username) => setFixing({ leader: null, who: username })} />
            )}
            {!closed &&
              (me.helperOf ? (
                <NoticeBox role="note" icon="📋">
                  <span className="font-semibold">Digitas para {titleCaseName(me.helperOf.name)}.</span> Escoge uno de sus {w.leader.many} y
                  digita sus {w.affiliate.many}. Lo que guardas lo revisa un verificador antes de entrar a la base.
                </NoticeBox>
              ) : (
                <NoticeBox role="note" icon="📋">
                  Escoge un {w.leader.one} y digita sus {w.affiliate.many}. Lo que guardas lo revisa un verificador antes de entrar a la base.
                  {team && ' Aquí ves lo tuyo y lo de tus ayudantes.'}
                </NoticeBox>
              ))}
            <CoordinatorSearch
              team={team}
              onOpen={(leaderCedula, cedula) => {
                setFocus(cedula)
                open(leaderCedula)
              }}
            />
            <LeaderList
              title={me.helperOf ? `${w.leader.Many} de ${titleCaseName(me.helperOf.name)}` : `Tus ${w.leader.many}`}
              leaders={leaders}
              showNotIn={me.showRejected}
              photoRequired={me.photoRequired && !closed}
              pending={photos.pending}
              onOpen={open}
              takenBy={me.helperOf ? coordinatorFirstName(me.helperOf.name) : null}
              team={team}
              who={who}
              onWho={setWho}
            />
          </>
        ))}

      {view === 'notIn' && <NotInList canDigit={me.digit === 'open'} onOpenLeader={open} />}
    </FieldPage>
  )
}

// takenBy: el Ayudante (las fotos las toma el coordinador: «Carlos»). team: el coordinador
// con ayudantes: las cifras son de todos y «Quién digitó» (who) deja ver las de uno solo.
function LeaderList({ leaders, showNotIn, photoRequired, pending, onOpen, title: givenTitle = null, takenBy = null, team = false, who = 'all', onWho }) {
  const [query, setQuery] = useState('')
  const [onlyNoPhoto, setOnlyNoPhoto] = useState(false)
  const [chip, setChip] = useState('all')
  const [shownCount, setShownCount] = useState(STEP)
  const w = useWords()
  const title = givenTitle ?? `Tus ${w.leader.many}`
  if (!leaders) return <p className="text-[14px] text-ink-2">Cargando tus {w.leader.many}…</p>
  if (leaders.length === 0)
    return <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-ink-2">Todavía no tienes {w.leader.many} a tu cargo.</p>
  const lacking = new Set(leaders.filter((l) => !l.hasPhoto && !pending[l.cedula]).map((l) => l.cedula))
  const filterNoPhoto = photoRequired && onlyNoPhoto && lacking.size > 0
  const whoOptions = team ? teamChips(leaders) : []
  const activeWho = whoOptions.some((c) => c.id === who) ? who : 'all'
  const whoLabel = whoOptions.find((c) => c.id === activeWho)?.label ?? ''
  // Con uno escogido, cada líder con lo de ese y solo los que tienen algo suyo
  const view = activeWho === 'all' ? leaders : leaders.map((l) => leaderFor(l, activeWho)).filter((l) => l.sent > 0)
  const chips = leaderChipOptions(view, { showNotIn })
  const activeChip = chips.some((c) => c.id === chip) ? chip : 'all'
  const shown = view.filter(
    (l) => matchesPerson(l, query) && (!filterNoPhoto || lacking.has(l.cedula)) && leaderMatchesChip(l, activeChip),
  )
  return (
    <section id="tus-lideres" className="rounded-card bg-surface shadow-card-sm p-4 scroll-mt-4" aria-label={title}>
      <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">
        {title} · {n(leaders.length)}
      </p>
      {photoRequired && lacking.size > 0 && (
        <div className="mt-2">
          <NoticeBox tone="warn" icon="📷" role="note">
            {takenBy
              ? helperLacksPhotosText(lacking.size, takenBy)
              : lacking.size === 1
                ? `A 1 de tus ${w.leader.many} le falta la foto. Sin foto no puedes digitarle.`
                : `A ${n(lacking.size)} de tus ${w.leader.many} les falta la foto. Sin foto no puedes digitarles.`}{' '}
            <button type="button" onClick={() => setOnlyNoPhoto((v) => !v)} className="font-semibold text-accent">
              {filterNoPhoto ? 'Ver todos' : 'Ver cuáles'}
            </button>
          </NoticeBox>
        </div>
      )}
      {leaders.length > 1 && (
        <div className="mt-2">
          <SearchBox
            value={query}
            onChange={(v) => {
              setQuery(v)
              setShownCount(STEP)
            }}
            placeholder={`Buscar ${w.leader.one} por nombre o cédula…`}
          />
        </div>
      )}
      <FilterChips
        options={chips.map((c) => ({ ...c, count: n(c.count) }))}
        active={activeChip}
        onSelect={(id) => {
          setChip(id)
          setShownCount(STEP)
        }}
        className="mt-2"
      />
      {whoOptions.length > 0 && (
        <div className="mt-2 pt-2 border-t border-hairline">
          <p className="text-[13px] font-semibold text-ink-2">Quién digitó</p>
          <FilterChips
            options={whoOptions.map((c) => ({ id: c.id, label: c.label, count: c.count === null ? undefined : n(c.count) }))}
            active={activeWho}
            onSelect={(id) => {
              onWho?.(id)
              setShownCount(STEP)
            }}
            className="mt-1"
          />
          {activeWho !== 'all' && (
            <p className="mt-1 text-[12px] text-ink-2">
              {activeWho === 'me' ? 'Lo que digitaste tú' : `Lo que digitó ${whoLabel}`}: {n(view.length)}{' '}
              {view.length === 1 ? w.leader.one : w.leader.many}.{' '}
              <button type="button" onClick={() => onWho?.('all')} className="min-h-9 font-medium text-accent">
                Ver lo de todos
              </button>
            </p>
          )}
        </div>
      )}
      <ul className="mt-1 divide-y divide-hairline">
        {shown.slice(0, shownCount).map((l) => (
          <li key={l.cedula}>
            <button
              type="button"
              onClick={() => onOpen(l.cedula)}
              className="w-full min-h-14 py-2.5 flex items-center gap-3 text-left hover:bg-field -mx-2 px-2 rounded-card-sm"
            >
              <PersonAvatar src={pending[l.cedula] ?? l.photo} name={l.name} size="w-11 h-11 text-[14px]" />
              <div className="flex-1 min-w-0">
                <p className="text-[15px] font-medium text-ink truncate">{titleCaseName(l.name)}</p>
                {leaderDigitTag(l.leaderDigit) && (
                  <p>
                    <StatusTag tone={leaderDigitTag(l.leaderDigit).tone}>{leaderDigitTag(l.leaderDigit).text}</StatusTag>
                  </p>
                )}
                {pending[l.cedula] ? (
                  <p className="text-[12px] text-ink-2">📷 Foto por subir (sin señal)</p>
                ) : (
                  photoRequired &&
                  lacking.has(l.cedula) && (
                    <p>
                      <StatusTag tone="orange">📷 {takenBy ? `Le falta la foto · se la toma ${takenBy}` : 'Falta la foto'}</StatusTag>
                    </p>
                  )
                )}
                <p className="text-[12px] text-ink-2">
                  {n(l.inBase ?? 0)} en la base ·{' '}
                  {l.sent === 0
                    ? team
                      ? 'todavía nadie le ha digitado'
                      : 'todavía no le has digitado'
                    : `${n(l.sent)} ${l.sent === 1 ? 'enviado' : 'enviados'}`}
                  {l.toVerify > 0 && ` · ${n(l.toVerify)} por verificar`}
                  {l.returned > 0 && <span className="text-warn font-medium"> · ↩ {returnedText(l.returned)}</span>}
                  {showNotIn && l.notIn > 0 && (
                    <span className="text-bad">
                      {' '}
                      · {n(l.notIn)} no {l.notIn === 1 ? 'entró' : 'entraron'}
                    </span>
                  )}
                </p>
                {team && activeWho === 'all' && typistsLine(l) && <p className="text-[12px] text-accent">{typistsLine(l)}</p>}
              </div>
              <span className="text-ink-2 text-xl" aria-hidden="true">
                ›
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ShowMoreButton remaining={shown.length - Math.min(shown.length, shownCount)} onClick={() => setShownCount((k) => k + STEP)} />
      {shown.length === 0 && <p className="text-[13px] text-ink-2 mt-2">Ningún {w.leader.one} con ese filtro.</p>}
    </section>
  )
}

// El Ayudante, con la foto obligatoria: las fotos las toma el coordinador. Mientras le
// falte la suya, no digita; a un líder sin foto, tampoco (ver backend helperPhotoProblem).
function WaitingCoordinatorPhoto({ first, onRecheck }) {
  const w = useWords()
  return (
    <section className="rounded-card bg-surface shadow-card-sm p-5 flex flex-col items-center text-center gap-3" aria-label="Todavía no puedes digitar">
      <span
        className="w-20 h-20 rounded-full border-2 border-dashed border-hairline bg-field flex items-center justify-center text-[28px]"
        aria-hidden="true"
      >
        👤
      </span>
      <p className="text-[17px] font-semibold text-ink">{first} todavía no ha puesto su foto</p>
      <p className="text-[15px] text-ink max-w-sm">Para digitar, primero {first} tiene que poner su propia foto desde su celular.</p>
      <p className="text-[14px] text-ink-2 max-w-sm">Cuando la ponga, aquí te salen sus {w.leader.many} para digitar.</p>
      <button type="button" onClick={onRecheck} className="min-h-11 px-5 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field">
        Ya la puso: revisar otra vez
      </button>
    </section>
  )
}

function LeaderPhotoMissing({ name, first, onBack, onRecheck }) {
  const w = useWords()
  return (
    <section className="rounded-card bg-surface shadow-card-sm p-5 flex flex-col items-center text-center gap-3" aria-label="Le falta la foto">
      <span
        className="w-20 h-20 rounded-full border-2 border-dashed border-hairline bg-field flex items-center justify-center text-[28px]"
        aria-hidden="true"
      >
        📷
      </span>
      <p className="text-[17px] font-semibold text-ink">{name.split(' ')[0]} todavía no tiene foto</p>
      <p className="text-[15px] text-ink max-w-sm">Sin la foto {w.leader.ofThe} no se le puede digitar.</p>
      <p className="text-[14px] text-ink-2 max-w-sm">
        La foto la toma {first} desde su celular. Apenas la tome, aquí mismo puedes digitar sus {w.affiliate.many}.
      </p>
      <button type="button" onClick={onBack} className="w-full max-w-sm min-h-12 rounded-full bg-accent text-white text-[16px] font-semibold hover:bg-accent-hover">
        Escoger otro {w.leader.one}
      </button>
      <button type="button" onClick={onRecheck} className="text-[14px] font-medium text-accent">
        Ya se la tomó: revisar otra vez
      </button>
    </section>
  )
}

// «Antes de digitar, pon tu foto» o «Primero, la foto de Carlos Ruiz»: con la
// foto obligatoria no sigue hasta guardarla. Sin señal se guarda en el equipo
// y se sube sola (ver usePersonPhotoQueue). Después solo el admin la cambia.
function PersonPhotoStep({ cedula, name, own = false, optional = false, photos, onSaved, onCancel }) {
  const w = useWords()
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setBusy(true)
    setError('')
    try {
      const out = await photos.save(cedula, file)
      setFile(null)
      onSaved(out)
    } catch (err) {
      if (err.status === 409) {
        // Ya tenía (la puso el admin mientras tanto): se recarga y queda la suya
        setFile(null)
        onSaved('had')
      }
      setError(err.serverMessage || err.message || 'No se pudo guardar la foto. Inténtalo otra vez.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="rounded-card bg-surface shadow-card-sm p-5 flex flex-col items-center text-center gap-3" aria-label="Foto">
      <span
        className="w-20 h-20 rounded-full border-2 border-dashed border-hairline bg-field flex items-center justify-center text-[28px]"
        aria-hidden="true"
      >
        📷
      </span>
      <p className="text-[17px] font-semibold text-ink">{own ? 'Antes de digitar, pon tu foto' : optional ? `La foto de ${name}` : `Primero, la foto de ${name}`}</p>
      <p className="text-[14px] text-ink-2 max-w-sm">
        {own
          ? 'Así tu admin te reconoce. Que se te vea la cara.'
          : optional
            ? `Una foto de tu ${w.leader.one}, que se le vea la cara.`
            : `Para digitar sus ${w.affiliate.many}, sube una foto de tu ${w.leader.one}. Que se le vea la cara.`}
      </p>
      <div className="w-full max-w-sm">
        <PhotoSources who={own ? 'ti' : name} selfie={own} disabled={busy} onPick={setFile} />
      </div>
      {!own && !optional && <p className="text-[13px] text-ink-2">¿No la tienes ahora? Puedes digitar los de otro {w.leader.one}.</p>}
      {optional && (
        <button type="button" onClick={onCancel} className="text-[14px] font-medium text-accent">
          Ahora no
        </button>
      )}
      {error && !file && <p className="text-[13px] text-bad">{error}</p>}
      {file && (
        <PhotoConfirm
          file={file}
          title={own ? '¿Guardar esta foto tuya?' : `¿Es la foto de ${titleCaseName(name)}?`}
          note="Después de guardarla, solo el admin la puede cambiar."
          busy={busy}
          error={error}
          onSave={save}
          onOther={() => setFile(null)}
          onClose={() => setFile(null)}
        />
      )}
    </section>
  )
}

// La planilla de un líder: el formulario (con la foto) y lo suyo con ese líder
function LeaderDigit({ cedula, leaders, me, closed, queue, photos, version, focusCedula, team = false, onFix, onBack, onSaved, onPhotoSaved }) {
  const w = useWords()
  const leader = leaders?.find((l) => l.cedula === cedula)
  const [addingPhoto, setAddingPhoto] = useState(false)
  const pendingPhoto = photos.pending[cedula]
  const hasPhoto = Boolean(leader?.hasPhoto || pendingPhoto)
  const needsPhoto = Boolean(leader) && me.photoRequired && !closed && !hasPhoto
  const leaderName = leader ? titleCaseName(leader.name) : ''
  const [drafts, setDrafts] = useState(null)
  const [error, setError] = useState('')
  const [correcting, setCorrecting] = useState(null)
  const [photoFor, setPhotoFor] = useState(null)
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(() => {
    api
      .get(`/coordinator-digit/leaders/${encodeURIComponent(cedula)}/drafts`)
      .then((res) => {
        setDrafts(res.data)
        setError('')
      })
      .catch((err) =>
        setError(
          isUnreachable(err)
            ? 'Sin señal: lo que ya enviaste se ve cuando vuelva. Puedes seguir digitando.'
            : err.response?.data?.message || 'No se pudo cargar',
        ),
      )
  }, [cedula])
  const offline = queue.offline
  useEffect(() => {
    if (!offline) load()
  }, [load, offline, queue.uploadedAt, version])

  function saved() {
    load()
    onSaved()
  }

  async function remove(d) {
    // Lo de un ayudante (o del líder mismo): quién lo digitó y que sale de su lista también
    const whose = d.typedBy?.kind === 'leader' ? '' : ', tu ayudante'
    const message = d.typedBy
      ? `${typedByText(d.typedBy)}${d.typedBy.gone ? '' : whose} (${whenText(d.registeredAt)}). Todavía no lo han verificado: sale de la lista de ${titleCaseName(leaderName)}${
          d.typedBy.gone ? '' : ` y de lo que envió ${typistFirst(d.typedBy)}`
        }. Si fue un error, se puede digitar otra vez.`
      : 'Todavía no se había verificado: se borra de tu planilla y ya.'
    const ok = await confirm({
      title: `¿Borrar a ${titleCaseName(`${d.firstName} ${d.lastName}`)}?`,
      message,
      confirmLabel: 'Borrar',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/coordinator-digit/drafts/${d.id}`)
      saved()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo borrar')
      load()
    }
  }

  if (leaders && !leader) {
    return (
      <div className="rounded-card bg-surface shadow-card-sm p-4">
        <p className="text-[14px] text-ink">Ese {w.leader.one} no está entre los tuyos.</p>
        <button type="button" onClick={onBack} className="mt-2 text-accent font-medium text-[14px]">
          ‹ Volver a tus {w.leader.many}
        </button>
      </div>
    )
  }
  const kept = pendingFor(queue.pending, KIND, cedula)
  // Lo que ya envió a este líder (también lo guardado sin señal): el aviso mientras digita compara con esto
  const others = [
    ...(drafts ?? []).filter((d) => d.state !== 'not-in'),
    ...kept.map((k) => ({ id: k.id, firstName: k.data?.firstName, phone: k.data?.phone, address: k.data?.address })),
  ]
  return (
    <div className="space-y-3">
      {onBack && (
        <div className="flex items-center gap-2">
          <button type="button" onClick={onBack} className="h-10 px-3 -ml-2 rounded-full text-accent text-[14px] font-medium hover:bg-field">
            ‹ Tus {w.leader.many}
          </button>
        </div>
      )}
      <div className="flex items-center gap-3">
        {leader && <PersonAvatar src={pendingPhoto ?? leader.photo} name={leader.name} size="w-16 h-16 text-[20px]" />}
        <div className="min-w-0">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">{me.leaderSelf ? 'Tu gente' : `${w.affiliate.Many} de`}</p>
          <p className="text-[19px] font-semibold text-ink">{leader ? leaderName : 'Cargando…'}</p>
          {leader && hasPhoto && !pendingPhoto && <p className="text-[12px] text-ink-2">🔒 Para cambiar la foto, comunícate con el admin.</p>}
          {leader && !hasPhoto && !needsPhoto && !closed && !addingPhoto && !me.helperOf && (
            <button type="button" onClick={() => setAddingPhoto(true)} className="mt-1 text-[14px] font-medium text-accent">
              {me.leaderSelf ? '📷 Poner mi foto' : '📷 Ponerle foto'}
            </button>
          )}
        </div>
      </div>
      {leader && <LeaderTotals leader={leader} me={me} team={team} />}
      {pendingPhoto && (
        <p role="status" className="rounded-card-sm bg-amber-50 border border-amber-300 text-amber-900 px-3.5 py-2.5 text-[13px]">
          📶 Sin señal: la foto quedó guardada en este celular y se sube sola cuando vuelva la señal.
        </p>
      )}
      {needsPhoto && me.helperOf && (
        <LeaderPhotoMissing name={leaderName} first={coordinatorFirstName(me.helperOf.name)} onBack={onBack} onRecheck={onSaved} />
      )}
      {!me.helperOf && (needsPhoto || (addingPhoto && !hasPhoto)) && (
        <PersonPhotoStep
          cedula={cedula}
          name={leaderName}
          optional={!needsPhoto}
          photos={photos}
          onCancel={() => setAddingPhoto(false)}
          onSaved={() => {
            setAddingPhoto(false)
            onPhotoSaved()
          }}
        />
      )}
      {leader?.returned > 0 && (
        <ReturnedBanner
          count={leader.returned}
          split={team ? returnedSplitText(leader.typists) : ''}
          inLeader
          closed={closed}
          onFix={onFix}
        />
      )}
      <div className={`grid gap-3 ${closed || needsPhoto ? '' : 'lg:grid-cols-[minmax(0,1fr)_380px]'} lg:items-start`}>
        {!closed && !needsPhoto && (
          <EntryForm leaderCedula={cedula} leaderName={leader?.name ?? ''} queue={queue} onSaved={saved} others={others} leader={leader} me={me} />
        )}
        <Drafts
          drafts={drafts}
          error={error}
          kept={kept}
          focusCedula={focusCedula}
          showRejected={me.showRejected}
          team={team}
          helper={Boolean(me.helperOf || me.leaderSelf)}
          onCorrect={setCorrecting}
          onRemove={remove}
          onPhoto={setPhotoFor}
        />
      </div>
      {confirmDialog}
      {correcting && (
        <CorrectSheet
          draft={correcting}
          others={others}
          leader={leader}
          me={me}
          onClose={() => setCorrecting(null)}
          onSaved={() => {
            setCorrecting(null)
            load()
          }}
        />
      )}
      {photoFor && (
        <PhotoSheet
          draft={photoFor}
          onClose={() => setPhotoFor(null)}
          onDone={() => {
            setPhotoFor(null)
            load()
          }}
        />
      )}
    </div>
  )
}

function EntryForm({ leaderCedula, leaderName, queue, onSaved, others, leader, me }) {
  const draftKey = `coordinador:${leaderCedula}`
  const [data, setData] = useState(() => ({ ...EMPTY, ...readDraft(draftKey) }))
  useEffect(() => {
    writeDraft(draftKey, data)
  }, [draftKey, data])
  const [check, setCheck] = useState(null)
  const [photo, setPhoto] = useState(null) // { file }
  const [saving, setSaving] = useState(false)
  // Cédula lista para el siguiente cuando termina de guardar (mientras guarda, los campos no se pueden tocar)
  const focusNext = useRef(false)
  useEffect(() => {
    if (saving || !focusNext.current) return
    focusNext.current = false
    cedulaRef.current?.focus()
  }, [saving])
  const [done, setDone] = useState(null)
  const [error, setError] = useState('')
  const cedulaRef = useRef(null)
  const currentCedula = useRef('')
  // Los campos que el Admin volvió obligatorios (punto 86): después de tocar «Guardar» sin ellos,
  // salen en rojo hasta que se llenen (ver utils/requiredFields.js)
  const required = cleanRequired(me?.requiredFields)
  const [tried, setTried] = useState(false)
  const missing = tried ? missingFields(data, { required, hasPhoto: !!photo }) : []

  useEffect(() => {
    cedulaRef.current?.focus({ preventScroll: true })
  }, [leaderCedula])

  function update(key, value) {
    setData((prev) => ({ ...prev, [key]: value }))
    if (key === 'cedula') {
      currentCedula.current = value.trim()
      setCheck(null)
    }
    if (key !== 'addressProblem') setError('')
  }

  async function checkCedula() {
    const cedula = data.cedula.trim()
    if (!cedula || check?.cedula === cedula || queue.offline) return
    try {
      const res = await api.get('/coordinator-digit/check', { params: { cedula, leader: leaderCedula } })
      if (currentCedula.current === cedula) setCheck({ cedula, result: res.data })
    } catch {
      // sin aviso: al guardar, el servidor igual no deja repetir
    }
  }

  const notice = coordinatorNotice(check?.result)
  // Celular o dirección repetidos, del líder o inventados: solo avisa (ver utils/coordinatorAlerts.js)
  const warnings = typingWarnings(data, { others, leader, me, settings: me?.alerts ?? DEFAULT_ALERTS })
  const blocked = BLOCKING.includes(check?.result?.status)
  const canSubmit = data.cedula.trim() && data.firstName.trim() && data.lastName.trim() && !personProblem(data) && !blocked && !saving

  function ready() {
    setData((prev) => ({ ...EMPTY, municipality: prev.municipality }))
    setCheck(null)
    setPhoto(null)
    setTried(false)
    currentCedula.current = ''
    // Con «Guardando…» los campos siguen quietos: el cursor va a la cédula apenas se sueltan (ver focusNext)
    focusNext.current = true
    cedulaRef.current?.focus()
    if (document.activeElement === cedulaRef.current) focusNext.current = false
  }

  function keepHere(payload, name) {
    const kept = queue.save({
      kind: KIND,
      post: POST,
      parentKey: 'leaderCedula',
      parent: leaderCedula,
      parentName: leaderName,
      data: payload,
      name,
      cedula: data.cedula.trim(),
    })
    if (kept.duplicate) return setError(`Esa cédula ya está guardada en este equipo para este ${words().leader.one}: se sube cuando vuelva la señal.`)
    if (kept.full) return setError('Este equipo ya no tiene espacio para guardar más sin señal. Espera a que vuelva y se suba lo guardado.')
    setDone({ name, queued: true, photoLost: !!photo })
    ready()
    queue.sync()
  }

  async function submit(e) {
    e.preventDefault()
    if (!canSubmit) return
    // Lo que el Admin pidió y está vacío: no se guarda, se dice qué falta y el cursor va al primero (también sin señal)
    const lacking = missingFields(data, { required, hasPhoto: !!photo })
    if (lacking.length) {
      setTried(true)
      focusField(e.currentTarget, lacking[0])
      return
    }
    const payload = { ...cleanPayload(data), leaderCedula }
    const name = `${data.firstName} ${data.lastName}`.trim().toUpperCase()
    setError('')
    if (queue.offline || queue.pending.length > 0) return keepHere(payload, name)
    setSaving(true)
    const file = photo?.file
    try {
      const res = await api.post(POST, payload, { timeout: SAVE_TIMEOUT_MS })
      setDone({ name, message: res.data?.message ?? null, photo: file ? 'uploading' : null })
      ready()
      onSaved()
      if (file) {
        uploadCoordinatorDraftPhoto(res.data.id, file)
          .then(() => {
            setDone((d) => (d?.name === name ? { ...d, photo: 'ok' } : d))
            onSaved()
          })
          .catch(() => setDone((d) => (d?.name === name ? { ...d, photo: 'failed' } : d)))
      }
    } catch (err) {
      if (isUnreachable(err)) {
        queue.markOffline()
        keepHere(payload, name)
      } else setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setSaving(false)
    }
  }

  function onKeyDown(e) {
    if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA') return
    if (e.target === cedulaRef.current) {
      e.preventDefault()
      const fields = [...e.currentTarget.querySelectorAll('input:not([type=hidden]):not([type=file]), select')]
      fields[fields.indexOf(e.target) + 1]?.focus()
    }
  }

  const noticeBox = notice && (
    <div role="status" className={`-mt-1 mb-3 rounded-card-sm border px-3 py-2 text-[13px] ${TONES[notice.tone]}`}>
      <p className="font-semibold">{notice.title}</p>
      {notice.text && <p className="text-ink-2 mt-0.5">{notice.text}</p>}
    </div>
  )

  return (
    <form
      onSubmit={submit}
      onKeyDown={onKeyDown}
      className="rounded-card bg-surface shadow-card-sm p-4 [&_input]:scroll-mt-20 [&_select]:scroll-mt-20"
      noValidate
    >
      {done?.queued && (
        <div role="status" className="mb-3 rounded-card-sm bg-amber-50 border border-amber-300 px-3 py-2 text-[13px] text-ink">
          <p>
            ✓ Guardado en este equipo: <b>{titleCaseName(done.name)}</b>
          </p>
          <p className="text-ink-2 mt-0.5">
            {queue.offline ? 'Sin señal: se sube solo cuando vuelva.' : 'Se sube en un momento, en orden con lo demás.'}
          </p>
          {done.photoLost && (
            <p className="mt-0.5 font-medium">La foto no se guarda sin señal: agrégala desde la lista (📷) cuando se suba.</p>
          )}
        </div>
      )}
      {done && !done.queued && (
        <div role="status" className="mb-3 rounded-card-sm border px-3 py-2 text-[13px] text-ink bg-ok/10 border-ok/40">
          <p>
            ✓ Enviado a verificar: <b>{titleCaseName(done.name)}</b>
          </p>
          {done.message && <p className="text-ink-2 mt-0.5">{done.message}</p>}
          {done.photo === 'uploading' && <p className="text-ink-2 mt-0.5">📷 Subiendo la foto…</p>}
          {done.photo === 'ok' && <p className="text-ink-2 mt-0.5">📷 Con foto.</p>}
          {done.photo === 'failed' && <p className="mt-0.5 font-medium text-bad">La foto no subió: agrégala desde la lista (📷).</p>}
        </div>
      )}
      {/* Mientras dice «Guardando…» no se escribe: al terminar, el formulario se limpia para el siguiente y borraría lo escrito */}
      <fieldset disabled={saving} aria-busy={saving} className="min-w-0 m-0 p-0 border-0">
      <PersonFields
        data={data}
        onChange={update}
        omit={OMIT}
        cedula={{ inputRef: cedulaRef, onBlur: checkCedula, notice: noticeBox }}
        required={required}
        missing={missing}
      />
      <PersonProblem data={data} />
      <TypingWarnings warnings={warnings} />

      {/* En el celular, «Cámara» y «Galería»: con un solo botón, Android abre solo la galería */}
      <OptionalPhotoField
        file={photo?.file ?? null}
        onChange={(file) => setPhoto(file ? { file } : null)}
        required={required.includes('photo')}
        missing={missing.includes('photo')}
      />
      </fieldset>

      {missing.length > 0 && (
        <div className="mb-2">
          <NoticeBox tone="bad" role="alert">
            {missingSummary(missing)}
          </NoticeBox>
        </div>
      )}
      {error && <p className="text-[13px] text-bad mb-2">{error}</p>}
      <button
        type="submit"
        disabled={!canSubmit}
        className="w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-40 transition"
      >
        {saving ? 'Guardando…' : 'Guardar y seguir'}
      </button>
    </form>
  )
}

// El total del líder en la base, sin importar quién lo metió («30 en la base
// · 20 los digitaste tú · 10 los agregó el admin»), y aparte lo suyo que
// falta. Los nombres de los que agregó el admin, en «Mis Líderes» (si se la prendieron).
function LeaderTotals({ leader, me, team = false }) {
  const w = useWords()
  const pending = leaderPendingText(leader, { showNotIn: me.showRejected })
  return (
    <div className="rounded-card-sm bg-surface shadow-card-sm px-3.5 py-3 text-[14px] text-ink">
      <p className="font-semibold">{leaderTotalsText(leader, { self: Boolean(me.leaderSelf) })}</p>
      {pending && (
        <p className="text-[13px] text-ink-2 mt-0.5">
          {team ? 'Todavía no están en la base' : 'Lo tuyo que falta'}: {pending}
        </p>
      )}
      {me.showLeaders && leaderTotals(leader).byAdmin > 0 && (
        <button
          type="button"
          onClick={() => navigate({ path: [slugs(w).leaders] }, { replace: true })}
          className="mt-1 min-h-9 text-[13px] font-medium text-accent"
        >
          Ver todos sus {w.affiliate.many} en Mis {w.leader.Many} ›
        </button>
      )}
    </div>
  )
}

// «Te devolvieron 20 para corregir» (ver ReturnedFlow): con el plazo cerrado
// no puede corregir; si se lo amplían, el admin le avisa.
// split: con ayudantes, de quién es cada uno («2 tuyos, 3 de María»): los corrige cualquiera
function ReturnedBanner({ count, split = '', inLeader = false, closed, onFix }) {
  const w = useWords()
  return (
    <div role="note" className="rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-3 text-amber-900 flex flex-wrap items-center gap-3">
      <span className="flex-1 min-w-0 text-[14px]">
        <b>
          {split
            ? `↩ ${count.toLocaleString('es-CO')} para corregir${inLeader ? ` en este ${w.leader.one}` : ''}: ${split}`
            : `↩ Te devolvieron ${count.toLocaleString('es-CO')} para corregir`}
        </b>
        <span className="block text-[13px] mt-0.5">
          {closed
            ? 'Tu plazo para digitar terminó. Si te lo amplían, el admin te avisará.'
            : split
              ? 'Puedes corregirlos todos, también los de tus ayudantes. El verificador dice qué revisar en cada uno.'
              : 'El verificador te dice qué revisar en cada uno. No tienes que digitarlos otra vez.'}
        </span>
      </span>
      {!closed && (
        <button type="button" onClick={onFix} className="h-10 px-4 rounded-full bg-amber-600 hover:bg-amber-700 text-white text-[14px] font-semibold">
          Corregir ahora
        </button>
      )}
    </div>
  )
}

// «Este celular ya lo pusiste en 2 afiliados…»: avisa, no frena (se puede guardar igual)
function TypingWarnings({ warnings }) {
  if (warnings.length === 0) return null
  return (
    <div role="status" className="mb-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[13.5px] text-amber-900 space-y-1">
      {warnings.map((w) => (
        <p key={w.field}>⚠ {w.text}</p>
      ))}
    </div>
  )
}

function StateChip({ state }) {
  const s = DRAFT_STATES[state] ?? DRAFT_STATES.reviewed
  return <span className={`shrink-0 text-[12px] font-semibold rounded-full px-2.5 py-1 ${s.className}`}>{s.label}</span>
}

// Lo de este líder: lo por verificar se puede corregir, borrar o ponerle foto. team: el
// coordinador con ayudantes: también lo de ellos, cada uno con quién lo digitó y «Quién».
// helper: el que mira es el ayudante (ve si su coordinador le corrigió algo).
function Drafts({ drafts, error, kept, focusCedula = '', showRejected, team = false, helper = false, onCorrect, onRemove, onPhoto }) {
  const [query, setQuery] = useState(focusCedula)
  const [chip, setChip] = useState('all')
  const [who, setWho] = useState('all')
  const [shown, setShown] = useState(STEP)
  const list = useMemo(() => (drafts ?? []).map((d) => ({ ...d, name: `${d.firstName} ${d.lastName}` })), [drafts])
  const whoOptions = team ? whoChips(list) : []
  const activeWho = whoOptions.some((c) => c.id === who) ? who : 'all'
  const ofWho = list.filter((d) => matchesWho(d, activeWho))
  const chips = draftChipOptions(ofWho)
  const activeChip = chips.some((c) => c.id === chip) ? chip : 'all'
  const filtered = ofWho.filter((d) => matchesPerson(d, query) && draftMatchesChip(d, activeChip))
  const toVerify = list.filter((d) => d.state === 'to-verify').length
  const title = whoOptions.length > 0 ? 'Lo que enviaron tú y tus ayudantes' : 'Lo que enviaste'
  return (
    <section className="rounded-card bg-surface shadow-card-sm p-4 min-w-0" aria-label={title}>
      <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">
        {title} · {n(list.length)}
        {toVerify > 0 && <span className="normal-case font-normal"> ({n(toVerify)} por verificar)</span>}
        {kept.length > 0 && <span className="normal-case font-normal text-amber-800"> · {n(kept.length)} por subir</span>}
      </p>
      {error && <p className="text-[13px] mt-2 text-ink-2">{error}</p>}
      {!drafts && !error && <p className="text-[13px] mt-2 text-ink-2">Cargando…</p>}
      {kept.length > 0 && (
        <ul aria-label="Por subir" className="mt-1 divide-y divide-hairline">
          {kept.map((k) => (
            <li key={k.id} className="py-2.5 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-medium text-ink truncate">{titleCaseName(k.name)}</p>
                <p className="text-[12px] text-ink-2 truncate">CC {k.cedula}</p>
              </div>
              <span className="shrink-0 text-[12px] font-semibold rounded-full px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-300">
                por subir
              </span>
            </li>
          ))}
        </ul>
      )}
      {(list.length > 8 || focusCedula) && (
        <div className="mt-2">
          <SearchBox value={query} onChange={setQuery} placeholder={whoOptions.length > 0 ? 'Buscar en esta lista…' : 'Buscar en lo que enviaste…'} />
        </div>
      )}
      {list.length > 8 && <FilterChips options={chips.map((c) => ({ ...c, count: n(c.count) }))} active={activeChip} onSelect={setChip} className="mt-2" />}
      {whoOptions.length > 0 && (
        <div className="mt-2 flex items-center gap-2">
          <span className="shrink-0 text-[13px] font-semibold text-ink-2">Quién:</span>
          <FilterChips
            options={whoOptions.map((c) => ({ id: c.id, label: c.label, count: n(c.count) }))}
            active={activeWho}
            onSelect={setWho}
            className="min-w-0"
          />
        </div>
      )}
      {drafts && list.length === 0 && kept.length === 0 && (
        <p className="text-[13px] text-ink-2 mt-2">Todavía nada. El primero que guardes aparece aquí.</p>
      )}
      <ul className="mt-1 divide-y divide-hairline">
        {filtered.slice(0, shown).map((d) => (
          <li key={d.id} className={`py-2.5 ${focusCedula && d.cedula === focusCedula ? 'bg-amber-50 -mx-2 px-2 rounded-card-sm' : ''}`}>
            <div className="flex items-center gap-3">
              {d.photo ? (
                <img src={d.photo} alt="" className="w-10 h-10 rounded-card-sm object-cover border border-hairline shrink-0" />
              ) : null}
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-medium text-ink truncate">{titleCaseName(d.name)}</p>
                <p className="text-[12px] text-ink-2 truncate">
                  CC {d.cedula} · {whenText(d.registeredAt)}
                </p>
                {whoOptions.length > 0 && (
                  <p className={`text-[12px] truncate ${d.typedBy ? 'text-accent font-medium' : 'text-ink-2'}`}>{typedByText(d.typedBy)}</p>
                )}
              </div>
              <StateChip state={d.state} />
            </div>
            {d.state === 'returned' && d.reason && <p className="text-[12px] font-medium text-amber-800 mt-1">↩ {d.reason}</p>}
            {d.state === 'to-verify' && d.correctedBy && (helper || whoOptions.length > 0) && (
              <p className="text-[12px] font-medium text-blue-800 mt-1">↩ {correctedText(d.correctedBy, { helper })}</p>
            )}
            {showRejected && d.state === 'not-in' && d.reason && (
              <p className="text-[12px] text-bad mt-1">Motivo: {d.reason}. Para corregirlo, vuelve a digitarla completa.</p>
            )}
            {d.editable && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                <button
                  type="button"
                  onClick={() => onCorrect(d)}
                  className="h-9 px-3 rounded-full text-[13px] font-medium text-accent hover:bg-field"
                >
                  Corregir
                </button>
                <button
                  type="button"
                  onClick={() => onPhoto(d)}
                  className="h-9 px-3 rounded-full text-[13px] font-medium text-accent hover:bg-field"
                >
                  📷 {d.photo ? 'Cambiar foto' : 'Agregar foto'}
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(d)}
                  aria-label={`Borrar a ${d.name}`}
                  className="h-9 px-3 rounded-full text-[13px] font-medium text-bad hover:bg-field"
                >
                  Borrar
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {filtered.length > shown && (
        <button type="button" onClick={() => setShown((s) => s + STEP)} className="mt-1 w-full h-10 text-[13px] font-medium text-accent">
          Ver más ({n(filtered.length - shown)})
        </button>
      )}
    </section>
  )
}

function CorrectSheet({ draft, others, leader, me, onClose, onSaved }) {
  const [data, setData] = useState(() => Object.fromEntries(Object.keys(EMPTY).map((k) => [k, draft[k] ?? ''])))
  const warnings = typingWarnings(data, { others, leader, me, settings: me?.alerts ?? DEFAULT_ALERTS, skipId: draft.id })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const canSave = data.firstName.trim() && data.lastName.trim() && !personProblem(data) && !saving

  async function save(e) {
    e.preventDefault()
    if (!canSave) return
    setSaving(true)
    setError('')
    try {
      await api.patch(`/coordinator-digit/drafts/${draft.id}`, correctionPayload(data, OMIT))
      onSaved()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar la corrección')
      setSaving(false)
    }
  }

  return (
    <Sheet title="Corregir" subtitle={titleCaseName(`${draft.firstName} ${draft.lastName}`)} onClose={onClose}>
      <form onSubmit={save} noValidate>
        {draft.state === 'returned' && draft.reason && (
          <p role="note" className="mb-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[14px] font-medium text-amber-900">
            ↩ {draft.reason}
          </p>
        )}
        <PersonFields data={data} onChange={(k, v) => setData((p) => ({ ...p, [k]: v }))} omit={OMIT} cedula={{ readOnly: true }} />
        <PersonProblem data={data} />
        <TypingWarnings warnings={warnings} />
        {error && <p className="text-[13px] text-bad mb-2">{error}</p>}
        <button
          type="submit"
          disabled={!canSave}
          className="w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-40 transition"
        >
          {saving ? 'Guardando…' : 'Guardar corrección'}
        </button>
      </form>
    </Sheet>
  )
}

// Agregar, cambiar o quitar la foto de uno que todavía no se ha verificado
function PhotoSheet({ draft, onClose, onDone }) {
  const isPhone = useIsPhone()
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef(null)
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])

  async function upload() {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      await uploadCoordinatorDraftPhoto(draft.id, file)
      onDone()
    } catch (err) {
      setError(err.message || 'No se pudo subir la foto. Revisa la conexión e inténtalo otra vez.')
      setBusy(false)
    }
  }
  async function remove() {
    setBusy(true)
    try {
      await api.delete(`/coordinator-digit/drafts/${draft.id}/photo`)
      onDone()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo quitar la foto')
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={draft.photo ? 'Cambiar la foto' : 'Agregar una foto'}
      subtitle={titleCaseName(`${draft.firstName} ${draft.lastName}`)}
      onClose={onClose}
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Escoger la foto"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f && f.type.startsWith('image/')) setFile(f)
          else if (f) setError('Eso no es una foto. Escoge una imagen.')
        }}
      />
      {(preview || draft.photo) && (
        <img
          src={preview ?? draft.photo}
          alt="Foto del registro"
          className="w-full max-h-72 object-contain rounded-card-sm bg-field mb-3"
        />
      )}
      {/* En el celular, «Cámara» y «Galería»: con un solo botón, Android abre solo la galería */}
      {isPhone ? (
        <PhotoSources
          who={titleCaseName(`${draft.firstName} ${draft.lastName}`)}
          disabled={busy}
          onPick={(f) => {
            setError('')
            setFile(f)
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="w-full h-11 rounded-card-sm border border-dashed border-hairline text-[14px] font-medium text-ink hover:bg-field"
        >
          📷 {file ? 'Escoger otra' : 'Escoger una foto'}
        </button>
      )}
      {error && <p className="text-[13px] text-bad mt-2">{error}</p>}
      <div className="flex gap-2 mt-3">
        {draft.photo && !file && (
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="flex-1 h-11 rounded-full border border-red-200 text-bad text-[15px] font-medium disabled:opacity-50"
          >
            Quitar la foto
          </button>
        )}
        <button
          type="button"
          onClick={upload}
          disabled={!file || busy}
          className="flex-1 h-11 rounded-full bg-accent text-white text-[15px] font-semibold disabled:opacity-40"
        >
          {busy ? 'Subiendo…' : 'Guardar foto'}
        </button>
      </div>
    </Sheet>
  )
}

// «Lo que no entró»: cada registro con su motivo y su fecha. El coordinador con ayudantes:
// también lo de ellos, con quién lo digitó y «Quién».
function NotInList({ canDigit, onOpenLeader }) {
  const w = useWords()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(true)
  const [who, setWho] = useState('all')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(STEP)
  useEffect(() => {
    api
      .get('/coordinator-digit/not-in')
      .then((res) => setRows(res.data))
      .catch((err) =>
        setError(isUnreachable(err) ? 'Sin señal: esta lista se ve cuando vuelva.' : err.response?.data?.message || 'No se pudo cargar'),
      )
  }, [])
  if (error) return <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-ink-2">{error}</p>
  if (!rows) return <p className="text-[14px] text-ink-2">Cargando…</p>
  if (rows.length === 0)
    return (
      <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-ink-2">
        ✓ Todo lo que has enviado ha entrado o está por verificar.
      </p>
    )
  const whoOptions = whoChips(rows)
  const team = whoOptions.length > 0
  const activeWho = whoOptions.some((c) => c.id === who) ? who : 'all'
  const missing = rows.filter((r) => !r.reentered).length
  const list = rows.filter((r) => (!onlyMissing || !r.reentered) && matchesWho(r, activeWho) && matchesPerson(r, query))
  return (
    <section className="rounded-card bg-surface shadow-card-sm p-4" aria-label="Lo que no entró">
      <p className="text-[14px] text-ink">
        <b>{n(rows.length)}</b> {rows.length === 1 ? 'registro no entró' : 'registros no entraron'}
        {team && ' (lo tuyo y lo de tus ayudantes)'}
        {missing < rows.length && ` · ${n(rows.length - missing)} ya ${team ? 'se volvieron' : 'los volviste'} a digitar`}.
      </p>
      <p className="text-[13px] text-ink-2 mt-0.5">
        Para corregir uno, vuelve a digitarlo completo con su {w.leader.one}: pasa otra vez por el verificador.
      </p>
      <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label="Cuáles ver">
        {[
          [true, `Por volver a digitar · ${n(missing)}`],
          [false, `Todos · ${n(rows.length)}`],
        ].map(([value, label]) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={onlyMissing === value}
            onClick={() => setOnlyMissing(value)}
            className={`h-9 px-3 rounded-full text-[13px] font-medium border ${onlyMissing === value ? 'bg-accent text-white border-accent' : 'border-hairline text-ink hover:bg-field'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {team && (
        <div className="mt-2 flex items-center gap-2">
          <span className="shrink-0 text-[13px] font-semibold text-ink-2">Quién:</span>
          <FilterChips
            options={whoOptions.map((c) => ({ id: c.id, label: c.label, count: n(c.count) }))}
            active={activeWho}
            onSelect={setWho}
            className="min-w-0"
          />
        </div>
      )}
      {rows.length > 8 && (
        <div className="mt-2">
          <SearchBox value={query} onChange={setQuery} placeholder="Buscar por nombre o cédula…" />
        </div>
      )}
      <ul className="mt-1 divide-y divide-hairline">
        {list.slice(0, shown).map((r) => (
          <li key={r.id} className="py-3">
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-medium text-ink">{titleCaseName(r.name)}</p>
                <p className="text-[12px] text-ink-2">
                  CC {r.cedula} · {w.leader.one} {titleCaseName(r.leaderName)} · {longDay(r.decidedAt ?? r.registeredAt)}
                </p>
                <p className="text-[13px] text-bad mt-0.5">✗ {r.reason}</p>
                {team && <p className={`text-[12px] mt-0.5 ${r.typedBy ? 'text-accent font-medium' : 'text-ink-2'}`}>{typedByText(r.typedBy)}</p>}
              </div>
              {r.reentered ? (
                <span className="shrink-0 text-[12px] font-semibold rounded-full px-2.5 py-1 bg-green-50 text-green-800">
                  ✓ Ya la {team ? 'volvieron' : 'volviste'} a digitar
                </span>
              ) : (
                canDigit && (
                  <button
                    type="button"
                    onClick={() => onOpenLeader(r.leaderCedula)}
                    className="shrink-0 h-9 px-3 rounded-full text-[13px] font-medium text-accent border border-accent/30 hover:bg-field"
                  >
                    Digitar otra vez
                  </button>
                )
              )}
            </div>
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="text-[13px] text-ink-2 mt-2">Nada con ese filtro.</p>}
      {list.length > shown && (
        <button type="button" onClick={() => setShown((s) => s + STEP)} className="mt-1 w-full h-10 text-[13px] font-medium text-accent">
          Ver más ({n(list.length - shown)})
        </button>
      )}
    </section>
  )
}

export default CoordinatorHome
