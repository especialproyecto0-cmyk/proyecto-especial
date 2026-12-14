import { useState, useEffect, useCallback } from 'react'
import api from '../api/axios.js'
import useCopyProtection from '../hooks/useCopyProtection.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import useShowMore from '../hooks/useShowMore.js'
import { chipOptions, applyChip } from '../utils/showMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { SearchBox, Stat } from './assignmentsUi.jsx'
import { Card, NoticeBox, PersonRow, ProgressBar, StatusTag } from './FieldUi.jsx'
import { leaderDigitTag, leadersDigitNotice } from '../utils/leaderDigit.js'
import { matchesWords } from '../utils/search.js'
import { percentOf, titleCaseName } from '../utils/homeSummary.js'
import { useWords, words } from '../utils/words.js'

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const fullName = (person) => titleCaseName(`${person?.firstName ?? ''} ${person?.lastName ?? ''}`)

// «Mis líderes» del coordinador. Va dentro de la página de campo (FieldPage, ver CoordinatorHome):
// el encabezado, las pestañas y «Ver como» los pone ella. Aquí: cuántos líderes y afiliados tiene,
// cómo van todos y la lista de sus líderes. La lista muestra el nombre y cómo va cada uno; la cédula,
// el celular (con «Llamar») y sus afiliados se ven al abrir al líder (punto 79).
function CoordinatorDashboard({ user }) {
  useCopyProtection()
  // Con las palabras neutras, «promotores» y «contactos» (punto 94, utils/words.js)
  const w = useWords()
  const [leaders, setLeaders] = useState([])
  // Avance de cada líder ({ total, uploaded }), contado en el servidor en una
  // sola petición. Antes se pedían los afiliados de CADA líder por separado
  // (100 líderes = 101 peticiones) y se repetía todo cada 15 s: ~400 peticiones
  // y 10 MB por minuto con la pantalla quieta.
  const [progressByLeader, setProgressByLeader] = useState({})
  const [loading, setLoading] = useState(true)
  // No se pudo traer (sin señal o el servidor no respondió): se vuelve a intentar con el refresco
  const [failed, setFailed] = useState(false)
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState('all')

  const loadLeadersAndProgress = useCallback(async () => {
    try {
      const [leadersResponse, progressResponse] = await Promise.all([
        api.get(`/leaders/by-coordinator/${user.personCedula}`),
        api.get(`/affiliates/progress/by-coordinator/${user.personCedula}`),
      ])
      setLeaders(leadersResponse.data)
      setProgressByLeader(Object.fromEntries(progressResponse.data.map((p) => [p.leaderCedula, p])))
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [user.personCedula])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    loadLeadersAndProgress()
  }, [loadLeadersAndProgress])

  // Refresco cada 15 s (pausado con la pantalla apagada): si algo cambia del
  // lado del Admin o de un Líder, el Coordinador se entera solo.
  const [refreshTick, setRefreshTick] = useState(0)
  useVisibleInterval(() => {
    loadLeadersAndProgress()
    setRefreshTick((t) => t + 1)
  }, 15_000)

  // Avance de todos: la suma de todos los afiliados de todos sus líderes
  const progressList = Object.values(progressByLeader)
  const globalUploaded = progressList.reduce((sum, p) => sum + p.uploaded, 0)
  const globalTotal = progressList.reduce((sum, p) => sum + p.total, 0)
  const globalPercentage = percentOf(globalUploaded, globalTotal)

  // El líder que va peor, para resaltarlo: solo entre los que sí tienen afiliados
  const leadersWithProgress = leaders
    .map((leader) => {
      const { total = 0, uploaded = 0 } = progressByLeader[leader.personCedula] || {}
      const pct = total > 0 ? (uploaded / total) * 100 : null
      return { cedula: leader.personCedula, pct }
    })
    .filter((l) => l.pct !== null)

  const lowestPct = leadersWithProgress.length > 0 ? Math.min(...leadersWithProgress.map((l) => l.pct)) : null
  const lowestCedula =
    lowestPct !== null && lowestPct < 100
      ? leadersWithProgress.find((l) => l.pct === lowestPct)?.cedula
      : null

  // Filtro por nombre o cédula: el resumen de arriba (líderes, afiliados y avance)
  // sigue siendo sobre TODOS, no solo los filtrados
  const searchedLeaders = leaders.filter((leader) => {
    return matchesWords(search, `${leader.person.firstName} ${leader.person.lastName}`, leader.personCedula)
  })
  // Filtros rápidos por avance (con 100 líderes, encontrar a los que van
  // atrasados sin bajar por toda la lista), y la lista de a 20 con "Ver más".
  const chipDefs = leaderProgressChips(progressByLeader)
  const chips = chipOptions(searchedLeaders, chipDefs, chip)
  const filteredLeaders = applyChip(searchedLeaders, chipDefs, chip)
  const { visible: visibleLeaders, remaining, showMore } = useShowMore(filteredLeaders, `${search}|${chip}`)

  if (loading) {
    return (
      <Card label={`Tus ${w.leader.many}`}>
        <p role="status" className="text-[14px] text-ink-2">
          Cargando tus {w.leader.many}…
        </p>
      </Card>
    )
  }

  const loaded = leaders.length > 0 || !failed
  return (
    <>
      {failed && (
        <NoticeBox tone={loaded ? 'warn' : 'bad'} icon="📶">
          {loaded
            ? 'No se pudo poner al día la lista: lo que ves es de hace un momento. Se vuelve a intentar sola.'
            : `No se pudieron traer tus ${w.leader.many}. Revisa la señal: se vuelve a intentar sola en unos segundos.`}
        </NoticeBox>
      )}

      {loaded && (
        <Card label="Tu equipo">
          <div className="grid grid-cols-2 gap-2">
            <Stat value={leaders.length} label={`${w.leader.Many} a tu cargo`} />
            <Stat value={globalTotal} label={`${w.affiliate.Many} en total`} />
          </div>
          {globalTotal > 0 && (
            <div className="mt-4">
              <div className="flex items-baseline justify-between gap-3 mb-1.5">
                <p className="text-[14px] text-ink-2">Avance de todos tus {w.leader.many}</p>
                <p className="font-display text-[22px] font-semibold tracking-title text-ink leading-none">{globalPercentage}%</p>
              </div>
              <ProgressBar percent={globalPercentage} label={`Avance de todos tus ${w.leader.many}`} />
              <p className="text-[13px] text-ink-2 mt-1.5">
                {n(globalUploaded)} de {n(globalTotal)} {w.affiliate.many} subidos
              </p>
            </div>
          )}
        </Card>
      )}

      {loaded && (
        <Card label={`Tus ${w.leader.many}`}>
          {leaders.length === 0 ? (
            <p className="text-[14px] text-ink-2">No tienes {w.leader.many} asignados todavía. Cuando el admin te asigne, te aparecen aquí.</p>
          ) : (
            <div className="space-y-3">
              {/* Los que digitan su propia gente (punto 91): lo prende el admin */}
              {leadersDigitNotice(leaders) && (
                <NoticeBox role="note" icon="📝">
                  {leadersDigitNotice(leaders)}
                </NoticeBox>
              )}
              <SearchBox value={search} onChange={setSearch} placeholder={`Buscar ${w.leader.one} por nombre o cédula`} />
              <FilterChips options={chips} active={chip} onSelect={setChip} />
              {filteredLeaders.length === 0 ? (
                <p className="text-[14px] text-ink-2 py-2">Nadie coincide con esa búsqueda o filtro.</p>
              ) : (
                <ul aria-label={`Tus ${w.leader.many}`} className="-mx-4 divide-y divide-hairline border-t border-hairline">
                  {visibleLeaders.map((leader) => (
                    <LeaderItem
                      key={leader.personCedula}
                      leader={leader}
                      progress={progressByLeader[leader.personCedula] || { total: 0, uploaded: 0 }}
                      refreshTick={refreshTick}
                      isLowest={leader.personCedula === lowestCedula}
                    />
                  ))}
                </ul>
              )}
              <ShowMoreButton remaining={remaining} onClick={showMore} />
            </div>
          )}
        </Card>
      )}
    </>
  )
}

