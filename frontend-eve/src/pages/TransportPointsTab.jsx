import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { dayLabel, directionsUrl, phoneLabel, pointAddress, titleName } from '../utils/transport.js'
import { AlertRow, Badge, Card, Kpi, inputClass, primaryButton, secondaryButton } from './transportUi.jsx'

const TransportPointsMap = lazy(() => import('./TransportPointsMap.jsx'))

// Transporte › Puntos: los puntos que usa la campaña, cuántos carros deben
// llegar a cada uno (la suma de sus coordinadores), su hora límite, su
// encargado y el usuario del punto. Ver TransportHome.
export default function TransportPointsTab({ readOnly, settings, onGo }) {
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(null)
  const [adding, setAdding] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)

  const load = useCallback(() => {
    api
      .get('/transport/plan/overview')
      .then((r) => setData(r.data))
      .catch((err) => showError('No se pudieron cargar los puntos', err))
  }, [])
  useEffect(() => {
    load()
  }, [load, settings?.electionDay])

  if (!data) return <p className="text-[14px] text-ink-2">Cargando…</p>
  const { totals } = data
  const selected = open ? data.points.find((p) => p.pointId === open) : null

  const alertAction = (a) => {
    if (a.pointId) return ['Abrir', () => setOpen(a.pointId)]
    if (a.kind === 'noPoint') return ['Escoger punto', () => onGo('coordinators')]
    if (a.kind === 'duplicates' || a.kind === 'missingId') return ['Revisar', () => onGo('trusted')]
    return [null, null]
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi value={totals.cars} label="carros en total" />
        <Kpi value={totals.points} label={totals.points === 1 ? 'punto' : 'puntos'} />
        <Kpi value={totals.coordinatorsWithCars} label={`coordinadores con carros, de ${totals.coordinators}`} />
        <Kpi value={totals.recommended} label={totals.recommended === 1 ? 'carro recomendado a la empresa' : 'carros recomendados a la empresa'} />
      </div>

      {data.alerts.length > 0 && (
        <Card title={`Para revisar antes del día · ${data.alerts.length}`}>
          {data.alerts.map((a, i) => {
            const [action, onAction] = readOnly ? [null, null] : alertAction(a)
            return <AlertRow key={i} level={a.level} text={a.text} action={action} onAction={onAction} />
          })}
        </Card>
      )}

      <Card
        title="Puntos de la campaña"
        aside={
          <span className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
            {data.points.length > 0 && (
              <button type="button" onClick={() => setMapOpen(true)} className="text-[14px] font-semibold text-accent hover:underline">
                Ver en el mapa
              </button>
            )}
            {!readOnly && (
              <button type="button" onClick={() => setAdding(true)} className="text-[14px] font-semibold text-accent hover:underline">
                + Usar otro punto
              </button>
            )}
          </span>
        }
      >
        {data.points.length === 0 && data.noPoint.length === 0 ? (
          <p className="py-3 text-[14px] text-ink-2">
            Todavía no hay puntos. {readOnly ? '' : 'Toca «+ Usar otro punto» y escoge los de la ciudad que creó el Super Admin.'}
          </p>
        ) : (
          <>
            <ul className="-mx-4 divide-y divide-hairline border-t border-hairline sm:hidden">
              {data.points.map((p) => (
                <li key={p.pointId}>
                  <button type="button" onClick={() => setOpen(p.pointId)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
                    <span className="flex-1 min-w-0">
                      <b className="block text-[15px] text-ink">{p.point?.name ?? 'Punto'}</b>
                      <span className="block text-[13px] text-ink-2">{pointAddress(p.point) || 'Sin dirección'}</span>
                      <span className="block text-[12px] text-ink-2">
                        {p.deadline ? `Hora límite ${p.deadline}` : 'Sin hora límite'}
                        {p.point && !p.point.active && <span className="font-semibold text-[#8A4B00]"> · desactivado</span>}
                      </span>
                      <span className={`block text-[13px] ${p.managerName ? 'text-ink' : 'font-semibold text-bad'}`}>
                        {p.managerName ? `Encargado: ${titleName(p.managerName)}` : noManagerText(p)}
                      </span>
                      <span className="block text-[12px] text-ink-2">
                        {p.coordinators.length
                          ? p.coordinators.map((c) => `${titleName(c.name)} ${c.cars}`).join(' · ')
                          : 'Ningún coordinador todavía'}
                      </span>
                    </span>
                    <b className="font-display text-[22px]">{p.cars}</b>
                  </button>
                </li>
              ))}
              {data.noPoint.length > 0 && (
                <li className="flex items-start gap-3 bg-warn/5 px-4 py-3">
                  <span className="flex-1">
                    <b className="block text-[15px]">Sin punto</b>
                    <span className="text-[12px] text-ink-2">{data.noPoint.map((c) => `${titleName(c.name)} ${c.cars}`).join(' · ')}</span>
                  </span>
                  <b className="font-display text-[22px]">{data.noPoint.reduce((s, c) => s + c.cars, 0)}</b>
                </li>
              )}
            </ul>
            <div className="-mx-4 hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[640px] text-[14px]">
                <thead>
                  <tr className="bg-field text-left text-[12px] font-semibold text-ink-2">
                    <th className="px-4 py-2">Punto</th>
                    <th className="px-2 py-2">Encargado</th>
                    <th className="px-2 py-2">Coordinadores y sus carros</th>
                    <th className="px-4 py-2 text-right">Carros</th>
                  </tr>
                </thead>
                <tbody>
                  {data.points.map((p) => (
                    <tr
                      key={p.pointId}
                      onClick={() => setOpen(p.pointId)}
                      className="cursor-pointer border-t border-hairline hover:bg-field/60"
                    >
                      <td className="px-4 py-2.5">
                        <button type="button" className="text-left font-semibold text-ink hover:underline">
                          {p.point?.name ?? 'Punto'}
                        </button>
                        <p className="text-[13px] text-ink-2">
                          {pointAddress(p.point) || 'Sin dirección'}
                          {directionsUrl(p.point) && (
                            <a
                              href={directionsUrl(p.point)}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="ml-2 font-semibold text-accent hover:underline"
                            >
                              Cómo llegar ↗
                            </a>
                          )}
                        </p>
                        <p className="text-[12px] text-ink-2">
                          {p.deadline ? `Hora límite ${p.deadline}` : 'Sin hora límite'}
                          {p.point && !p.point.active && <span className="ml-1 font-semibold text-[#8A4B00]">· desactivado</span>}
                        </p>
                      </td>
                      <td className="px-2 py-2.5">
                        {p.managerName ? titleName(p.managerName) : <span className="font-semibold text-bad">{noManagerText(p)}</span>}
                      </td>
                      <td className="px-2 py-2.5 text-[13px] text-ink-2">
                        {p.coordinators.length
                          ? p.coordinators.map((c) => `${titleName(c.name)} ${c.cars}`).join(' · ')
                          : 'Ningún coordinador todavía'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-display text-[18px] font-semibold">{p.cars}</td>
                    </tr>
                  ))}
                  {data.noPoint.length > 0 && (
                    <tr className="border-t border-hairline bg-warn/5">
                      <td className="px-4 py-2.5">
                        <b>Sin punto</b>
                        <p className="text-[12px] text-ink-2">Escógelo en «Carros por coordinador»</p>
                      </td>
                      <td className="px-2 py-2.5 text-ink-2">—</td>
                      <td className="px-2 py-2.5 text-[13px] text-ink-2">
                        {data.noPoint.map((c) => `${titleName(c.name)} ${c.cars}`).join(' · ')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-display text-[18px] font-semibold">
                        {data.noPoint.reduce((s, c) => s + c.cars, 0)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="mt-2 text-[13px] text-ink-2">El total de cada punto sale solo: la suma de los carros de sus coordinadores.</p>
      </Card>

      {selected && (
        <PointSheet
          point={selected}
          readOnly={readOnly}
          settings={settings}
          onClose={() => setOpen(null)}
          onChanged={(d) => (d ? setData(d) : load())}
          onGo={onGo}
        />
      )}
      {adding && <AvailableSheet onClose={() => setAdding(false)} onUsed={(d) => setData(d)} />}
      {mapOpen && (
        <Suspense fallback={null}>
          <TransportPointsMap
            plans={data.points}
            readOnly={readOnly}
            onClose={() => setMapOpen(false)}
            onChanged={load}
            onOpenPoint={(id) => {
              setMapOpen(false)
              setOpen(id)
            }}
          />
        </Suspense>
      )}
    </div>
  )
}

// Un punto con usuario y sin encargado (de antes del punto 82): sigue anotando, pero el Admin lo ve en rojo
const noManagerText = (p) => (p.hasUser ? 'Sin encargado: ponlo (ya tiene usuario)' : 'Sin encargado')

// Un punto: sus coordinadores, la hora límite, el encargado y el usuario del punto
function PointSheet({ point, readOnly, settings, onClose, onChanged, onGo }) {
  const [deadline, setDeadline] = useState(point.deadline ?? '')
  const [managerName, setManagerName] = useState(point.managerName ? titleName(point.managerName) : '')
  const [managerPhone, setManagerPhone] = useState(point.managerPhone ? phoneLabel(point.managerPhone) : '')
  const [saving, setSaving] = useState(false)
  const [account, setAccount] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  const dirty =
    deadline !== (point.deadline ?? '') ||
    managerName !== (point.managerName ? titleName(point.managerName) : '') ||
    managerPhone !== (point.managerPhone ? phoneLabel(point.managerPhone) : '')
  // Con usuario, el punto no se queda sin encargado; y el usuario se crea para alguien (punto 82)
  const emptyWithUser = point.hasUser && !managerName.trim()

  async function save() {
    setSaving(true)
    try {
      const r = await api.patch(`/transport/plan/points/${point.pointId}`, { deadline, managerName, managerPhone })
      onChanged(r.data)
      showSuccess('Se guardó el punto')
    } catch (err) {
      showError('No se pudo guardar', err)
    } finally {
      setSaving(false)
    }
  }

  async function showAccount() {
    try {
      setAccount((await api.get(`/transport/plan/points/${point.pointId}/user`)).data)
    } catch (err) {
      showError('No se pudo ver el usuario', err)
    }
  }

  async function createAccount() {
    try {
      setAccount((await api.post(`/transport/plan/points/${point.pointId}/user`)).data)
      onChanged()
    } catch (err) {
      showError('No se pudo crear el usuario', err)
    }
  }

  async function newPassword() {
    const ok = await confirm({
      title: 'Contraseña nueva para el punto',
      message:
        'La de ahora deja de servir y se cierran todos los celulares donde está abierto el punto. Tendrán que entrar otra vez con la nueva.',
      confirmLabel: 'Poner contraseña nueva',
    })
    if (!ok) return
    try {
      setAccount((await api.post(`/transport/plan/points/${point.pointId}/user/new-password`)).data)
    } catch (err) {
      showError('No se pudo cambiar la contraseña', err)
    }
  }

  async function remove() {
    const ok = await confirm({
      title: `Dejar de usar ${point.point?.name ?? 'este punto'}`,
      message: 'Sale de la campaña con su usuario. Los coordinadores de aquí tienen que estar primero en otro punto.',
      confirmLabel: 'Dejar de usarlo',
      danger: true,
    })
    if (!ok) return
    try {
      onChanged((await api.delete(`/transport/plan/points/${point.pointId}`)).data)
      onClose()
    } catch (err) {
      showError('No se pudo quitar el punto', err)
    }
  }

  return (
    <Sheet
      title={point.point?.name ?? 'Punto'}
      subtitle={[point.point?.zone, point.point?.address].filter(Boolean).join(' · ')}
      onClose={onClose}
      wide
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px]">
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] text-ink-2">Dirección</span>
            {pointAddress(point.point) || 'Sin dirección'}
          </span>
          {directionsUrl(point.point) && (
            <a href={directionsUrl(point.point)} target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
              Cómo llegar ↗
            </a>
          )}
        </div>
        <div className="flex items-baseline gap-2 rounded-card-sm bg-accent/5 px-3 py-2.5">
          <b className="font-display text-[26px]">{point.cars}</b>
          <span className="text-[14px] text-ink-2">carros deben llegar a este punto</span>
        </div>

        <div>
          <p className="mb-1 text-[13px] font-semibold text-ink">Coordinadores de este punto</p>
          {point.coordinators.length === 0 ? (
            <p className="text-[14px] text-ink-2">Ninguno todavía.</p>
          ) : (
            <ul className="divide-y divide-hairline rounded-card-sm border border-hairline">
              {point.coordinators.map((c) => (
                <li key={c.cedula} className="flex items-center gap-3 px-3 py-2 text-[14px]">
                  <span className="flex-1 min-w-0">
                    <b className="block truncate">{titleName(c.name)}</b>
                  </span>
                  <b className="text-[16px]">{c.cars}</b>
                </li>
              ))}
            </ul>
          )}
          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                onClose()
                onGo('coordinators')
              }}
              className="mt-1 text-[13px] font-semibold text-accent hover:underline"
            >
              Cambiar en «Carros por coordinador»
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {/* La ayuda va fuera de la etiqueta: si no, entra en el nombre del campo */}
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Hora límite de llegada
              <input
                type="time"
                value={deadline}
                disabled={readOnly}
                onChange={(e) => setDeadline(e.target.value)}
                aria-describedby="deadline-help"
                className={inputClass}
              />
            </label>
            <p id="deadline-help" className="text-[12px] leading-snug text-ink-2">
              Hasta qué hora pueden llegar los líderes a buscar carro. La ven los coordinadores y el encargado del punto, y sale
              en el Excel. Solo informa: no cierra nada.
            </p>
          </div>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Encargado del punto
            <input
              type="text"
              value={managerName}
              disabled={readOnly}
              onChange={(e) => setManagerName(e.target.value)}
              placeholder="Nombre"
              aria-describedby={emptyWithUser ? 'manager-help' : undefined}
              className={inputClass}
            />
            {emptyWithUser && !readOnly && (
              <span id="manager-help" className="text-[12px] font-normal text-bad">
                Este punto ya tiene usuario: escribe quién es el encargado.
              </span>
            )}
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Su celular
            <input
              type="tel"
              value={managerPhone}
              disabled={readOnly}
              onChange={(e) => setManagerPhone(e.target.value)}
              placeholder="300 000 0000"
              className={inputClass}
            />
          </label>
        </div>
        {!readOnly && dirty && (
          <button type="button" disabled={saving || emptyWithUser} onClick={save} className={primaryButton}>
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        )}

        {!readOnly && (
          <div className="rounded-card-sm border border-hairline p-3">
            <p className="text-[14px] font-semibold text-ink">Usuario del punto</p>
            <p className="mt-0.5 text-[13px] text-ink-2">
              Su equipo entra con el mismo usuario en varios celulares, y cada celular dice quién lo usa. Antes del día de elecciones sirve
              para practicar (lo que anoten no cuenta) y vence esa noche a las 12.
            </p>
            {account?.exists ? (
              <div className="mt-2 space-y-2">
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-card-sm bg-field px-3 py-2 text-[14px]">
                  <dt className="text-ink-2">Usuario</dt>
                  <dd className="font-mono font-semibold">{account.username}</dd>
                  <dt className="text-ink-2">Contraseña</dt>
                  <dd className="font-mono font-semibold">{account.password ?? 'No se puede leer: pon una nueva'}</dd>
                  <dt className="text-ink-2">Sirve hasta</dt>
                  <dd>{settings?.electionDay ? `la medianoche del ${dayLabel(settings.electionDay, { year: false })}` : '—'}</dd>
                </dl>
                <button type="button" disabled={!point.managerName} onClick={newPassword} className={secondaryButton}>
                  Poner contraseña nueva
                </button>
                {!point.managerName && (
                  <p className="text-[12px] text-bad">Escribe y guarda primero el nombre del encargado (arriba).</p>
                )}
              </div>
            ) : point.hasUser ? (
              <button type="button" onClick={showAccount} className={`${secondaryButton} mt-2`}>
                Ver usuario y contraseña
              </button>
            ) : (
              <div className="mt-2">
                <button
                  type="button"
                  disabled={!settings?.electionDay || !point.managerName}
                  onClick={createAccount}
                  className={secondaryButton}
                >
                  Crear usuario del punto
                </button>
                {!settings?.electionDay ? (
                  <p className="mt-1 text-[12px] text-bad">Pon primero el día de elecciones (arriba).</p>
                ) : (
                  !point.managerName && (
                    <p className="mt-1 text-[12px] text-bad">
                      {managerName.trim() ? 'Guarda primero el nombre del encargado.' : 'Escribe y guarda primero el nombre del encargado: el usuario es para él.'}
                    </p>
                  )
                )}
              </div>
            )}
          </div>
        )}

        {!readOnly && (
          <button type="button" onClick={remove} className="text-[14px] font-semibold text-bad hover:underline">
            Dejar de usar este punto
          </button>
        )}
      </div>
      {confirmDialog}
    </Sheet>
  )
}

// Escoger un punto de los que creó el Super Admin
function AvailableSheet({ onClose, onUsed }) {
  const [q, setQ] = useState('')
  const [city, setCity] = useState('')
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    const t = setTimeout(() => {
      api
        .get('/transport/plan/available-points', { params: { q, city } })
        .then((r) => setList(r.data))
        .catch((err) => showError('No se pudieron cargar los puntos', err))
    }, 250)
    return () => clearTimeout(t)
  }, [q, city])

  async function use(id) {
    setBusy(id)
    try {
      const r = await api.post(`/transport/plan/points/${id}`)
      onUsed(r.data)
      setList((l) => ({ ...l, points: l.points.map((p) => (p.id === id ? { ...p, used: true } : p)) }))
    } catch (err) {
      showError('No se pudo usar el punto', err)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Sheet title="Usar otro punto" subtitle="Los crea el Super Admin para todas las campañas de la ciudad" onClose={onClose} wide>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nombre, dirección o localidad"
            className={`${inputClass} flex-1 min-w-[200px]`}
          />
          {list?.cities?.length > 1 && (
            <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="Ciudad" className={`${inputClass} w-auto`}>
              <option value="">Todas las ciudades</option>
              {list.cities.map((c) => (
                <option key={c.city} value={c.city}>
                  {titleName(c.city)}
                </option>
              ))}
            </select>
          )}
        </div>
        {!list ? (
          <p className="text-[14px] text-ink-2">Cargando…</p>
        ) : list.points.length === 0 ? (
          <p className="text-[14px] text-ink-2">No hay puntos con esa búsqueda. Si falta uno, pídeselo al Super Admin.</p>
        ) : (
          <ul className="divide-y divide-hairline rounded-card-sm border border-hairline">
            {list.points.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="flex-1 min-w-0">
                  <b className="block text-[15px] text-ink">{p.name}</b>
                  <span className="text-[12px] text-ink-2">{[p.zone, p.address, titleName(p.city)].filter(Boolean).join(' · ')}</span>
                </span>
                {p.used ? (
                  <Badge tone="ok">Ya lo usa</Badge>
                ) : (
                  <button type="button" disabled={busy === p.id} onClick={() => use(p.id)} className={secondaryButton}>
                    {busy === p.id ? 'Un momento…' : 'Usar'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  )
}
