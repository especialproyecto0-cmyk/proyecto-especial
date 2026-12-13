import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { control, SearchBox } from './assignmentsUi.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { PLAZO_OPTIONS, bogotaDateInput, deadlineFor, deadlineProblem, untilPhrase } from '../utils/accessDeadline.js'
import { ACCOUNTS_PART, partsOf, sendInParts } from '../utils/inParts.js'
import { cedulasFromText, dayAndTime, leaderDigitCell, leaderMessage, typedText, whatsappLink } from '../utils/leaderDigit.js'
import { campaignIsDiscreet, shareAddress } from '../utils/look.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { hasOwn, ownSavedNotice, ownShort, sharedOwn } from '../utils/requiredFields.js'
import PersonLink from './PersonLink.jsx'
import OwnFieldsSheet from './OwnFieldsSheet.jsx'

// Cargas › Digitadores › «Líderes que digitan» (punto 91 de docs/contexto.md): a qué líderes les
// deja el Admin digitar su propia gente desde su celular, con su plazo; y los coordinadores de
// confianza (todos sus líderes, también los que se le agreguen después). Lo que digitan lo revisa el
// verificador de su coordinador. Se marca en bloque (los que se ven, todos los del filtro, o pegando
// cédulas / un Excel) y se manda de a partes. Ver backend-eve/src/digitizers/leader-digit.service.ts.
// Punto 92: el nombre abre la ficha, los campos obligatorios a la medida de cada líder y el aviso de los
// que siguen digitando aunque su coordinador está suspendido (o se le venció la cuenta).

const card = 'bg-surface rounded-card shadow-card-sm p-4'
const small = 'h-9 px-3 rounded-full text-[13px] font-medium border border-hairline text-ink hover:bg-field disabled:opacity-50'
const primary = 'h-11 px-4 rounded-card-sm bg-accent text-white text-[15px] font-semibold disabled:opacity-50'
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const leadersText = (count) => (count === 1 ? '1 líder' : `${n(count)} líderes`)
const coordsText = (count) => (count === 1 ? '1 coordinador' : `${n(count)} coordinadores`)
// De a cuántos se manda un cambio (el servidor acepta hasta 5.000)
const PART = 1000
const FILTERS = [
  ['all', 'Todos'],
  ['open', 'Pueden digitar'],
  ['closed', 'Se cerró el plazo'],
  ['off', 'No pueden'],
  ['noAccount', 'Les falta la cuenta'],
  ['custom', 'Campos a su medida'],
]
const CELL_TONES = { ok: 'text-ok', warn: 'text-warn', muted: 'text-ink-2' }

const partsOfSize = (list, size = PART) => {
  const parts = []
  for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size))
  return parts
}