function leaderProgressChips(progressByLeader) {
  const progressOf = (leader) => progressByLeader[leader.personCedula] || { total: 0, uploaded: 0 }
  return [
    { id: 'notStarted', label: 'Sin empezar', match: (l) => progressOf(l).total > 0 && progressOf(l).uploaded === 0 },
    { id: 'halfway', label: 'A medias', match: (l) => progressOf(l).uploaded > 0 && progressOf(l).uploaded < progressOf(l).total },
    { id: 'done', label: 'Completos', match: (l) => progressOf(l).total > 0 && progressOf(l).uploaded >= progressOf(l).total },
    { id: 'empty', label: `Sin ${words().affiliate.many}`, match: (l) => progressOf(l).total === 0 },
    // Los que digitan su propia gente (punto 91)
    { id: 'digit', label: 'Digitan ellos', match: (l) => l.leaderDigit?.state === 'open' },
  ]
}

// Un líder de la lista. Sus afiliados se piden al abrirlo (y se ponen al día con cada refresco
// mientras siga abierto), no los de todos al entrar; se muestran de a 20 con «Ver más».
function LeaderItem({ leader, progress, refreshTick, isLowest }) {
  const w = useWords()
  const [expanded, setExpanded] = useState(false)
  const [affiliates, setAffiliates] = useState(null)

  useEffect(() => {
    if (!expanded) return
    let cancelled = false
    api
      .get(`/affiliates/by-leader/${leader.personCedula}`)
      .then((res) => !cancelled && setAffiliates(res.data))
      .catch(() => !cancelled && setAffiliates((prev) => prev ?? []))
    return () => {
      cancelled = true
    }
  }, [expanded, refreshTick, leader.personCedula])

  const { uploaded, total } = progress
  const percentage = percentOf(uploaded, total)
  const name = fullName(leader.person)
  const detailId = `lider-${leader.personCedula}`

  return (
    <li className="px-4 py-3">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? detailId : undefined}
        onClick={() => setExpanded(!expanded)}
        className="w-full text-left rounded-card-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <PersonRow
          name={name}
          sub={total > 0 ? `${n(uploaded)} de ${n(total)} subidos` : `Sin ${w.affiliate.many} todavía`}
          right={<Chevron open={expanded} />}
        >
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {isLowest && <StatusTag tone="orange">Necesita atención</StatusTag>}
            <ReviewTag status={leader.reviewStatus} />
            {leaderDigitTag(leader.leaderDigit) && (
              <StatusTag tone={leaderDigitTag(leader.leaderDigit).tone}>{leaderDigitTag(leader.leaderDigit).text}</StatusTag>
            )}
          </div>
        </PersonRow>
      </button>
      {total > 0 && <ProgressBar percent={percentage} label={`Avance de ${name}`} className="mt-2.5" />}

      {expanded && <LeaderDetail id={detailId} leader={leader} affiliates={affiliates} />}
    </li>
  )
}

