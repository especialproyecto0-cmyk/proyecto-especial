import { useState } from 'react'
import Sheet from './Sheet.jsx'
import { isUnreachable } from '../utils/offlineQueue.js'
import { activityPdf } from '../utils/activityPdf.js'
import {
  coordinatorSummary,
  digitizerSummary,
  downloadActivityExcel,
  isoDayShort,
  activityFileName,
  plazoRows,
  rangeOf,
  rangeText,
} from '../utils/activityHistory.js'
import { titleCaseName } from '../utils/homeSummary.js'

// «Descargar» de la actividad de un coordinador o de un digitador: de qué fechas (todo, un plazo o
// desde/hasta) y en qué formato. El Excel lo arma el servidor (todo, por partes); el PDF es un resumen
// que se arma aquí con lo del calendario (totales, plazos y la tabla día por día). data: lo del
// calendario (activityOf). mode: 'coordinator' | 'digitizer'.

const field = 'mt-1 h-11 w-full rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink'

function ActivityDownload({ base, mode, name, subtitle, data, onClose }) {
  const [period, setPeriod] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [format, setFormat] = useState('xlsx')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const plazos = data.plazos ?? []
  const firstDay = data.days[0]?.day ?? null
  const range = rangeOf(period, plazos, from, to)
  const who = mode === 'coordinator' ? 'Lo que digitó él y sus ayudantes' : 'Lo que digitó y lo que verificó'

  async function download() {
    setBusy(true)
    setError('')
    try {
      if (format === 'xlsx') await downloadActivityExcel(base, range, activityFileName(name, 'xlsx', range))
      else {
        const summary = mode === 'coordinator' ? coordinatorSummary(data, range) : digitizerSummary(data, range)
        const doc = activityPdf({
          title: `Actividad de ${name}`,
          subtitle,
          range: rangeText(range, firstDay, data.today),
          tiles: summary.tiles,
          plazos: plazoRows(plazos, range, data.today),
          head: summary.head,
          body: summary.body,
        })
        doc.save(activityFileName(name, 'pdf', range))
      }
      onClose()
    } catch (err) {
      setError(isUnreachable(err) ? 'Sin señal: revisa la conexión e inténtalo otra vez.' : 'No se pudo descargar. Inténtalo otra vez.')
      setBusy(false)
    }
  }

  const radio = 'w-5 h-5 accent-[var(--apple-accent)] shrink-0'
  return (
    <Sheet title={`Descargar la actividad de ${titleCaseName(name)}`} subtitle={`${who}, y cómo va cada uno.`} onClose={busy ? () => {} : onClose}>
      <div className="space-y-4">
        <fieldset className="space-y-1.5">
          <legend className="text-[14px] font-semibold text-ink mb-1">¿De qué fechas?</legend>
          <label className="flex items-center gap-3 min-h-10 text-[15px] text-ink">
            <input type="radio" name="periodo" checked={period === 'all'} onChange={() => setPeriod('all')} className={radio} />
            Todo{firstDay ? ` (desde el ${isoDayShort(firstDay)})` : ''}
          </label>
          {plazos.map((p) => (
            <label key={p.id} className="flex items-center gap-3 min-h-10 text-[15px] text-ink">
              <input
                type="radio"
                name="periodo"
                checked={period === String(p.id)}
                onChange={() => setPeriod(String(p.id))}
                className={radio}
              />
              Un plazo: {isoDayShort(p.from)} – {p.to ? isoDayShort(p.to) : 'hoy'}
              {p.open ? ' (abierto)' : ''}
            </label>
          ))}
          <label className="flex items-center gap-3 min-h-10 text-[15px] text-ink">
            <input type="radio" name="periodo" checked={period === 'range'} onChange={() => setPeriod('range')} className={radio} />
            Desde … hasta …
          </label>
          {period === 'range' && (
            <div className="grid grid-cols-2 gap-3 pl-8">
              <label className="block text-[12px] font-semibold text-ink-2">
                Desde
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={field} />
              </label>
              <label className="block text-[12px] font-semibold text-ink-2">
                Hasta
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={field} />
              </label>
            </div>
          )}
        </fieldset>

        <div role="radiogroup" aria-label="Formato" className="grid gap-3 sm:grid-cols-2">
          <label
            className={`rounded-card-sm border-2 px-4 py-3 space-y-1 cursor-pointer ${format === 'xlsx' ? 'border-accent bg-accent/5' : 'border-hairline'}`}
          >
            <span className="flex items-center gap-2.5">
              <input type="radio" name="formato" checked={format === 'xlsx'} onChange={() => setFormat('xlsx')} className={radio} />
              <b className="text-[16px] text-ink">Excel</b>
            </span>
            <span className="block text-[13px] text-ink-2">
              Para revisar y filtrar.{' '}
              {mode === 'coordinator'
                ? 'Tres hojas: Por día, Todo lo que digitó (cada uno con cómo va, el motivo y quién lo revisó) y Plazos.'
                : 'Cuatro hojas: Por día, Todo lo que digitó, Lo que verificó y Plazos.'}
            </span>
          </label>
          <label
            className={`rounded-card-sm border-2 px-4 py-3 space-y-1 cursor-pointer ${format === 'pdf' ? 'border-accent bg-accent/5' : 'border-hairline'}`}
          >
            <span className="flex items-center gap-2.5">
              <input type="radio" name="formato" checked={format === 'pdf'} onChange={() => setFormat('pdf')} className={radio} />
              <b className="text-[16px] text-ink">PDF</b>
            </span>
            <span className="block text-[13px] text-ink-2">
              Para imprimir o mandar. Un resumen: los totales, los plazos y la tabla día por día. La lista de cada persona va en el Excel.
            </span>
          </label>
        </div>

        <p className="text-[13px] text-ink-2 bg-field rounded-card-sm px-3 py-2">{rangeText(range, firstDay, data.today)}.</p>
        {error && (
          <p role="alert" className="text-[14px] text-bad">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-11 px-4 rounded-full border border-hairline text-[15px] text-ink"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={download}
            disabled={busy || (period === 'range' && !from && !to)}
            className="min-h-11 px-5 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-50"
          >
            {busy ? 'Armando el archivo…' : format === 'xlsx' ? 'Descargar el Excel' : 'Descargar el PDF'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

export default ActivityDownload
