import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { historyLine } from '../utils/removedAffiliates.js'

// En la ficha (Admin y Supervisor): si esta cédula se eliminó antes como afiliado, cuándo, dónde, por
// qué y si volvió a entrar. Sin rastro, no se pinta nada.
export default function PersonRemovalHistory({ cedula }) {
  const [history, setHistory] = useState([])
  useEffect(() => {
    let alive = true
    api
      .get(`/affiliate-removals/person/${encodeURIComponent(cedula)}`)
      .then((res) => alive && setHistory(res.data.history ?? []))
      .catch(() => alive && setHistory([]))
    return () => {
      alive = false
    }
  }, [cedula])
  if (history.length === 0) return null
  return (
    <section data-testid="removal-history" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3">
      <p className="text-sm font-semibold text-red-900">⚠ Se eliminó antes como afiliado</p>
      <ul className="mt-1 space-y-1">
        {history.map((h) => (
          <li key={h.id} className="text-[13px] text-red-900">
            {historyLine(h)}
          </li>
        ))}
      </ul>
    </section>
  )
}
