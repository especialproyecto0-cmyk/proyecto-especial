import { useState } from 'react'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { SearchBox } from './assignmentsUi.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { alertLabels, chipCounts, filterRows, flaggedCells, TABLE_CHIPS } from '../utils/verifyQueue.js'
import Sheet from './Sheet.jsx'
import ReturnForm from './ReturnForm.jsx'

// «Verificar» › «Tabla»: todo lo que falta verificar en filas, de líder en
// líder, con lo repetido o raro resaltado (según sus alertas, ver
// utils/verifyQueue.js). Al tocar una fila se abre ese registro para
// verificarlo («Uno por uno»). En el celular, tarjetas en vez de tabla.
// Con las casillas se escogen varios para «Devolver para corregir» de una vez
// (por ejemplo, los 20 con el mismo celular): devolver no deja entrar nada.

const STEP = 50
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const flag = 'rounded px-1 -mx-1 bg-amber-100 text-amber-900'

function VerifyTable({ rows, leaders, skipped, truncated, onOpen, onReturn }) {
  const phone = useIsPhone()
  const [chip, setChip] = useState('all')
  const [query, setQuery] = useState('')
  const [leader, setLeader] = useState('')
  const [shown, setShown] = useState(STEP)
  const [selected, setSelected] = useState(() => new Set())
  const [returning, setReturning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const counts = chipCounts(rows, skipped)
  const activeChip = counts[chip] > 0 || chip === 'all' ? chip : 'all'
  const list = filterRows(rows, { chip: activeChip, query, leader, skipped })
  const visible = list.slice(0, shown)
  const reset = (fn) => (value) => {
    fn(value)
    setShown(STEP)
  }
  // Solo cuentan los que siguen en la lista (lo decidido mientras tanto sale)
  const chosen = rows.filter((r) => selected.has(r.id)).map((r) => r.id)
  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const allShown = visible.length > 0 && visible.every((r) => selected.has(r.id))

  async function sendBack(form) {
    setBusy(true)
    setError('')
    try {
      await onReturn(chosen, form)
      setSelected(new Set())
      setReturning(false)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo devolver. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-card bg-surface shadow-card-sm p-4" aria-label="Por verificar, en tabla">
      <FilterChips
        options={TABLE_CHIPS.filter((c) => c.id === 'all' || counts[c.id] > 0).map((c) => ({ ...c, count: n(counts[c.id]) }))}
        active={activeChip}
        onSelect={reset(setChip)}
      />
      <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,260px)]">
        <SearchBox value={query} onChange={reset(setQuery)} placeholder="Buscar por nombre, cédula o celular" />
        {leaders.length > 1 && (
          <select
            value={leader}
            onChange={(e) => reset(setLeader)(e.target.value)}
            aria-label="Líder"
            className="h-11 w-full rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink"
          >
            <option value="">Todos los líderes ({n(rows.length)})</option>
            {leaders.map((l) => (
              <option key={`${l.coordinatorCedula}|${l.leaderCedula}`} value={`${l.coordinatorCedula}|${l.leaderCedula}`}>
                {titleCaseName(l.leaderName)} ({n(l.pending)})
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="mt-2 text-[13px] text-ink-2" role="status">
        {list.length === rows.length ? `${n(rows.length)} por verificar` : `${n(list.length)} de ${n(rows.length)}`}
        {truncated && ' · Se ven los primeros 5.000: escoge un coordinador para ver solo los suyos.'}
      </p>

      {list.length === 0 ? (
        <p className="text-[14px] text-ink-2 py-6 text-center">Nada con ese filtro.</p>
      ) : phone ? (
        <ul className="mt-1 divide-y divide-hairline">
          {visible.map((r) => {
            const cells = flaggedCells(r)
            return (
              <li key={r.id} className="flex items-start gap-1">
                <label className="shrink-0 w-11 h-12 -ml-2 flex items-center justify-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    onChange={() => toggle(r.id)}
                    aria-label={`Escoger a ${titleCaseName(`${r.firstName} ${r.lastName}`)}`}
                    className="w-5 h-5 accent-amber-600"
                  />
                </label>
                <button type="button" onClick={() => onOpen(r.id)} className="flex-1 min-w-0 py-3 text-left flex items-start gap-3">
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-medium text-ink break-words">
                      {titleCaseName(`${r.firstName} ${r.lastName}`)}
                      {skipped.has(r.id) && <span className="ml-1.5 text-[12px] font-normal text-ink-2">(saltado)</span>}
                    </span>
                    <span className="block text-[13px] text-ink-2">
                      <span className={cells.cedula ? flag : ''}>CC {r.cedula}</span>
                      {r.phone && (
                        <>
                          {' · '}
                          <span className={cells.phone ? flag : ''}>{r.phone}</span>
                        </>
                      )}
                    </span>
                    {r.address && <span className={`block text-[13px] text-ink-2 ${cells.address ? flag : ''}`}>{r.address}</span>}
                    <span className="block text-[12px] text-ink-2">
                      Líder {titleCaseName(r.leaderName)}
                      {r.typedBy && ` · digitó ${titleCaseName(String(r.typedBy).split(',')[0])}`}
                    </span>
                    {r.alerts.length > 0 && <span className="block text-[12px] text-amber-800">⚠ {alertLabels(r).join(' · ')}</span>}
                  </span>
                  <span className="text-ink-2 text-xl" aria-hidden="true">
                    ›
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="mt-1 overflow-x-auto">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="text-left text-[12px] uppercase tracking-wide text-ink-2 border-b border-hairline">
                <th className="py-2 pr-2 w-8">
                  <input
                    type="checkbox"
                    checked={allShown}
                    onChange={() =>
                      setSelected((prev) => {
                        const next = new Set(prev)
                        for (const r of visible) {
                          if (allShown) next.delete(r.id)
                          else next.add(r.id)
                        }
                        return next
                      })
                    }
                    aria-label="Escoger todos los que se ven"
                    className="w-4 h-4 accent-amber-600"
                  />
                </th>
                <th className="py-2 pr-3 font-semibold">Cédula</th>
                <th className="py-2 pr-3 font-semibold">Nombre (como lo escribió)</th>
                <th className="py-2 pr-3 font-semibold">Celular</th>
                <th className="py-2 pr-3 font-semibold">Dirección</th>
                <th className="py-2 pr-3 font-semibold">Líder</th>
                <th className="py-2 font-semibold">Alerta</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const cells = flaggedCells(r)
                return (
                  <tr
                    key={r.id}
                    onClick={() => onOpen(r.id)}
                    className={`border-b border-hairline last:border-0 cursor-pointer hover:bg-field align-top ${selected.has(r.id) ? 'bg-amber-50/60' : ''}`}
                  >
                    <td className="py-2 pr-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selected.has(r.id)}
                        onChange={() => toggle(r.id)}
                        aria-label={`Escoger a ${titleCaseName(`${r.firstName} ${r.lastName}`)}`}
                        className="w-4 h-4 accent-amber-600"
                      />
                    </td>
                    <td className="py-2 pr-3 tabular-nums whitespace-nowrap">
                      <button type="button" onClick={() => onOpen(r.id)} className="text-accent font-medium hover:underline">
                        <span className={cells.cedula ? flag : ''}>{r.cedula}</span>
                      </button>
                      {skipped.has(r.id) && <span className="block text-[11px] text-ink-2">saltado</span>}
                    </td>
                    <td className="py-2 pr-3 text-ink">{titleCaseName(`${r.firstName} ${r.lastName}`)}</td>
                    <td className="py-2 pr-3 tabular-nums whitespace-nowrap">
                      {r.phone ? <span className={cells.phone ? flag : ''}>{r.phone}</span> : <span className="text-ink-2">—</span>}
                    </td>
                    <td className="py-2 pr-3">
                      {r.address ? <span className={cells.address ? flag : ''}>{r.address}</span> : <span className="text-ink-2">—</span>}
                    </td>
                    <td className="py-2 pr-3 text-ink-2">{titleCaseName(r.leaderName)}</td>
                    <td className="py-2 text-amber-800">{r.alerts.length > 0 ? `⚠ ${alertLabels(r).join(' · ')}` : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <ShowMoreButton remaining={list.length - visible.length} onClick={() => setShown((s) => s + STEP)} />
      {chosen.length > 0 && (
        <div
          role="status"
          className="sticky bottom-2 mt-3 rounded-card bg-ink text-white px-3.5 py-2.5 shadow-card flex flex-wrap items-center gap-x-3 gap-y-2"
        >
          <span className="flex-1 min-w-0 text-[14px]">
            <b>{n(chosen.length)}</b> {chosen.length === 1 ? 'escogido' : 'escogidos'}
            {list.length > chosen.length && (
              <button
                type="button"
                onClick={() => setSelected(new Set([...selected, ...list.map((r) => r.id)]))}
                className="ml-2 underline text-white/90"
              >
                Escoger los {n(list.length)} de este filtro
              </button>
            )}
          </span>
          <button type="button" onClick={() => setSelected(new Set())} className="h-9 px-3 text-[14px] text-white/90 hover:underline">
            Quitar
          </button>
          <button
            type="button"
            onClick={() => {
              setError('')
              setReturning(true)
            }}
            className="h-10 px-4 rounded-full bg-amber-500 text-ink text-[14px] font-semibold hover:bg-amber-400"
          >
            ↩ Devolver para corregir
          </button>
        </div>
      )}
      {returning && (
        <Sheet title="Devolver para corregir" subtitle={`${n(chosen.length)} ${chosen.length === 1 ? 'registro' : 'registros'}`} onClose={() => setReturning(false)}>
          <ReturnForm count={chosen.length} busy={busy} error={error} onCancel={() => setReturning(false)} onSubmit={sendBack} />
        </Sheet>
      )}
    </section>
  )
}

export default VerifyTable
