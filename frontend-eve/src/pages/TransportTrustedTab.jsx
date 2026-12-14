import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import {
  cedulaLabel,
  dateTimeLabel,
  fromLocalInput,
  isChosenNow,
  phoneLabel,
  plateTyping,
  shortDate,
  titleName,
  toLocalInput,
  toggleChosen,
} from '../utils/transport.js'
import { Badge, Card, Plate, inputClass, primaryButton, secondaryButton } from './transportUi.jsx'
import { useWords } from '../utils/words.js'

// Transporte › Carros recomendados (ver docs/adr/0017): gente que la campaña le
// recomienda a la empresa para que trabaje con ella. Los recomiendan los
// coordinadores que el admin habilite (todos o los que escoja) y el admin. No
// tienen punto ni se restan del número de nadie: la empresa los maneja como
// suyos. El admin pone hasta cuándo se puede recomendar y descarga la lista.
export default function TransportTrustedTab({ readOnly, settings, onSettings }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(null)
  const [editing, setEditing] = useState(null)
  const [closing, setClosing] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [chosen, setChosen] = useState(null)
  const [choosing, setChoosing] = useState(false)
  const [savingMode, setSavingMode] = useState(null)
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(
    (offset = 0) => {
      api
        .get('/transport/plan/trusted', {
          params: { q, duplicates: filter === 'duplicates' ? 'true' : undefined, missing: filter === 'missing' ? 'true' : undefined, offset },
        })
        .then((r) => setPage((prev) => (offset > 0 && prev ? { ...r.data, cars: [...prev.cars, ...r.data.cars] } : r.data)))
        .catch((err) => showError('No se pudo cargar la lista', err))
    },
    [q, filter],
  )
  useEffect(() => {
    const t = setTimeout(() => load(0), q ? 250 : 0)
    return () => clearTimeout(t)
  }, [load, q])

  const loadChosen = useCallback(() => {
    api
      .get('/transport/plan/recommenders', { params: { filter: 'chosen' } })
      .then((r) => setChosen(r.data.counts))
      .catch(() => undefined)
  }, [])
  useEffect(() => {
    loadChosen()
  }, [loadChosen])

  async function refreshSettings() {
    onSettings((await api.get('/transport/plan/settings')).data)
  }

  // Se marca enseguida (savingMode) y se confirma con lo que responde el servidor
  async function setMode(mode) {
    if (mode === settings?.recommendMode) return
    setSavingMode(mode)
    try {
      onSettings((await api.patch('/transport/plan/settings', { recommendMode: mode })).data)
      showSuccess(mode === 'all' ? 'Ahora todos los coordinadores pueden recomendar' : 'Ahora solo recomiendan los que escojas')
    } catch (err) {
      showError('No se pudo cambiar', err)
    } finally {
      setSavingMode(null)
    }
  }

  async function download() {
    setDownloading(true)
    try {
      const res = await api.get('/transport/plan/export.xlsx', { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'transporte-para-la-empresa.xlsx'
      link.click()
      URL.revokeObjectURL(url)
      await refreshSettings()
    } catch (err) {
      showError('No se pudo descargar la lista', err)
    } finally {
      setDownloading(false)
    }
  }

  async function saveClosing() {
    try {
      onSettings((await api.patch('/transport/plan/settings', { trustedClosesAt: fromLocalInput(closing) })).data)
      setClosing(null)
      showSuccess('Se guardó la fecha de cierre')
    } catch (err) {
      showError('No se pudo guardar la fecha', err)
    }
  }

  async function remove(car) {
    const ok = await confirm({
      title: `Quitar ${car.plateLabel}`,
      message: `${titleName(car.driverName)} sale de la lista de carros recomendados. Si ya le pasaste la lista a la empresa, mándasela otra vez.`,
      confirmLabel: 'Quitar',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/transport/plan/trusted/${car.id}`)
      load(0)
      await refreshSettings()
    } catch (err) {
      showError('No se pudo quitar', err)
    }
  }

  const mode = savingMode ?? settings?.recommendMode ?? 'some'
  const chosenText = chosen ? (chosen.chosen === 1 ? '1 escogido' : `${chosen.chosen.toLocaleString('es-CO')} escogidos`) : ''
  const showFilter = (id) => setFilter((f) => (f === id ? 'all' : id))

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="¿Quién puede recomendar carros?">
          {readOnly ? (
            <p className="text-[14px] text-ink">
              {mode === 'all' ? 'Todos los coordinadores' : `Solo los que escogió el admin${chosenText ? ` · ${chosenText}` : ''}`}
            </p>
          ) : (
            <div className="space-y-2" role="radiogroup" aria-label="Quién puede recomendar carros">
              <label className="flex min-h-[40px] items-center gap-2.5 text-[14px] text-ink">
                <input
                  type="radio"
                  name="recommend-mode"
                  checked={mode === 'all'}
                  disabled={!!savingMode}
                  onChange={() => setMode('all')}
                  className="h-[18px] w-[18px] accent-[var(--color-accent)]"
                />
                <span>
                  <b>Todos los coordinadores</b>
                  {chosen && <span className="text-ink-2"> · {chosen.all.toLocaleString('es-CO')}</span>}
                </span>
              </label>
              <div className="flex min-h-[40px] flex-wrap items-center gap-x-2.5 gap-y-1">
                <label className="flex items-center gap-2.5 text-[14px] text-ink">
                  <input
                    type="radio"
                    name="recommend-mode"
                    checked={mode === 'some'}
                    disabled={!!savingMode}
                    onChange={() => setMode('some')}
                    className="h-[18px] w-[18px] accent-[var(--color-accent)]"
                  />
                  <span>
                    <b>Solo los que escojas</b>
                    {chosenText && <span className="text-ink-2"> · {chosenText}</span>}
                  </span>
                </label>
                {mode === 'some' && (
                  <button type="button" onClick={() => setChoosing(true)} className="text-[14px] font-semibold text-accent hover:underline">
                    Escoger…
                  </button>
                )}
              </div>
            </div>
          )}
          <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
            {mode === 'some' && chosen?.chosen === 0
              ? 'Todavía no escoges a nadie: por ahora nadie puede recomendar.'
              : 'A ellos les sale Transporte en su panel, tengan carros asignados o no. El que no tenga carros solo ve sus recomendados.'}
          </p>
        </Card>

        <Card>
          {closing !== null ? (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="trusted-closes" className="text-[14px] font-semibold text-ink">
                La lista se cierra el
              </label>
              <input
                id="trusted-closes"
                type="datetime-local"
                value={closing}
                onChange={(e) => setClosing(e.target.value)}
                className={`${inputClass} w-auto`}
              />
              <button type="button" onClick={saveClosing} className="min-h-[40px] rounded-full bg-accent px-4 text-[14px] font-semibold text-white">
                Guardar
              </button>
              <button type="button" onClick={() => setClosing(null)} className="min-h-[40px] px-2 text-[14px] text-ink-2">
                Cancelar
              </button>
            </div>
          ) : (
            <p className="text-[16px] font-semibold text-ink">
              {settings?.trustedClosesAt ? `La lista se cierra el ${dateTimeLabel(settings.trustedClosesAt)}` : 'La lista no tiene fecha de cierre'}
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => setClosing(toLocalInput(settings?.trustedClosesAt))}
                  className="ml-2 text-[14px] font-semibold text-accent hover:underline"
                >
                  {settings?.trustedClosesAt ? 'Cambiar' : 'Ponerla'}
                </button>
              )}
            </p>
          )}
          <p className="mt-0.5 text-[14px] text-ink-2">
            {settings?.trustedOpen === false
              ? 'Ya se cerró: los coordinadores solo la ven. Tú puedes seguir agregando y corrigiendo.'
              : 'Hasta entonces recomiendan, corrigen y quitan sus carros. Después solo los ven.'}
          </p>
          {!readOnly && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
              <button type="button" disabled={downloading} onClick={download} className={primaryButton}>
                {downloading ? 'Descargando…' : 'Descargar para la empresa (Excel)'}
              </button>
              <span className="text-[12px] text-ink-2">
                {settings?.exportedAt ? `Descargada el ${dateTimeLabel(settings.exportedAt)}` : 'Los puntos, por coordinador y los carros recomendados'}
              </span>
            </div>
          )}
          {settings?.changedSinceExport && (
            <p role="status" className="mt-3 rounded-card-sm bg-warn/10 px-3 py-2 text-[14px] text-ink">
              <b>Algo cambió después de descargarla.</b> Descárgala otra vez y mándasela a la empresa.
            </p>
          )}
        </Card>
      </div>

      {page?.missing > 0 && (
        <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-card-sm bg-warn/10 px-4 py-2.5 text-[14px] text-ink">
          <b>
            {page.missing === 1
              ? 'A un carro le falta la cédula del conductor.'
              : `A ${page.missing.toLocaleString('es-CO')} carros les falta la cédula del conductor.`}
          </b>
          <span>La empresa la necesita para contratarlos.</span>
          <button type="button" onClick={() => showFilter('missing')} className="font-semibold text-accent hover:underline">
            {filter === 'missing' ? 'Ver todos' : 'Ver cuáles'}
          </button>
        </p>
      )}
      {page?.duplicates > 0 && (
        <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-card-sm bg-warn/10 px-4 py-2.5 text-[14px] text-ink">
          <b>{page.duplicates === 1 ? 'Una placa está dos veces en la lista.' : `${page.duplicates} placas están dos veces en la lista.`}</b>
          <span>Un carro va una sola vez: deja uno.</span>
          <button type="button" onClick={() => showFilter('duplicates')} className="font-semibold text-accent hover:underline">
            {filter === 'duplicates' ? 'Ver todos' : 'Ver cuáles'}
          </button>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Placa, conductor, cédula o coordinador"
          aria-label="Buscar carro por placa, conductor, cédula o quién lo recomendó"
          className={`${inputClass} w-full sm:w-[22rem]`}
        />
        {page && (
          <span className="ml-auto text-[13px] text-ink-2">
            {page.all === 1 ? '1 carro recomendado' : `${page.all.toLocaleString('es-CO')} carros recomendados`}
          </span>
        )}
        {!readOnly && (
          <button type="button" onClick={() => setEditing({})} className={secondaryButton}>
            + Agregar carro
          </button>
        )}
      </div>

      <Card>
        {!page ? (
          <p className="text-[14px] text-ink-2">Cargando…</p>
        ) : page.cars.length === 0 ? (
          <p className="text-[14px] text-ink-2">
            {q || filter !== 'all'
              ? 'Ninguno con esa búsqueda.'
              : 'Todavía no hay carros recomendados. Los recomiendan los coordinadores en su panel, o agrégalos tú.'}
          </p>
        ) : (
          <div className="-mx-4 -my-4 overflow-x-auto">
            <table className="w-full min-w-[860px] text-[14px]">
              <thead>
                <tr className="bg-field text-left text-[12px] font-semibold text-ink-2">
                  <th className="px-4 py-2">Placa</th>
                  <th className="px-2 py-2">Conductor</th>
                  <th className="px-2 py-2">Cédula</th>
                  <th className="px-2 py-2">Celular</th>
                  <th className="px-2 py-2">Recomendado por</th>
                  <th className="px-2 py-2">Anotado</th>
                  {!readOnly && <th className="px-4 py-2" />}
                </tr>
              </thead>
              <tbody>
                {page.cars.map((c) => (
                  <tr key={c.id} className={`border-t border-hairline ${c.duplicate || !c.driverCedula ? 'bg-warn/5' : ''}`}>
                    <td className="px-4 py-2">
                      <Plate plate={c.plate} />
                      {c.duplicate && <span className="mt-1 block text-[12px] font-semibold text-[#8A4B00]">Dos veces</span>}
                    </td>
                    <td className="px-2 py-2 font-semibold">{titleName(c.driverName)}</td>
                    <td className="px-2 py-2">{c.driverCedula ? cedulaLabel(c.driverCedula) : <Badge tone="warn">Falta</Badge>}</td>
                    <td className="px-2 py-2">{phoneLabel(c.driverPhone)}</td>
                    <td className="px-2 py-2">{c.recommendedBy ? titleName(c.recommendedBy) : <span className="text-ink-2">La campaña</span>}</td>
                    <td className="px-2 py-2 text-[13px] text-ink-2">{shortDate(c.createdAt)}</td>
                    {!readOnly && (
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => setEditing(c)}
                          className="px-1.5 text-[13px] font-semibold text-accent"
                          aria-label={`Editar el carro ${c.plateLabel}`}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(c)}
                          className="px-1.5 text-[13px] font-semibold text-bad"
                          aria-label={`Quitar el carro ${c.plateLabel}`}
                        >
                          Quitar
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {page && page.cars.length < page.total && (
        <button type="button" onClick={() => load(page.cars.length)} className={secondaryButton}>
          Ver más (van {page.cars.length.toLocaleString('es-CO')} de {page.total.toLocaleString('es-CO')})
        </button>
      )}
      <p className="text-[13px] text-ink-2">
        El día de elecciones, cuando el encargado escribe una de estas placas, la app la reconoce y muestra el conductor y quién lo
        recomendó.
      </p>

      {editing && (
        <TrustedCarSheet
          car={editing.id ? editing : null}
          title={editing.id ? `Corregir ${editing.plateLabel}` : 'Agregar un carro recomendado'}
          note={
            !editing.id && (
              <p className="rounded-card-sm bg-accent/10 px-3 py-2 text-[13px] text-ink">Queda en la lista como recomendado por «La campaña».</p>
            )
          }
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            if (editing.id) await api.patch(`/transport/plan/trusted/${editing.id}`, body)
            else await api.post('/transport/plan/trusted', body)
            setEditing(null)
            showSuccess(editing.id ? 'Se guardó el carro' : 'Se agregó el carro')
            load(0)
            await refreshSettings()
          }}
        />
      )}
      {choosing && (
        <RecommendersSheet
          onClose={() => setChoosing(false)}
          onSaved={(n) => {
            setChoosing(false)
            setChosen((c) => (c ? { ...c, chosen: n } : c))
            showSuccess(n === 1 ? 'Listo: 1 coordinador puede recomendar' : `Listo: ${n.toLocaleString('es-CO')} coordinadores pueden recomendar`)
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}

const CHOOSE_FILTERS = [
  ['all', 'Todos'],
  ['chosen', 'Escogidos'],
  ['withCars', 'Con carros asignados'],
]

// Escoger quién puede recomendar: por páginas, con buscador y filtros. Lo que se
// marca queda pendiente hasta «Guardar» (solo lo que cambió).
function RecommendersSheet({ onClose, onSaved }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(null)
  const [base, setBase] = useState(null)
  const [original, setOriginal] = useState(() => new Map())
  const [changes, setChanges] = useState(() => ({ added: new Set(), removed: new Set() }))
  const [bulk, setBulk] = useState(false)
  const [saving, setSaving] = useState(false)

  const remember = (rows) =>
    setOriginal((m) => {
      const next = new Map(m)
      for (const [cedula, chosen] of rows) if (!next.has(cedula)) next.set(cedula, chosen)
      return next
    })

  const load = useCallback(
    (offset = 0) => {
      api
        .get('/transport/plan/recommenders', { params: { q, filter, offset } })
        .then((r) => {
          remember(r.data.coordinators.map((c) => [c.cedula, c.chosen]))
          if (!q && filter === 'all' && offset === 0) setBase(r.data.counts.chosen)
          setPage((prev) => (offset > 0 && prev ? { ...r.data, coordinators: [...prev.coordinators, ...r.data.coordinators] } : r.data))
        })
        .catch((err) => showError('No se pudo cargar la lista', err))
    },
    [q, filter],
  )
  useEffect(() => {
    const t = setTimeout(() => load(0), q ? 250 : 0)
    return () => clearTimeout(t)
  }, [load, q])
  useEffect(() => {
    if (base !== null) return
    api
      .get('/transport/plan/recommenders', { params: { filter: 'chosen' } })
      .then((r) => setBase(r.data.counts.chosen))
      .catch(() => undefined)
  }, [base])

  const wasChosen = (cedula) => original.get(cedula) === true
  const toggle = (c) => setChanges((ch) => toggleChosen(ch, c.cedula, wasChosen(c.cedula), !isChosenNow(ch, c.cedula, wasChosen(c.cedula))))

  async function all(choose) {
    setBulk(true)
    try {
      const r = await api.get('/transport/plan/recommenders/cedulas', { params: { q, filter } })
      const rows = r.data.cedulas
      remember(rows)
      setChanges((ch) => rows.reduce((acc, [cedula, chosen]) => toggleChosen(acc, cedula, original.get(cedula) ?? chosen, choose), ch))
    } catch (err) {
      showError('No se pudo', err)
    } finally {
      setBulk(false)
    }
  }

  async function save() {
    setSaving(true)
    try {
      const r = await api.put('/transport/plan/recommenders', { add: [...changes.added], remove: [...changes.removed] })
      onSaved(r.data.chosen)
    } catch (err) {
      showError('No se pudo guardar', err)
      setSaving(false)
    }
  }

  const matching = page ? page.counts[filter] : 0
  const now = base === null ? null : base + changes.added.size - changes.removed.size
  const pending = changes.added.size + changes.removed.size

  return (
    <Sheet title="¿Quién puede recomendar carros?" onClose={onClose} wide>
      <div className="space-y-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar coordinador por nombre o cédula"
          aria-label="Buscar coordinador"
          className={inputClass}
        />
        <div className="flex gap-1.5 overflow-x-auto">
          {CHOOSE_FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] ${filter === id ? 'bg-accent font-semibold text-white' : 'border border-hairline bg-surface text-ink'}`}
            >
              {label}
              {page ? ` · ${page.counts[id].toLocaleString('es-CO')}` : ''}
            </button>
          ))}
        </div>
        {page && matching > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <span className="flex-1 text-ink-2">{q ? `${matching.toLocaleString('es-CO')} con «${q}»` : `${matching.toLocaleString('es-CO')} en la lista`}</span>
            <button type="button" disabled={bulk} onClick={() => all(true)} className="font-semibold text-accent hover:underline disabled:opacity-50">
              Escoger {matching === 1 ? 'a ese' : `los ${matching.toLocaleString('es-CO')}`}
            </button>
            <button type="button" disabled={bulk} onClick={() => all(false)} className="font-semibold text-accent hover:underline disabled:opacity-50">
              Quitar {matching === 1 ? 'a ese' : `los ${matching.toLocaleString('es-CO')}`}
            </button>
          </div>
        )}

        {!page ? (
          <p className="text-[14px] text-ink-2">Cargando…</p>
        ) : page.coordinators.length === 0 ? (
          <p className="text-[14px] text-ink-2">No hay coordinadores con esa búsqueda.</p>
        ) : (
          <ul className="divide-y divide-hairline rounded-card-sm border border-hairline">
            {page.coordinators.map((c) => {
              const on = isChosenNow(changes, c.cedula, wasChosen(c.cedula))
              const lost = !on && wasChosen(c.cedula) && c.recommended > 0
              return (
                <li key={c.cedula} className={`px-3 py-2.5 ${lost ? 'bg-warn/5' : ''}`}>
                  <label className="flex cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(c)}
                      className="h-[18px] w-[18px] shrink-0 accent-[var(--color-accent)]"
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <b className="truncate text-[14px] text-ink">{titleName(c.name)}</b>
                      <span className="text-[12px] text-ink-2">
                        {[
                          c.group && titleName(c.group),
                          c.cars ? `${c.cars === 1 ? '1 carro' : `${c.cars} carros`}${c.points.length ? ` en ${c.points.join(' y ')}` : ''}` : 'sin carros asignados',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    {c.recommended > 0 ? (
                      <Badge tone="blue">{c.recommended === 1 ? '1 recomendado' : `${c.recommended} recomendados`}</Badge>
                    ) : (
                      <span className="text-[12px] text-ink-2">Ninguno</span>
                    )}
                  </label>
                  {lost && (
                    <p className="ml-[30px] mt-1 text-[12px] text-[#6B3A00]">
                      Ya no podría recomendar, pero {c.recommended === 1 ? 'su carro se queda' : `sus ${c.recommended} carros se quedan`} en la lista.
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {page && page.coordinators.length < matching && (
          <button type="button" onClick={() => load(page.coordinators.length)} className={secondaryButton}>
            Ver más (van {page.coordinators.length.toLocaleString('es-CO')} de {matching.toLocaleString('es-CO')})
          </button>
        )}

        <div className="sticky bottom-0 -mx-5 flex flex-wrap items-center gap-2 border-t border-hairline bg-surface px-5 pt-3">
          <span className="flex-1 text-[13px] text-ink-2">
            {now !== null && (
              <>
                <b className="text-ink">{now === 1 ? '1 escogido' : `${now.toLocaleString('es-CO')} escogidos`}</b>
                {pending > 0 && ` · antes ${base.toLocaleString('es-CO')}`}
              </>
            )}
          </span>
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancelar
          </button>
          <button type="button" disabled={saving || pending === 0} onClick={save} className={primaryButton}>
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

// Recomendar o corregir un carro (el admin y el coordinador)
export function TrustedCarSheet({ car, title, note, onClose, onSave }) {
  // Lo abre también el coordinador: con las palabras neutras, «El programa» (punto 94, utils/words.js)
  const w = useWords()
  const [plate, setPlate] = useState(car ? plateTyping(car.plate) : '')
  const [driverName, setDriverName] = useState(car ? titleName(car.driverName) : '')
  const [driverCedula, setDriverCedula] = useState(car?.driverCedula ? cedulaLabel(car.driverCedula) : '')
  const [driverPhone, setDriverPhone] = useState(car ? phoneLabel(car.driverPhone) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await onSave({ plate, driverName, driverCedula, driverPhone })
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar')
      setSaving(false)
    }
  }

  return (
    <Sheet title={title ?? (car ? `Corregir ${car.plateLabel}` : 'Recomendar un carro')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {!car && (
          <p className="text-[13px] leading-relaxed text-ink-2">
            {w.campaign.The} le pasa los datos a la empresa para que esta persona trabaje con ella el {w.electionDay.one}.
          </p>
        )}
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Placa
          <input
            type="text"
            value={plate}
            onChange={(e) => setPlate(plateTyping(e.target.value))}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="ABC 123"
            className="h-12 w-40 rounded-lg border-2 border-[#121212] bg-[#F5C518] px-3 text-[19px] font-bold tracking-wider text-[#121212] placeholder:text-[#121212]/40"
          />
          <span className="text-[12px] font-normal text-ink-2">Da igual con espacio o con guion. Cada carro va una sola vez en la lista.</span>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Conductor
          <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} autoComplete="off" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Cédula del conductor
          <input
            type="text"
            inputMode="numeric"
            value={driverCedula}
            onChange={(e) => setDriverCedula(e.target.value)}
            autoComplete="off"
            className={inputClass}
          />
          <span className="text-[12px] font-normal text-ink-2">La empresa la necesita para contratarlo.</span>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Celular del conductor
          <input
            type="tel"
            inputMode="tel"
            value={driverPhone}
            onChange={(e) => setDriverPhone(e.target.value)}
            placeholder="300 000 0000"
            className={inputClass}
          />
        </label>
        {note}
        {error && (
          <p role="alert" className="rounded-card-sm bg-bad/10 px-3 py-2 text-[14px] text-bad">
            {error}
          </p>
        )}
        <button type="submit" disabled={saving} className={`${primaryButton} w-full`}>
          {saving ? 'Guardando…' : 'Guardar carro'}
        </button>
      </form>
    </Sheet>
  )
}