export default function LeaderDigitTab() {
  const [coordinators, setCoordinators] = useState([])
  const [trusted, setTrusted] = useState([])
  // Los campos obligatorios de la columna «Líderes que digitan» (para «Como todos» al ponerlos a su medida)
  const [required, setRequired] = useState(null)
  const [filters, setFilters] = useState({ coordinator: '', q: '', state: 'all' })
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(null)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [dialog, setDialog] = useState(null)
  const [progress, setProgress] = useState(null)
  const [notice, setNotice] = useState(null)
  const [confirm, confirmDialog] = useConfirm()

  // Lo que se escribe en el buscador se aplica al dejar de escribir
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === query ? f : { ...f, q: query })), 350)
    return () => clearTimeout(t)
  }, [query])

  // offset 0: la lista de nuevo (al cambiar un filtro o después de un cambio); si no, «Ver más»
  const load = useCallback(
    (offset = 0) =>
      api
        .get('/leader-digit', { params: { ...filters, offset } })
        .then((res) => {
          setPage(res.data)
          setRows((prev) => (offset === 0 ? res.data.rows : [...prev, ...res.data.rows]))
          setError('')
        })
        .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar la lista')),
    [filters],
  )
  useEffect(() => {
    load(0)
  }, [load])
  function loadMore() {
    setLoading(true)
    load(rows.length).finally(() => setLoading(false))
  }

  const loadSide = useCallback(() => {
    api
      .get('/leader-digit/trusted')
      .then((res) => setTrusted(res.data))
      .catch(() => {})
    api
      .get('/leader-digit/coordinators')
      .then((res) => setCoordinators(res.data))
      .catch(() => {})
    api
      .get('/digitizers/required-fields')
      .then((res) => setRequired(res.data))
      .catch(() => {})
  }, [])
  useEffect(() => loadSide(), [loadSide])

  const visibleIds = rows.map((r) => r.cedula)
  const allVisible = visibleIds.length > 0 && visibleIds.every((c) => selected.has(c))
  function toggle(cedula) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  }
  function toggleVisible() {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const c of visibleIds) {
        if (allVisible) next.delete(c)
        else next.add(c)
      }
      return next
    })
  }
  async function markFilter() {
    try {
      const res = await api.get('/leader-digit/cedulas', { params: filters })
      setSelected(new Set(res.data.cedulas))
      if (res.data.more)
        setNotice({ tone: 'warn', text: `Se marcaron los primeros ${n(res.data.cedulas.length)}. Usa los filtros para el resto.` })
    } catch (err) {
      setNotice({ tone: 'bad', text: err.response?.data?.message || 'No se pudieron marcar' })
    }
  }

  // Generar las cuentas que faltan (de a 100, como Credenciales) y juntar todo para los mensajes
  async function withAccounts(people) {
    const missing = people.filter((p) => !p.username)
    if (missing.length === 0) return people
    const parts = partsOf(
      missing.map((p) => ({ personCedula: p.cedula, role: 'leader' })),
      ACCOUNTS_PART,
    )
    let created
    try {
      created = await sendInParts(
        parts,
        (part, info) => api.post('/users/bulk-generate', { candidates: part, part: info }).then((r) => r.data),
        (done, total) => setProgress({ text: 'Generando las cuentas', done, total }),
      )
    } catch (err) {
      created = err?.done ?? []
      setNotice({
        tone: 'bad',
        text: 'No se pudieron generar todas las cuentas. Las que salieron están abajo; genera las demás en Credenciales.',
      })
    }
    const byCedula = new Map(created.filter((c) => c.success !== false && c.username).map((c) => [c.personCedula, c]))
    return people.map((p) => {
      const made = byCedula.get(p.cedula)
      return made ? { ...p, username: made.username, password: made.password, isNew: true } : p
    })
  }

  // Prender, cambiar el plazo o apagar a los marcados, de a partes
  async function runChange(action, { until, extendAccount = false, generate = false } = {}) {
    const cedulas = [...selected]
    const parts = partsOfSize(cedulas)
    const total = { updated: 0, skipped: 0, accounts: 0, closed: 0, people: [] }
    setDialog(null)
    try {
      for (let i = 0; i < parts.length; i++) {
        setProgress({ text: action === 'off' ? 'Apagando' : 'Guardando', done: i * PART, total: cedulas.length })
        const body = {
          cedulas: parts[i],
          action,
          extendAccount,
          ...(action === 'off' ? {} : { until }),
          ...(parts.length > 1 ? { part: { n: i + 1, of: parts.length } } : {}),
        }
        const { data } = await api.patch('/leader-digit', body)
        total.updated += data.updated
        total.skipped += data.skipped
        total.accounts += data.accounts
        total.closed += data.closed
        total.people.push(...(data.people ?? []))
      }
    } catch (err) {
      setProgress(null)
      setNotice({
        tone: 'bad',
        text: `${err.response?.data?.message || 'No se pudo guardar'}${total.updated ? `. Alcanzaron a quedar ${leadersText(total.updated)}.` : ''}`,
      })
      load(0)
      return
    }
    const notLeaders = action === 'on' ? cedulas.length - total.updated : 0
    const parts2 = []
    if (action === 'on')
      parts2.push(`${leadersText(total.updated)} ya ${total.updated === 1 ? 'puede' : 'pueden'} digitar su propia gente.`)
    if (action === 'until') parts2.push(`Se cambió el plazo a ${leadersText(total.updated)}.`)
    if (action === 'off') parts2.push(`${leadersText(total.updated)} ya no ${total.updated === 1 ? 'puede' : 'pueden'} digitar.`)
    if (total.skipped > 0 && action === 'until') parts2.push(`${leadersText(total.skipped)} no podían digitar: no se les cambió.`)
    if (notLeaders > 0) parts2.push(`${n(notLeaders)} de las cédulas no son líderes de esta campaña.`)
    if (total.closed > 0)
      parts2.push(`Ojo: ${leadersText(total.closed)} quedaron con el plazo de su coordinador, que ya se cerró. Cámbiales el plazo.`)
    if (total.accounts > 0) parts2.push(`Se alargó la cuenta de ${n(total.accounts)}.`)
    setNotice({ tone: total.closed > 0 ? 'warn' : 'ok', text: parts2.join(' ') })
    let people = total.people
    if (action === 'on' && people.length > 0) {
      if (generate) people = await withAccounts(people)
      setDialog({ kind: 'accounts', people })
    }
    setProgress(null)
    setSelected(new Set())
    load(0)
    loadSide()
  }

  async function runTrust(cedulas, { trusted: on, until, generate = false }) {
    setDialog(null)
    setProgress({ text: on ? 'Guardando' : 'Quitando la confianza', done: 0, total: cedulas.length })
    try {
      const { data } = await api.patch('/leader-digit/trusted', { cedulas, trusted: on, ...(on ? { until } : {}) })
      setNotice({
        tone: 'ok',
        text: on
          ? `${coordsText(data.updated)} de confianza: ${leadersText(data.leaders)} ya ${data.leaders === 1 ? 'puede' : 'pueden'} digitar su propia gente, y los que se les agreguen también.`
          : `Se le quitó la confianza a ${coordsText(data.updated)}. Sus líderes dejan de digitar, salvo los que se prendieron uno por uno.`,
      })
      let people = data.people ?? []
      if (on && people.length > 0) {
        if (generate) people = await withAccounts(people)
        setDialog({ kind: 'accounts', people })
      }
    } catch (err) {
      setNotice({ tone: 'bad', text: err.response?.data?.message || 'No se pudo guardar' })
    } finally {
      setProgress(null)
      load(0)
      loadSide()
    }
  }

  async function removeTrust(c) {
    const ok = await confirm({
      title: `¿Quitarle la confianza a ${titleCaseName(c.name)}?`,
      message: `Sus ${n(c.leaders)} líderes dejan de poder digitar por ser de confianza. Los que prendiste uno por uno siguen. Lo que ya digitaron se revisa igual.`,
      confirmLabel: 'Quitar la confianza',
      danger: true,
    })
    if (ok) runTrust([c.cedula], { trusted: false })
  }

  // Campos obligatorios a la medida: de un líder (su fila) o de los marcados
  function openFields(people) {
    setDialog({
      kind: 'fields',
      cedulas: people.map((p) => p.cedula),
      names: people.map((p) => p.name).filter(Boolean),
      // Si todos los que se ven tienen lo mismo, la ventana abre con eso
      current: people.every((p) => 'own' in p) ? sharedOwn(people.map((p) => p.own)) : null,
    })
  }
  function markedPeople() {
    const known = new Map(rows.map((r) => [r.cedula, r]))
    return [...selected].map((cedula) => known.get(cedula) ?? { cedula })
  }

  const counts = page?.counts
  const info = page?.coordinator
  const more = page ? rows.length < page.total : false
  const busy = Boolean(progress)

  return (
    <div className="space-y-4 pb-24">
      <p role="note" className="rounded-card-sm border border-hairline bg-field px-3.5 py-2.5 text-[14px] text-ink">
        Aquí decides a qué líderes les dejas <b>digitar su propia gente</b> desde su celular. Lo que digitan lo revisa el{' '}
        <b>verificador de su coordinador</b>, como lo del coordinador. Solo tú lo prendes y lo apagas.
      </p>

      <section className={card} aria-labelledby="confianza-titulo">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 id="confianza-titulo" className="text-[16px] font-semibold text-ink">
              Coordinadores de confianza{trusted.length ? ` · ${n(trusted.length)}` : ''}
            </h3>
            <p className="text-[13px] text-ink-2">Todos sus líderes pueden digitar, también los que les agregues después.</p>
          </div>
          <button type="button" className={small} disabled={busy} onClick={() => setDialog({ kind: 'trust' })}>
            Marcar coordinadores de confianza
          </button>
        </div>
        {trusted.length > 0 && (
          <TrustedList trusted={trusted} busy={busy} onChange={(coordinator) => setDialog({ kind: 'trustEdit', coordinator })} />
        )}
      </section>

      <div className="flex flex-wrap gap-2">
        <div className="flex-[3_1_280px] min-w-0">
          <SearchBox value={query} onChange={setQuery} placeholder="Buscar líder por nombre, cédula o usuario…" />
        </div>
        <label className="flex-[2_1_220px] min-w-0">
          <span className="sr-only">Coordinador</span>
          <select
            value={filters.coordinator}
            onChange={(e) => setFilters((f) => ({ ...f, coordinator: e.target.value }))}
            className={`${control} w-full`}
          >
            <option value="">Todos los coordinadores</option>
            {coordinators.map((c) => (
              <option key={c.cedula} value={c.cedula}>
                {titleCaseName(c.name)} · {leadersText(c.leaders)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={`${small} h-11`} disabled={busy} onClick={() => setDialog({ kind: 'paste' })}>
          Pegar cédulas o subir Excel
        </button>
      </div>
      {info && (
        <p className="text-[13px] text-ink-2 -mt-2">
          Lo de {titleCaseName(info.name)} lo verifica{' '}
          <b className="text-ink">{info.verifierName ? titleCaseName(info.verifierName) : 'el admin (no tiene verificador)'}</b> · Su plazo
          para digitar:{' '}
          <b className="text-ink">
            {info.digitEnabled ? (info.digitUntil ? dayAndTime(info.digitUntil) : 'sin fecha límite') : 'no digita'}
          </b>
          {info.trusted ? ' · Es de confianza' : ''}
        </p>
      )}

      <div role="group" aria-label="Mostrar" className="flex flex-wrap gap-2">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filters.state === id}
            onClick={() => setFilters((f) => ({ ...f, state: id }))}
            className={`h-10 px-3.5 rounded-full text-[14px] border ${
              filters.state === id ? 'bg-accent border-accent text-white font-semibold' : 'bg-surface border-hairline text-ink'
            }`}
          >
            {label} {counts ? <b>{n(counts[id])}</b> : null}
          </button>
        ))}
      </div>
      {filters.state === 'coordinatorBlocked' ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-card-sm border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-[14px] text-ink">
          <span className="flex-1 min-w-[200px]">
            Estos líderes siguen digitando aunque su coordinador está suspendido o se le venció la cuenta. Si no deben seguir, márcalos y
            toca «Apagar».
          </span>
          <button type="button" className="min-h-10 font-semibold text-accent" onClick={() => setFilters((f) => ({ ...f, state: 'all' }))}>
            Ver todos
          </button>
        </div>
      ) : (
        counts?.coordinatorBlocked > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-2 rounded-card-sm border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-[14px] text-ink">
            <span className="flex-1 min-w-[200px]">
              <b>{leadersText(counts.coordinatorBlocked)}</b> {counts.coordinatorBlocked === 1 ? 'sigue' : 'siguen'} digitando aunque su
              coordinador está suspendido o se le venció la cuenta.
            </span>
            <button
              type="button"
              className="min-h-10 font-semibold text-accent"
              onClick={() => setFilters((f) => ({ ...f, state: 'coordinatorBlocked' }))}
            >
              Ver
            </button>
          </div>
        )
      )}

      {notice && (
        <div
          role="status"
          className={`flex gap-2 rounded-card-sm border px-3.5 py-2.5 text-[14px] text-ink ${
            notice.tone === 'bad'
              ? 'bg-bad/10 border-bad/40'
              : notice.tone === 'warn'
                ? 'bg-warn/10 border-warn/40'
                : 'bg-ok/10 border-ok/40'
          }`}
        >
          <span className="flex-1">{notice.text}</span>
          <button type="button" aria-label="Cerrar aviso" onClick={() => setNotice(null)} className="text-lg leading-none text-ink-2">
            ×
          </button>
        </div>
      )}
      {progress && (
        <p role="status" className="rounded-card-sm bg-field px-3.5 py-2.5 text-[14px] text-ink">
          {progress.text}… {progress.total > 1 ? `${n(Math.min(progress.done, progress.total))} de ${n(progress.total)}` : ''} No cierres
          esta pantalla.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-card-sm bg-bad/10 border border-bad/40 px-3.5 py-2.5 text-[14px] text-ink">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 text-[14px]">
        <label className="flex items-center gap-2 min-h-10">
          <input type="checkbox" checked={allVisible} onChange={toggleVisible} className="w-5 h-5 accent-[var(--color-accent)]" />
          Marcar los {n(rows.length)} que se ven
        </label>
        {page && page.total > rows.length && (
          <button type="button" className="min-h-10 text-accent font-semibold underline" disabled={busy} onClick={markFilter}>
            Marcar los {n(page.total)} de este filtro
          </button>
        )}
      </div>

      <div className={`${card} p-0 overflow-x-auto`}>
        <table className="w-full min-w-[960px] text-[14px]">
          <thead>
            <tr className="text-left text-ink-2 border-b border-hairline">
              <th scope="col" className="px-3 py-2.5 w-10">
                <span className="sr-only">Marcar</span>
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Líder
              </th>
              {!filters.coordinator && (
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Coordinador
                </th>
              )}
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Cuenta
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Digitar
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Lo que digitó él
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Campos obligatorios
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const cell = leaderDigitCell(r)
              const on = selected.has(r.cedula)
              return (
                <tr key={r.cedula} className={`border-b border-hairline last:border-0 ${on ? 'bg-accent/5' : ''}`}>
                  <td className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(r.cedula)}
                      aria-label={`Marcar a ${titleCaseName(r.name)}`}
                      className="w-5 h-5 accent-[var(--color-accent)]"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <PersonLink cedula={r.cedula} className="font-semibold">
                      {titleCaseName(r.name)}
                    </PersonLink>
                  </td>
                  {!filters.coordinator && (
                    <td className="px-3 py-2.5 text-ink">
                      <PersonLink cedula={r.coordinator.cedula}>{titleCaseName(r.coordinator.name)}</PersonLink>
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    {r.username ? (
                      <span className="font-mono text-[13px] text-ink">{r.username}</span>
                    ) : (
                      <span className="inline-block rounded-full bg-warn/10 text-warn px-2.5 py-0.5 text-[12px] font-medium">
                        Le falta la cuenta
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`font-semibold ${CELL_TONES[cell.tone]}`}>{cell.title}</span>
                    {cell.sub && <span className="block text-[12px] text-ink-2">{cell.sub}</span>}
                    {r.state !== 'off' && !r.username && (
                      <span className="block text-[12px] text-warn">pero no puede entrar sin cuenta</span>
                    )}
                    {r.state === 'open' && r.coordinator.blocked && (
                      <span className="mt-1 inline-block rounded-full bg-warn/10 text-warn px-2.5 py-0.5 text-[12px] font-medium">
                        {r.coordinator.blocked === 'expired' ? 'A su coordinador se le venció la cuenta' : 'Su coordinador está suspendido'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-ink-2">{typedText(r.typed)}</td>
                  <td className="px-3 py-2.5">
                    {hasOwn(r.own) ? (
                      <>
                        <span className="inline-block rounded-full bg-accent/10 text-accent px-2.5 py-0.5 text-[12px] font-semibold">
                          A su medida
                        </span>
                        <span className="block text-[12px] text-ink-2">{ownShort(r.own)}</span>
                      </>
                    ) : (
                      <span className="text-ink-2">Como todos</span>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openFields([r])}
                      aria-label={`Cambiar los campos obligatorios de ${titleCaseName(r.name)}`}
                      className="block min-h-8 text-[13px] font-semibold text-accent"
                    >
                      Cambiar
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {page && rows.length === 0 && !loading && (
          <p className="px-4 py-6 text-center text-[14px] text-ink-2">Ningún líder con ese filtro.</p>
        )}
      </div>
      <p className="text-[13px] text-ink-2">
        {page ? `Mostrando ${n(rows.length)} de ${n(page.total)}` : 'Cargando…'}{' '}
        {more && (
          <button type="button" className="ml-1 text-accent font-semibold" disabled={loading} onClick={loadMore}>
            {loading ? 'Cargando…' : 'Ver más'}
          </button>
        )}
      </p>

      {selected.size > 0 && (
        <div
          role="region"
          aria-label="Con los marcados"
          className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-card bg-ink text-white px-4 py-3 shadow-card-sm"
        >
          <b className="mr-auto text-[15px]">{n(selected.size)} marcados</b>
          <button
            type="button"
            disabled={busy}
            onClick={() => setDialog({ kind: 'on' })}
            className="h-11 px-4 rounded-card-sm bg-accent text-white text-[14px] font-semibold"
          >
            Prender digitar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setDialog({ kind: 'until' })}
            className="h-11 px-3.5 rounded-card-sm border border-white/40 text-[14px]"
          >
            Cambiar plazo
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => openFields(markedPeople())}
            className="h-11 px-3.5 rounded-card-sm border border-white/40 text-[14px]"
          >
            Campos obligatorios…
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setDialog({ kind: 'off' })}
            className="h-11 px-3.5 rounded-card-sm border border-red-300 text-red-100 text-[14px]"
          >
            Apagar
          </button>
          <button type="button" onClick={() => setSelected(new Set())} className="h-11 px-2 text-[14px] text-white/80 underline">
            Quitar las marcas
          </button>
        </div>
      )}

      {(dialog?.kind === 'on' || dialog?.kind === 'until') && (
        <ChangeSheet
          mode={dialog.kind}
          count={selected.size}
          info={info}
          onClose={() => setDialog(null)}
          onSave={(opts) => runChange(dialog.kind, opts)}
        />
      )}
      {dialog?.kind === 'off' && <OffSheet count={selected.size} onClose={() => setDialog(null)} onSave={() => runChange('off')} />}
      {dialog?.kind === 'paste' && (
        <PasteSheet
          onClose={() => setDialog(null)}
          onPick={(cedulas) => {
            setSelected(new Set(cedulas))
            setDialog(null)
            setNotice({ tone: 'ok', text: `Se marcaron ${n(cedulas.length)} cédulas. Escoge abajo qué hacer con ellas.` })
          }}
        />
      )}
      {dialog?.kind === 'trust' && (
        <TrustSheet
          coordinators={coordinators.filter((c) => !c.trusted)}
          onClose={() => setDialog(null)}
          onSave={(cedulas, opts) => runTrust(cedulas, { trusted: true, ...opts })}
        />
      )}
      {dialog?.kind === 'trustEdit' && (
        <TrustEditSheet
          coordinator={dialog.coordinator}
          onClose={() => setDialog(null)}
          onSave={(until) => runTrust([dialog.coordinator.cedula], { trusted: true, until })}
          onRemove={() => {
            const c = dialog.coordinator
            setDialog(null)
            removeTrust(c)
          }}
        />
      )}
      {dialog?.kind === 'accounts' && <AccountsSheet people={dialog.people} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'fields' && (
        <OwnFieldsSheet
          group="leader"
          cedulas={dialog.cedulas}
          names={dialog.names}
          groupList={required?.leader ?? []}
          current={dialog.current}
          onClose={() => setDialog(null)}
          onSaved={(res) => {
            setDialog(null)
            setNotice({ tone: 'ok', text: ownSavedNotice('leader', res) })
            if (dialog.cedulas.length > 1) setSelected(new Set())
            load(0)
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}

const TRUSTED_SHOWN = 6
const plain = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

// Los coordinadores de confianza: los primeros 6 y «Ver los N» (pueden ser cientos); con muchos, un buscador
function TrustedList({ trusted, busy, onChange }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const words = plain(q).trim()
  const found = words ? trusted.filter((c) => plain(c.name).includes(words)) : trusted
  const shown = open || words ? found : found.slice(0, TRUSTED_SHOWN)
  return (
    <>
      {trusted.length > 12 && (
        <div className="mt-3 max-w-md">
          <SearchBox value={q} onChange={setQ} placeholder="Buscar entre los de confianza…" />
        </div>
      )}
      <ul className="mt-3 flex flex-wrap gap-2">
        {shown.map((c) => (
          <li
            key={c.cedula}
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-card-sm bg-field px-3 py-2 text-[14px] text-ink"
          >
            <PersonLink cedula={c.cedula} className="font-semibold">
              {titleCaseName(c.name)}
            </PersonLink>
            <span className="text-ink-2">
              · {leadersText(c.leaders)}
              {c.manualOff ? ` (${n(c.manualOff)} apagado${c.manualOff === 1 ? '' : 's'} a mano)` : ''} ·{' '}
              {c.until ? `hasta el ${dayAndTime(c.until)}` : 'sin fecha límite'}
            </span>
            <button type="button" className="text-accent font-medium" disabled={busy} onClick={() => onChange(c)}>
              Cambiar
            </button>
          </li>
        ))}
      </ul>
      {words && found.length === 0 && <p className="mt-2 text-[14px] text-ink-2">Ningún coordinador de confianza con ese nombre.</p>}
      {!words && trusted.length > TRUSTED_SHOWN && (
        <button type="button" className="mt-2 min-h-10 text-accent font-semibold text-[14px]" onClick={() => setOpen((v) => !v)}>
          {open ? 'Ver menos' : `Ver los ${n(trusted.length)}`}
        </button>
      )}
    </>
  )
}

// El plazo: el de su coordinador, uno de los atajos de Credenciales, una fecha o sin fecha límite
function PlazoPicker({ value, onChange, coordinatorLabel = 'El de su coordinador' }) {
  const options = [['coordinator', coordinatorLabel], ...PLAZO_OPTIONS, ['none', 'Sin fecha límite']]
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Hasta cuándo">
        {options.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value.option === id}
            onClick={() => onChange({ ...value, option: id })}
            className={`h-11 rounded-card-sm text-[14px] ${id === 'coordinator' || id === 'none' ? 'col-span-2' : ''} ${
              value.option === id
                ? 'border-2 border-accent bg-accent/10 text-accent font-semibold'
                : 'border border-hairline text-ink bg-surface'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {value.option === 'custom' && (
        <div className="flex gap-2">
          <input
            type="date"
            value={value.date}
            min={bogotaDateInput()}
            onChange={(e) => onChange({ ...value, date: e.target.value })}
            aria-label="Fecha"
            className={`${control} flex-1 min-w-0`}
          />
          <input
            type="time"
            value={value.time}
            onChange={(e) => onChange({ ...value, time: e.target.value })}
            aria-label="Hora"
            className={`${control} flex-1 min-w-0`}
          />
        </div>
      )}
    </div>
  )
}

// Lo que se manda al servidor: 'coordinator', null (sin fecha) o la fecha; problem: por qué no sirve
function plazoValue(value, now = new Date()) {
  if (value.option === 'coordinator') return { until: 'coordinator', text: 'con el plazo de su coordinador', problem: '' }
  if (value.option === 'none') return { until: null, text: 'sin fecha límite', problem: '' }
  const date = deadlineFor(value.option, now, { date: value.date, time: value.time })
  const problem = deadlineProblem(date, now)
  return { until: date ? date.toISOString() : null, text: date ? untilPhrase(date, now) : '', problem }
}

const startPlazo = () => ({ option: 'coordinator', date: bogotaDateInput(), time: '18:00' })

function ChangeSheet({ mode, count, info, onClose, onSave }) {
  const [plazo, setPlazo] = useState(startPlazo)
  const [extend, setExtend] = useState(true)
  const [generate, setGenerate] = useState(true)
  const value = plazoValue(plazo)
  const who = leadersText(count)
  const verifier = info
    ? `Lo que digiten lo revisa ${info.verifierName ? titleCaseName(info.verifierName) : 'el admin (su coordinador no tiene verificador)'}, como lo de ${titleCaseName(info.name)}.`
    : 'Lo que digiten lo revisa el verificador de su coordinador. Si su coordinador no tiene, lo verificas tú.'
  function save(e) {
    e.preventDefault()
    if (value.problem) return
    onSave({ until: value.until, extendAccount: extend, generate: mode === 'on' && generate })
  }
  return (
    <Sheet
      title={mode === 'on' ? `Prender digitar a ${who}` : `Cambiar el plazo a ${who}`}
      subtitle={
        mode === 'on' ? 'Digitan su propia gente desde su celular. Pasado el plazo, se cierra solo.' : 'Solo a los que ya pueden digitar.'
      }
      onClose={onClose}
    >
      <form onSubmit={save} className="space-y-3">
        <p className="text-[14px] font-semibold text-ink">¿Hasta cuándo pueden digitar?</p>
        <PlazoPicker value={plazo} onChange={setPlazo} />
        {value.problem ? (
          <p className="text-[13px] text-bad bg-red-50 border border-red-200 rounded-card-sm px-3 py-2">{value.problem}</p>
        ) : (
          <p className="text-[14px] text-ink bg-field rounded-card-sm px-3 py-2.5">
            Pueden digitar <b>{value.text}</b>. Lo que ya enviaron sigue su camino.
          </p>
        )}
        <label className="flex items-start gap-2.5 text-[14px] text-ink">
          <input
            type="checkbox"
            checked={extend}
            onChange={(e) => setExtend(e.target.checked)}
            className="w-5 h-5 mt-px shrink-0 accent-[var(--color-accent)]"
          />
          <span>Si a alguno se le vence la cuenta antes, alargarla hasta esa fecha</span>
        </label>
        {mode === 'on' && (
          <label className="flex items-start gap-2.5 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[14px] text-amber-900">
            <input
              type="checkbox"
              checked={generate}
              onChange={(e) => setGenerate(e.target.checked)}
              className="w-5 h-5 mt-px shrink-0 accent-[var(--color-accent)]"
            />
            <span>Generar la cuenta a los que no tienen. Al final te salen su usuario, su contraseña y el mensaje para mandárselo.</span>
          </label>
        )}
        <p className="text-[13px] text-ink-2">{verifier}</p>
        <p className="text-[12px] text-ink-2">Si son muchos, se hace por partes y ves el avance. Queda en el Historial.</p>
        <button type="submit" disabled={Boolean(value.problem)} className={`${primary} w-full`}>
          {mode === 'on' ? `Prender a ${who}` : `Cambiar el plazo a ${who}`}
        </button>
      </form>
    </Sheet>
  )
}

function OffSheet({ count, onClose, onSave }) {
  const who = leadersText(count)
  return (
    <Sheet
      title={`Apagar digitar a ${who}`}
      subtitle="Desde ahora ya no pueden digitar. Sus cuentas siguen: entran a «Mis afiliados» como siempre."
      onClose={onClose}
    >
      <ul className="list-disc pl-5 space-y-2 text-[14px] text-ink">
        <li>Lo que ya digitaron y está por revisar lo revisa el verificador igual.</li>
        <li>Si alguno tenía algo guardado sin señal, ya no sube: le sale un aviso para que se lo pase a su coordinador.</li>
        <li>A los de un coordinador de confianza les queda «Apagado a mano»: no se les vuelve a prender solo.</li>
      </ul>
      <p className="text-[12px] text-ink-2 mt-3">
        Si son muchos, se hace por partes y ves el avance. Queda en el Historial. Lo puedes volver a prender cuando quieras.
      </p>
      <div className="flex justify-end gap-2 mt-4">
        <button type="button" onClick={onClose} className="h-11 px-4 rounded-card-sm border border-hairline text-[15px] text-ink">
          Cancelar
        </button>
        <button type="button" onClick={onSave} className="h-11 px-4 rounded-card-sm bg-bad text-white text-[15px] font-semibold">
          Apagar a {who}
        </button>
      </div>
    </Sheet>
  )
}

// Pegar cédulas (de una lista, de WhatsApp…) o subir un Excel: se marcan las que haya
function PasteSheet({ onClose, onPick }) {
  const [text, setText] = useState('')
  const [fileCedulas, setFileCedulas] = useState([])
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const cedulas = [...new Set([...cedulasFromText(text), ...fileCedulas])]
  async function readFile(file) {
    setError('')
    try {
      const XLSX = await import('xlsx')
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array' })
      const cells = book.SheetNames.flatMap((name) => XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: false }).flat())
      setFileCedulas(cedulasFromText(cells.join(' ')))
      setFileName(file.name)
    } catch {
      setError('No se pudo leer ese archivo. Sube un Excel (.xlsx) o un .csv.')
    }
  }
  return (
    <Sheet
      title="Pegar cédulas o subir Excel"
      subtitle="Se marcan los líderes de esas cédulas. Las que no sean líderes de esta campaña no se tocan."
      onClose={onClose}
    >
      <label className="block text-[13px] font-semibold text-ink-2">
        Cédulas (una por línea, o separadas por comas)
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          className={`${control} w-full h-auto py-2 mt-1 font-mono text-[14px]`}
        />
      </label>
      <label className="mt-3 flex flex-wrap items-center gap-2 text-[14px] text-ink">
        <span className={`${small} inline-flex items-center`}>Subir Excel</span>
        <input
          type="file"
          accept=".xlsx,.xls,.csv"
          className="sr-only"
          onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])}
        />
        {fileName && (
          <span className="text-ink-2">
            {fileName} · {n(fileCedulas.length)} cédulas
          </span>
        )}
      </label>
      {error && <p className="mt-2 text-[13px] text-bad">{error}</p>}
      <button type="button" disabled={cedulas.length === 0} onClick={() => onPick(cedulas)} className={`${primary} w-full mt-4`}>
        {cedulas.length ? `Marcar ${n(cedulas.length)} cédulas` : 'Marcar'}
      </button>
    </Sheet>
  )
}

function TrustSheet({ coordinators, onClose, onSave }) {
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(() => new Set())
  const [plazo, setPlazo] = useState(startPlazo)
  const [generate, setGenerate] = useState(true)
  const words = q.trim().toLowerCase()
  const shown = words ? coordinators.filter((c) => c.name.toLowerCase().includes(words)) : coordinators
  const value = plazoValue(plazo)
  const allShown = shown.length > 0 && shown.every((c) => picked.has(c.cedula))
  const leaders = coordinators.filter((c) => picked.has(c.cedula)).reduce((s, c) => s + c.leaders, 0)
  function flip(cedula) {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  }
  return (
    <Sheet
      title="Coordinadores de confianza"
      subtitle="Todos sus líderes pueden digitar, y los que les agregues después ya nacen con el permiso."
      onClose={onClose}
      wide
    >
      <SearchBox value={q} onChange={setQ} placeholder="Buscar coordinador…" />
      <div className="flex items-center justify-between text-[14px] mt-2">
        <label className="flex items-center gap-2 min-h-10">
          <input
            type="checkbox"
            checked={allShown}
            onChange={() =>
              setPicked((prev) => {
                const next = new Set(prev)
                for (const c of shown) {
                  if (allShown) next.delete(c.cedula)
                  else next.add(c.cedula)
                }
                return next
              })
            }
            className="w-5 h-5 accent-[var(--color-accent)]"
          />
          Marcar los {n(shown.length)}
        </label>
        <span className="text-ink-2">{n(picked.size)} marcados</span>
      </div>
      <ul className="max-h-64 overflow-y-auto rounded-card-sm border border-hairline divide-y divide-hairline">
        {shown.map((c) => (
          <li key={c.cedula}>
            <label className={`flex items-center gap-3 px-3 py-2.5 text-[14px] ${picked.has(c.cedula) ? 'bg-accent/5' : ''}`}>
              <input
                type="checkbox"
                checked={picked.has(c.cedula)}
                onChange={() => flip(c.cedula)}
                className="w-5 h-5 accent-[var(--color-accent)]"
              />
              <span className="flex-1 min-w-0">
                <b className="text-ink">{titleCaseName(c.name)}</b> <span className="text-ink-2">· {leadersText(c.leaders)}</span>
              </span>
              <span className="text-[12px] text-ink-2">
                {c.ownOn ? `${n(c.ownOn)} ya digitan` : c.digitUntil ? `plazo ${dayAndTime(c.digitUntil)}` : ''}
              </span>
            </label>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="px-3 py-4 text-[14px] text-ink-2">Ningún coordinador con ese nombre (o todos ya son de confianza).</li>
        )}
      </ul>
      <p className="text-[14px] font-semibold text-ink mt-3">Plazo de sus líderes</p>
      <PlazoPicker value={plazo} onChange={setPlazo} coordinatorLabel="El de cada coordinador" />
      {value.problem && (
        <p className="mt-2 text-[13px] text-bad bg-red-50 border border-red-200 rounded-card-sm px-3 py-2">{value.problem}</p>
      )}
      <label className="mt-3 flex items-start gap-2.5 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[14px] text-amber-900">
        <input
          type="checkbox"
          checked={generate}
          onChange={(e) => setGenerate(e.target.checked)}
          className="w-5 h-5 mt-px shrink-0 accent-[var(--color-accent)]"
        />
        <span>Generar la cuenta a sus líderes que no tienen, y darme sus mensajes</span>
      </label>
      <p className="mt-2 text-[12px] text-ink-2">
        Al quitarle a uno la confianza, sus líderes dejan de poder digitar (te lo pregunta antes). Puedes apagar a un líder solo: queda
        «Apagado a mano».
      </p>
      <button
        type="button"
        disabled={picked.size === 0 || Boolean(value.problem)}
        onClick={() => onSave([...picked], { until: value.until, generate })}
        className={`${primary} w-full mt-3`}
      >
        {picked.size ? `Hacer de confianza a ${coordsText(picked.size)} (${leadersText(leaders)})` : 'Hacer de confianza'}
      </button>
    </Sheet>
  )
}

function TrustEditSheet({ coordinator, onClose, onSave, onRemove }) {
  const [plazo, setPlazo] = useState(startPlazo)
  const value = plazoValue(plazo)
  return (
    <Sheet
      title={titleCaseName(coordinator.name)}
      subtitle={`De confianza: sus ${leadersText(coordinator.leaders)} pueden digitar su propia gente.`}
      onClose={onClose}
    >
      <p className="text-[14px] font-semibold text-ink">Cambiar el plazo de sus líderes</p>
      <PlazoPicker value={plazo} onChange={setPlazo} coordinatorLabel="El de este coordinador" />
      {value.problem && (
        <p className="mt-2 text-[13px] text-bad bg-red-50 border border-red-200 rounded-card-sm px-3 py-2">{value.problem}</p>
      )}
      <button type="button" disabled={Boolean(value.problem)} onClick={() => onSave(value.until)} className={`${primary} w-full mt-3`}>
        Guardar el plazo
      </button>
      <button
        type="button"
        onClick={onRemove}
        className="w-full mt-2 h-11 rounded-card-sm border border-red-200 text-bad text-[15px] font-semibold"
      >
        Quitarle la confianza
      </button>
    </Sheet>
  )
}

// Los mensajes para mandarles: los de cuenta nueva con su contraseña (se ve solo ahora)
function AccountsSheet({ people, onClose }) {
  const [shown, setShown] = useState(30)
  const [copied, setCopied] = useState('')
  const link = shareAddress()
  const discreet = campaignIsDiscreet()
  const message = (p) => leaderMessage({ name: p.name, username: p.username, password: p.password ?? null, until: p.until, link, discreet })
  const fresh = people.filter((p) => p.isNew).length
  const without = people.filter((p) => !p.username).length
  async function copy(p) {
    try {
      await navigator.clipboard.writeText(message(p))
      setCopied(p.cedula)
    } catch {
      setCopied('')
    }
  }
  async function download() {
    const XLSX = await import('xlsx')
    const rows = people
      .filter((p) => p.username)
      .map((p) => ({
        Nombre: titleCaseName(p.name),
        Usuario: p.username,
        Contraseña: p.password ?? '(la de siempre)',
        Celular: p.phone ?? '',
        Mensaje: message(p),
      }))
    const sheet = XLSX.utils.json_to_sheet(rows)
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Líderes')
    XLSX.writeFile(book, 'lideres-que-digitan.xlsx')
  }
  return (
    <Sheet
      title={`Listo: ${leadersText(people.length)} ya pueden digitar`}
      subtitle="Mándale a cada uno su mensaje. Al tocar «WhatsApp» se abre con su celular y el texto ya escrito."
      onClose={onClose}
      wide
    >
      {fresh > 0 && (
        <p className="rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          {fresh === 1 ? '1 cuenta nueva' : `${n(fresh)} cuentas nuevas`}: la contraseña se ve solo ahora. Si se pierde, se restablece en
          Credenciales.
        </p>
      )}
      {without > 0 && (
        <p className="mt-2 rounded-card-sm border border-hairline bg-field px-3 py-2 text-[13px] text-ink">
          {leadersText(without)} todavía sin cuenta: no pueden entrar hasta que se la generes (en Credenciales o volviendo a prenderles con
          la casilla marcada).
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {people.slice(0, shown).map((p) => (
          <li key={p.cedula} className={`rounded-card-sm border px-3 py-2.5 ${p.isNew ? 'border-accent' : 'border-hairline'}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <b className="text-[15px] text-ink">{titleCaseName(p.name)}</b>
              {p.isNew && <span className="rounded-full bg-accent/10 text-accent px-2 py-0.5 text-[12px] font-semibold">Cuenta nueva</span>}
            </div>
            {p.username ? (
              <>
                <p className="text-[13px] text-ink-2 mt-0.5">
                  Usuario <span className="font-mono text-ink">{p.username}</span>
                  {p.password && (
                    <>
                      {' '}
                      · Contraseña <span className="font-mono text-ink">{p.password}</span>
                    </>
                  )}
                </p>
                <div className="flex flex-wrap gap-2 mt-2">
                  <a
                    href={whatsappLink(p.phone, message(p))}
                    target="_blank"
                    rel="noreferrer"
                    className={`${small} inline-flex items-center`}
                  >
                    WhatsApp
                  </a>
                  <button type="button" onClick={() => copy(p)} className={small}>
                    {copied === p.cedula ? 'Copiado ✓' : 'Copiar mensaje'}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-[13px] text-warn mt-0.5">Le falta la cuenta</p>
            )}
          </li>
        ))}
      </ul>
      {people.length > shown && (
        <button type="button" onClick={() => setShown((k) => k + 30)} className="mt-2 text-accent font-semibold text-[14px]">
          Ver más ({n(people.length - shown)})
        </button>
      )}
      <div className="flex flex-wrap justify-end gap-2 mt-4">
        <button type="button" onClick={download} className="h-11 px-4 rounded-card-sm border border-hairline text-[15px] text-ink">
          Descargar en Excel
        </button>
        <button type="button" onClick={onClose} className={primary}>
          Listo
        </button>
      </div>
    </Sheet>
  )
}
