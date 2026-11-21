import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { showError } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { VIEW_TEXT } from '../utils/activities.js'

// Pedagogía › Asignaciones (solo el Admin): qué ve cada pedagogo de líderes en su celular
// (punto 64). «Actividades» solo le sale si hay una abierta para los pedagogos. A quien solo
// reparte, «Solo Actividades»: no ve las visitas.
export default function PedagogoViewsCard() {
  const [rows, setRows] = useState(null)
  const [saving, setSaving] = useState(null)

  useEffect(() => {
    api
      .get('/activities/pedagogos')
      .then((r) => setRows(r.data ?? []))
      .catch(() => setRows([]))
  }, [])

  async function change(row, view) {
    setSaving(row.userId)
    try {
      await api.patch(`/activities/pedagogos/${row.userId}/view`, { view })
      setRows((list) => list.map((r) => (r.userId === row.userId ? { ...r, view } : r)))
    } catch (err) {
      showError(`No se pudo cambiar lo que ve ${titleCaseName(row.name ?? '') || 'el pedagogo'}`, err)
    } finally {
      setSaving(null)
    }
  }

  if (!rows || rows.length === 0) return null
  return (
    <section aria-label="Qué ve cada pedagogo" className="mt-6 rounded-card bg-surface shadow-card-sm py-4">
      <div className="px-4 pb-3">
        <p className="text-[16px] font-semibold text-ink">Qué ve cada pedagogo en su celular</p>
        <p className="text-[13px] text-ink-2 mt-0.5">
          «Actividades» solo le sale cuando hay una abierta para pedagogos. A quien solo reparte, déjale «Solo Actividades»: no ve las
          visitas.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-[620px] w-full text-[14px]">
          <thead>
            <tr className="border-y border-hairline text-left text-[12px] uppercase tracking-wide text-ink-2">
              <th className="px-4 py-2 font-semibold">Pedagogo</th>
              <th className="px-2 py-2 font-semibold">Coordinadores asignados</th>
              <th className="px-2 py-2 font-semibold">Líderes</th>
              <th className="px-4 py-2 font-semibold">Ve en el celular</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.userId} className="border-b border-hairline/60">
                <td className="px-4 py-2.5 font-medium text-ink">
                  {titleCaseName(r.name ?? '') || 'Sin nombre'}
                  {r.suspended && <span className="ml-1 text-[12px] text-ink-2">(suspendida)</span>}
                </td>
                <td className="px-2 py-2.5 text-ink-2">
                  {r.coordinators === 0
                    ? 'Ninguno'
                    : `${titleCaseName(r.coordinatorNames)}${r.coordinators > 3 ? ` y ${r.coordinators - 3} más` : ''}`}
                </td>
                <td className="px-2 py-2.5">{r.leaders.toLocaleString('es-CO')}</td>
                <td className="px-4 py-2.5">
                  <select
                    value={r.view}
                    onChange={(e) => change(r, e.target.value)}
                    disabled={saving === r.userId}
                    aria-label={`Qué ve ${titleCaseName(r.name ?? '')} en el celular`}
                    className="h-10 rounded-card-sm border border-hairline bg-surface px-2 text-[14px] text-ink disabled:opacity-60"
                  >
                    {Object.entries(VIEW_TEXT).map(([id, text]) => (
                      <option key={id} value={id}>
                        {text}
                        {id === 'both' ? ' (como viene)' : ''}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
