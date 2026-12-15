import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { alertDetail, alertHeadline } from '../utils/sensitiveLog.js'

// El aviso de descargas grandes en el Inicio del Admin (docs/contexto.md, punto 11): cuando otra
// persona descarga, imprime o comparte más de N personas con celular o dirección (N lo pone el Admin
// en Configuración; con 0 no avisa). Nunca por algo del Super Admin. «Entendido» lo quita para quien
// lo tocó; la descarga sigue en el Historial.
export default function BigDownloadAlert({ onNavigate }) {
  const [alerts, setAlerts] = useState([])
  // Los que quedan sin ver además de los que llegaron (el servidor manda primero los más viejos, hallazgo n.º 114)
  const [more, setMore] = useState(0)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    api
      .get('/history/alerts')
      .then((res) => {
        if (cancelled) return
        setAlerts(res.data?.alerts ?? [])
        setMore(res.data?.more ?? 0)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [version])

  if (alerts.length === 0) return null
  const [newest] = alerts
  const rest = alerts.length - 1 + more

  // Da por vistos los que salieron; si quedan más, salen enseguida
  function seen() {
    const upTo = Math.max(...alerts.map((a) => a.id))
    const pending = more
    setAlerts([])
    api
      .post('/history/alerts/seen', { upTo })
      .then(() => pending > 0 && setVersion((v) => v + 1))
      .catch(() => {})
  }

  return (
    <section
      aria-label="Aviso de descarga grande"
      className="rounded-card border border-amber-200 bg-amber-50 px-5 py-4 flex gap-4 items-start"
    >
      <span aria-hidden="true" className="text-[26px] leading-none shrink-0 text-amber-800">
        ⤓
      </span>
      <div className="flex-1 min-w-0 space-y-1.5">
        <p className="text-[16px] font-semibold text-amber-950 leading-snug">{alertHeadline(newest)}</p>
        <p className="text-[14px] text-amber-900 leading-snug">{alertDetail(newest)}</p>
        {rest > 0 && (
          <p className="text-[13px] text-amber-900">
            Y {rest === 1 ? 'otra descarga grande' : `${rest} descargas grandes más`} en los últimos días.
          </p>
        )}
        <div className="flex flex-wrap gap-2 pt-1.5">
          <button
            type="button"
            onClick={() => onNavigate('history', null, { ver: String(newest.id) })}
            className="min-h-11 px-4 rounded-card-sm bg-accent text-white font-medium hover:bg-accent-hover"
          >
            Ver en el historial
          </button>
          <button
            type="button"
            onClick={seen}
            className="min-h-11 px-4 rounded-card-sm border border-hairline bg-surface text-ink font-medium hover:bg-field"
          >
            Entendido
          </button>
        </div>
      </div>
    </section>
  )
}
