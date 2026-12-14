import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import {
  affiliatesText,
  colombiaDay,
  dayFileName,
  dayLabel,
  groupByDay,
  sheetFileName,
  sheetsText,
  shiftDay,
} from '../utils/digitizerSheets.js'
import { titleCaseName } from '../utils/homeSummary.js'

// "Mi trabajo" del digitador en modo planilla (ver DigitizerDashboard.jsx):
// sus planillas por día, cada una con su Excel (con las columnas que guardó
// el Admin), y el día entero en un solo archivo (una hoja por planilla). El
// Excel se puede volver a bajar cuando quiera: si lo pierde, no pasa nada.
// De entrada, los últimos 7 días; lo de antes, con «Ver días anteriores».

const STATUS = {
  integrated: ['✓ Integrada', 'bg-ok/10 text-ok'],
  uploaded: ['✓ Subida por Excel', 'bg-ok/10 text-ok'],
  discarded: ['Descartada', 'bg-field text-ink-2'],
}

function DigitizerMyWork({ columns, name }) {
  const [work, setWork] = useState(null) // { sheets, older }
  const [all, setAll] = useState(false) // también los días anteriores
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    let alive = true
    api
      .get('/digitizer/sheets', { params: all ? {} : { from: shiftDay(colombiaDay(), -6) } })
      .then((res) => alive && setWork(res.data))
      .catch(() => alive && setError('No se pudieron cargar tus planillas.'))
    return () => {
      alive = false
    }
  }, [all])
  const sheets = work?.sheets ?? null

  // parts: las planillas que van en el archivo (una hoja cada una)
  async function download(key, list, filename) {
    setBusy(key)
    setError('')
    try {
      const [results, { saveSheetsExcel }] = await Promise.all([
        Promise.all(list.map((s) => api.get(`/digitizer/sheets/${s.id}/rows`))),
        import('../utils/digitizerSheetExcel.js'),
      ])
      const parts = list.map((s, i) => ({ title: `${titleCaseName(s.leaderName)}${s.seq > 1 ? ` ${s.seq}` : ''}`, rows: results[i].data }))
      saveSheetsExcel(parts, columns, filename)
    } catch {
      setError('No se pudo descargar. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setBusy(null)
    }
  }

  if (error && !sheets) return <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-bad">{error}</p>
  if (!sheets) return <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-ink-2">Cargando…</p>
  if (sheets.length === 0 && !work.older) {
    return (
      <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
        <p className="text-[16px] font-semibold text-ink">Todavía no tienes planillas</p>
        <p className="text-[14px] text-ink-2 mt-1">Cuando digites afiliados, aquí aparece tu trabajo de cada día con su Excel.</p>
      </div>
    )
  }

  const today = colombiaDay()
  const days = groupByDay(sheets)
  const anyClosed = sheets.some((s) => s.status === 'integrated' || s.status === 'uploaded')
  return (
    <div className="space-y-3">
      {error && <p className="text-[13px] text-bad">{error}</p>}
      {days.map((d) => (
        <section key={d.day} className="rounded-card bg-surface shadow-card-sm p-4" aria-label={dayLabel(d.day, today)}>
          <div className="flex items-baseline gap-2">
            <h3 className="flex-1 text-[16px] font-semibold text-ink">{dayLabel(d.day, today)}</h3>
            <span className="text-[13px] text-ink-2">{affiliatesText(d.total)}</span>
          </div>
          <ul className="mt-2 divide-y divide-hairline">
            {d.sheets.map((s) => {
              const [label, tone] = STATUS[s.status] ?? []
              return (
                <li key={s.id} className="py-2.5 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-ink break-words">
                      {titleCaseName(s.leaderName) || s.leaderCedula}
                      {s.seq > 1 && <span className="text-[13px] font-normal text-ink-2"> · {s.seq}.ª del día</span>}
                    </p>
                    <p className="text-[13px] text-ink-2">
                      Coord. {titleCaseName(s.coordinatorName) || '—'} · {affiliatesText(s.total)}
                    </p>
                  </div>
                  {label && <span className={`shrink-0 rounded-badge px-2 py-0.5 text-[12px] font-semibold ${tone}`}>{label}</span>}
                  <button
                    type="button"
                    onClick={() => download(`s${s.id}`, [s], sheetFileName(s))}
                    disabled={busy === `s${s.id}` || s.total === 0}
                    aria-label={`Descargar Excel de ${s.leaderName}`}
                    className="shrink-0 h-9 px-3 rounded-full border border-hairline text-[13px] font-medium text-ink hover:bg-field disabled:opacity-40"
                  >
                    {busy === `s${s.id}` ? '…' : '⬇ Excel'}
                  </button>
                </li>
              )
            })}
          </ul>
          {d.sheets.length > 1 && (
            <button
              type="button"
              onClick={() => download(`d${d.day}`, d.sheets, dayFileName(d.day, name, d.sheets.length))}
              disabled={busy === `d${d.day}`}
              className="mt-2 w-full h-11 rounded-full border border-hairline text-[14px] font-medium text-ink hover:bg-field disabled:opacity-50"
            >
              {busy === `d${d.day}` ? 'Preparando…' : '⬇ Todo el día (un archivo, una hoja por planilla)'}
            </button>
          )}
        </section>
      ))}
      {sheets.length === 0 && (
        <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-ink-2">Esta semana no has digitado.</p>
      )}
      {work.older > 0 && (
        <button
          type="button"
          onClick={() => {
            setError('')
            setAll(true)
          }}
          disabled={all}
          className="w-full h-11 rounded-full border border-hairline bg-surface text-[14px] font-medium text-accent hover:bg-field disabled:opacity-60"
        >
          {all ? 'Cargando…' : `Ver días anteriores (${sheetsText(work.older)})`}
        </button>
      )}
      {anyClosed && (
        <p className="text-[13px] text-ink-2 px-1">Lo integrado ya está en la base: si hay que corregir algo, lo corrige el admin.</p>
      )}
    </div>
  )
}

export default DigitizerMyWork
