import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { helperCountsText, helperShareText, helperStatus, whatsappLink } from '../utils/coordinatorHelpers.js'

// «Tus ayudantes para digitar» (solo al coordinador que tiene): los que le dio el admin, con su
// usuario y su contraseña para pasárselos. No hay nada para pedirlos ni crearlos: si no tiene
// ayudantes, esto no sale. Ver backend coordinator-helpers.service.ts.

const appUrl = () => window.location.origin

function HelperRow({ helper }) {
  const [copied, setCopied] = useState(false)
  const status = helperStatus(helper)
  const text = helperShareText(helper, appUrl())
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }
  return (
    <li className="rounded-card-sm border border-hairline p-3 space-y-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[15px] font-semibold text-ink min-w-0 break-words">{titleCaseName(helper.name)}</p>
        <p className={`text-[12px] shrink-0 ${status.tone === 'online' ? 'text-green-700 font-medium' : 'text-ink-2'}`}>{status.text}</p>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-card-sm bg-field px-2.5 py-2 min-w-0">
          <dt className="text-[11px] text-ink-2">Usuario</dt>
          <dd className="text-[15px] font-semibold text-ink break-all">{helper.username}</dd>
        </div>
        <div className="rounded-card-sm bg-field px-2.5 py-2 min-w-0">
          <dt className="text-[11px] text-ink-2">Contraseña</dt>
          <dd className="text-[15px] font-semibold text-ink break-all tracking-wide">{helper.password ?? 'Pídele una nueva al admin'}</dd>
        </div>
      </dl>
      {helper.suspended ? (
        <p className="text-[13px] text-ink-2">El admin lo suspendió: por ahora no puede entrar.</p>
      ) : (
        helper.password && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={copy}
              className="flex-1 min-h-11 rounded-card-sm border border-hairline bg-surface text-[14px] font-medium text-ink hover:bg-field"
            >
              {copied ? '✓ Copiado' : 'Copiar'}
            </button>
            <a
              href={whatsappLink(text)}
              target="_blank"
              rel="noreferrer"
              className="flex-1 min-h-11 inline-flex items-center justify-center text-center leading-tight px-3 rounded-card-sm bg-green-700 text-white text-[14px] font-semibold hover:bg-green-800"
            >
              Mandar por WhatsApp
            </a>
          </div>
        )
      )}
      <p className="text-[12px] text-ink-2">{helperCountsText(helper)}</p>
    </li>
  )
}

export default function CoordinatorHelpersCard() {
  const [helpers, setHelpers] = useState([])
  useEffect(() => {
    api
      .get('/coordinator-digit/helpers')
      .then((res) => setHelpers(res.data ?? []))
      .catch(() => setHelpers([]))
  }, [])
  if (helpers.length === 0) return null
  return (
    <section aria-label="Tus ayudantes para digitar" className="rounded-card bg-surface shadow-card-sm p-4 space-y-3">
      <div>
        <h2 className="text-[16px] font-semibold text-ink">Tus ayudantes para digitar</h2>
        <p className="text-[13px] text-ink-2 mt-0.5">
          Te los dio el admin. Pásale a cada uno su usuario y contraseña: entra y digita para tus líderes, como tú.
        </p>
      </div>
      <ul className="space-y-2.5">
        {helpers.map((h) => (
          <HelperRow key={h.id} helper={h} />
        ))}
      </ul>
    </section>
  )
}