function LeaderDetail({ id, leader, affiliates }) {
  const w = useWords()
  const phone = leader.person.phone
  const { visible, remaining, showMore } = useShowMore(affiliates ?? [], leader.personCedula)
  return (
    <div id={id} className="mt-3 rounded-card-sm bg-field p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px]">
        <p className="text-ink-2">
          CC <span className="text-ink">{leader.personCedula}</span>
        </p>
        {phone && (
          <p className="text-ink-2">
            Cel. <span className="text-ink">{phone}</span>
          </p>
        )}
        {phone && (
          <a
            href={`tel:${phone}`}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-accent text-white text-[14px] font-medium hover:bg-accent-hover"
          >
            <span aria-hidden="true">📞</span> Llamar
          </a>
        )}
      </div>

      <div>
        <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2 mb-1.5">Sus {w.affiliate.many}</p>
        {affiliates === null && <p className="text-[14px] text-ink-2">Cargando sus {w.affiliate.many}…</p>}
        {affiliates?.length === 0 && <p className="text-[14px] text-ink-2">Este {w.leader.one} no tiene {w.affiliate.many} todavía.</p>}
        {affiliates?.length > 0 && (
          <ul aria-label={`${w.affiliate.Many} de ${fullName(leader.person)}`} className="divide-y divide-hairline">
            {visible.map((affiliate) => (
              <li key={affiliate.personCedula} className="flex items-center gap-3 py-2 text-[14px]">
                <div className="flex-1 min-w-0">
                  <p className="text-ink truncate">{fullName(affiliate.person)}</p>
                  {affiliate.person.phone && <p className="text-[13px] text-ink-2">{affiliate.person.phone}</p>}
                </div>
                <PhotoTag status={affiliate.photoStatus} />
              </li>
            ))}
          </ul>
        )}
        <ShowMoreButton remaining={remaining} onClick={showMore} />
      </div>
    </div>
  )
}

function Chevron({ open }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={`w-5 h-5 shrink-0 text-ink-2 transition-transform ${open ? 'rotate-90' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m8 5 5 5-5 5" />
    </svg>
  )
}

// La foto del volante de cada afiliado: sin foto (gris), por validar (naranja), validada (verde) o
// rechazada (rojo)
const PHOTO_TAGS = {
  pending: ['gray', 'Sin foto'],
  uploaded: ['orange', 'Por validar'],
  approved: ['green', 'Validado'],
  rejected: ['red', 'Rechazado'],
}
function PhotoTag({ status }) {
  const [tone, label] = PHOTO_TAGS[status] ?? PHOTO_TAGS.pending
  return <StatusTag tone={tone}>{label}</StatusTag>
}

// La revisión del líder (la hace el Admin)
const REVIEW_TAGS = {
  pending: ['orange', 'Por revisar'],
  approved: ['green', 'Aprobado'],
  rejected: ['red', 'Rechazado'],
}
function ReviewTag({ status }) {
  const [tone, label] = REVIEW_TAGS[status] ?? REVIEW_TAGS.pending
  return <StatusTag tone={tone}>{label}</StatusTag>
}

export default CoordinatorDashboard
