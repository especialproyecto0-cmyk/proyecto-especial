import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { dateTimeLabel, fromLocalInput, phoneLabel, plateTyping, shortDate, titleName, toLocalInput } from '../utils/transport.js'
import { Card, Plate, inputClass, primaryButton, secondaryButton } from './transportUi.jsx'

// Transporte › Carros de confianza: el inventario que anotan los coordinadores.
// El admin pone hasta cuándo pueden anotar y descarga la lista para la empresa,
// que reparte todos los carros (los suyos y los de confianza).
export default function TransportTrustedTab({ readOnly, settings, onSettings }) {
  const [q, setQ] = useState('')
  const [onlyDup, setOnlyDup] = useState(false)
  const [page, setPage] = useState(null)
  const [editing, setEditing] = useState(null)
  const [closing, setClosing] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(
    (offset = 0) => {
      api
        .get('/transport/plan/trusted', { params: { q, duplicates: onlyDup ? 'true' : undefined, offset } })
        .then((r) => setPage((prev) => (offset > 0 && prev ? { ...r.data, cars: [...prev.cars, ...r.data.cars] } : r.data)))
        .catch((err) => showError('No se pudo cargar la lista', err))
    },
    [q, onlyDup],
  )
  useEffect(() => {
    const t = setTimeout(() => load(0), q ? 250 : 0)
    return () => clearTimeout(t)
  }, [load, q])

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
      onSettings((await api.get('/transport/plan/settings')).data)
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
      message: `Sale de la lista de ${titleName(car.coordinatorName)}. Si ya le pasaste la lista a la empresa, mándasela otra vez.`,
      confirmLabel: 'Quitar',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/transport/plan/trusted/${car.id}`)
      load(0)
      onSettings((await api.get('/transport/plan/settings')).data)
    } catch (err) {
      showError('No se pudo quitar', err)
    }
  }

  return (
    <div className="space-y-3">
      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex-1 min-w-[240px]">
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
                <button
                  type="button"
                  onClick={saveClosing}
                  className="min-h-[40px] rounded-full bg-accent px-4 text-[14px] font-semibold text-white"
                >
                  Guardar
                </button>
                <button type="button" onClick={() => setClosing(null)} className="min-h-[40px] px-2 text-[14px] text-ink-2">
                  Cancelar
                </button>
              </div>
            ) : (
              <p className="text-[16px] font-semibold text-ink">
                {settings?.trustedClosesAt
                  ? `La lista se cierra el ${dateTimeLabel(settings.trustedClosesAt)}`
                  : 'La lista no tiene fecha de cierre'}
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
                ? 'Ya se cerró: los coordinadores solo la ven. Tú puedes seguir corrigiendo.'
                : 'Hasta entonces los coordinadores anotan, corrigen y quitan sus carros. Después solo la ven.'}
            </p>
          </div>
          {!readOnly && (
            <div className="flex flex-col items-start gap-1 sm:items-end">
              <button type="button" disabled={downloading} onClick={download} className={primaryButton}>
                {downloading ? 'Descargando…' : 'Descargar para la empresa (Excel)'}
              </button>
              <span className="text-[12px] text-ink-2">
                {settings?.exportedAt
                  ? `Descargada el ${dateTimeLabel(settings.exportedAt)}`
                  : 'El total de cada punto y los carros de confianza'}
              </span>
            </div>
          )}
        </div>
        {settings?.changedSinceExport && (
          <p role="status" className="mt-3 rounded-card-sm bg-warn/10 px-3 py-2 text-[14px] text-ink">
            <b>Algo cambió después de descargarla.</b> Descárgala otra vez y mándasela a la empresa.
          </p>
        )}
      </Card>

      {page?.duplicates > 0 && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-card-sm bg-warn/10 px-4 py-2.5 text-[14px] text-ink">
          <b>
            {page.duplicates === 1
              ? 'Una placa la anotaron dos coordinadores.'
              : `${page.duplicates} placas las anotaron dos coordinadores.`}
          </b>
          <span>Un carro solo puede estar una vez: deja uno.</span>
          <button type="button" onClick={() => setOnlyDup((v) => !v)} className="font-semibold text-accent hover:underline">
            {onlyDup ? 'Ver todos' : 'Ver cuáles'}
          </button>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por placa o conductor"
          aria-label="Buscar carro"
          className={`${inputClass} w-full sm:w-72`}
        />
        {page && <span className="ml-auto text-[13px] text-ink-2">{page.all === 1 ? '1 carro' : `${page.all} carros`} de confianza</span>}
      </div>

      <Card>
        {!page ? (
          <p className="text-[14px] text-ink-2">Cargando…</p>
        ) : page.cars.length === 0 ? (
          <p className="text-[14px] text-ink-2">
            {q || onlyDup ? 'Ninguno con esa búsqueda.' : 'Todavía no hay carros de confianza. Los anotan los coordinadores en su panel.'}
          </p>
        ) : (
          <div className="-mx-4 -my-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-[14px]">
              <thead>
                <tr className="bg-field text-left text-[12px] font-semibold text-ink-2">
                  <th className="px-4 py-2">Placa</th>
                  <th className="px-2 py-2">Conductor</th>
                  <th className="px-2 py-2">Celular</th>
                  <th className="px-2 py-2">Coordinador</th>
                  <th className="px-2 py-2">Punto</th>
                  <th className="px-2 py-2">Anotado</th>
                  {!readOnly && <th className="px-4 py-2" />}
                </tr>
              </thead>
              <tbody>
                {page.cars.map((c) => (
                  <tr key={c.id} className={`border-t border-hairline ${c.duplicate ? 'bg-warn/5' : ''}`}>
                    <td className="px-4 py-2">
                      <Plate plate={c.plate} />
                    </td>
                    <td className="px-2 py-2 font-semibold">{titleName(c.driverName)}</td>
                    <td className="px-2 py-2">{phoneLabel(c.driverPhone)}</td>
                    <td className="px-2 py-2">{titleName(c.coordinatorName)}</td>
                    <td className="px-2 py-2 text-ink-2">{c.points.join(' y ') || 'Sin punto'}</td>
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
          Ver más (van {page.cars.length} de {page.total})
        </button>
      )}
      <p className="text-[13px] text-ink-2">
        El día de elecciones, cuando el encargado escribe una de estas placas, la app la reconoce y pone el conductor sola.
      </p>

      {editing && (
        <TrustedCarSheet
          car={editing}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            await api.patch(`/transport/plan/trusted/${editing.id}`, body)
            setEditing(null)
            load(0)
            onSettings((await api.get('/transport/plan/settings')).data)
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}

// Anotar o corregir un carro de confianza (el admin y el coordinador)
export function TrustedCarSheet({ car, title, note, onClose, onSave }) {
  const [plate, setPlate] = useState(car ? plateTyping(car.plate) : '')
  const [driverName, setDriverName] = useState(car ? titleName(car.driverName) : '')
  const [driverPhone, setDriverPhone] = useState(car ? phoneLabel(car.driverPhone) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await onSave({ plate, driverName, driverPhone })
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar')
      setSaving(false)
    }
  }

  return (
    <Sheet title={title ?? (car ? `Corregir ${car.plateLabel}` : 'Anotar carro de confianza')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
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
          <span className="text-[12px] font-normal text-ink-2">Da igual con espacio o con guion. La app avisa si ya está anotada.</span>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Conductor
          <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} autoComplete="off" className={inputClass} />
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
