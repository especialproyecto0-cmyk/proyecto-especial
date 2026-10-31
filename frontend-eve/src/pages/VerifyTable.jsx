import { useState } from 'react'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { SearchBox } from './assignmentsUi.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { alertLabels, chipCounts, filterRows, flaggedCells, TABLE_CHIPS } from '../utils/verifyQueue.js'

// «Verificar» › «Tabla»: todo lo que falta verificar en filas, de líder en
// líder, con lo repetido o raro resaltado (según sus alertas, ver
// utils/verifyQueue.js). Al tocar una fila se abre ese registro para
// verificarlo («Uno por uno»). En el celular, tarjetas en vez de tabla.

const STEP = 50
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const flag = 'rounded px-1 -mx-1 bg-amber-100 text-amber-900'

function VerifyTable({ rows, leaders, skipped, truncated, onOpen }) {
  const phone = useIsPhone()
  const [chip, setChip] = useState('all')
  const [query, setQuery] = useState('')
  const [leader, setLeader] = useState('')
  const [shown, setShown] = useState(STEP)
  const counts = chipCounts(rows, skipped)
  const activeChip = counts[chip] > 0 || chip === 'all' ? chip : 'all'
  const list = filterRows(rows, { chip: activeChip, query, leader, skipped })
  const visible = list.slice(0, shown)
  const reset = (fn) => (value) => {
    fn(value)
    setShown(STEP)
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
              <li key={r.id}>
                <button type="button" onClick={() => onOpen(r.id)} className="w-full py-3 text-left flex items-start gap-3">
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
                    <span className="block text-[12px] text-ink-2">Líder {titleCaseName(r.leaderName)}</span>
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
                    className="border-b border-hairline last:border-0 cursor-pointer hover:bg-field align-top"
                  >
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
    </section>
  )
}

export default VerifyTable
