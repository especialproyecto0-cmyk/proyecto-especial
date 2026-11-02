import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { helperCountsText, helperShareText, helperStatus, helpersSummaryText, whatsappLink } from '../utils/coordinatorHelpers.js'

// «Tus ayudantes para digitar» (solo al coordinador que tiene): los que le dio el admin, con su
// usuario y su contraseña para pasárselos. No hay nada para pedirlos ni crearlos: si no tiene
// ayudantes, esto no sale. Ver backend coordinator-helpers.service.ts.
// Cerrado ocupa una línea («· 12 · ● 3 en línea · hoy digitaron 64»): con muchos ayudantes ya no
// llena la pantalla. Abierto, una fila por ayudante; al tocar uno, su usuario y su contraseña (uno a
// la vez). Con más de SHOWN, «Ver los otros N».

const SHOWN = 6
const appUrl = () => window.location.origin

function Chevron({ up }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="w-4 h-4 shrink-0 text-ink-2"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
    </svg>
  )
}

function HelperDetail({ helper }) {
  const [copied, setCopied] = useState(false)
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
    <div className="px-2 pb-3 space-y-2">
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
    </div>
  )
}

function HelperRow({ helper, open, onToggle }) {
  const status = helperStatus(helper)
  return (
    <li className="border-t border-hairline">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full min-h-[52px] px-2 py-2.5 flex items-center gap-2.5 text-left rounded-card-sm hover:bg-field"
      >
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-semibold text-ink break-words">{titleCaseName(helper.name)}</span>
          <span className="block text-[12px] text-ink-2">{helperCountsText(helper)}</span>
        </span>
        <span className={`text-[12px] shrink-0 ${status.tone === 'online' ? 'text-green-700 font-medium' : 'text-ink-2'}`}>{status.text}</span>
        <Chevron up={open} />
      </button>
      {open && <HelperDetail helper={helper} />}
    </li>
  )
}

export default function CoordinatorHelpersCard() {
  const [helpers, setHelpers] = useState([])
  const [open, setOpen] = useState(false)
  const [openId, setOpenId] = useState(null)
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    api
      .get('/coordinator-digit/helpers')
      .then((res) => setHelpers(res.data ?? []))
      .catch(() => setHelpers([]))
  }, [])
  if (helpers.length === 0) return null
  const shown = showAll ? helpers : helpers.slice(0, SHOWN)
  const summary = helpersSummaryText(helpers)
  return (
    <section aria-label="Tus ayudantes para digitar" className="rounded-card bg-surface shadow-card-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full min-h-[60px] px-4 py-3 flex items-center gap-3 text-left rounded-card hover:bg-field/60"
      >
        <span aria-hidden="true" className="w-10 h-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0">
          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5" />
            <circle cx="17" cy="9" r="2.5" />
            <path d="M16 14.5c2.5 0 4.5 1.5 5.5 4.5" />
          </svg>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[16px] font-semibold text-ink">Tus ayudantes para digitar · {helpers.length}</span>
          <span className="block text-[13px] text-ink-2">
            {summary.startsWith('●') ? (
              <>
                <span className="text-green-700 font-semibold">{summary.split(' · ')[0]}</span>
                {summary.slice(summary.indexOf(' · '))}
              </>
            ) : (
              summary
            )}
          </span>
        </span>
        <Chevron up={open} />
      </button>
      {open && (
        <div className="px-2 pb-2">
          <p className="px-2 pb-2 text-[13px] text-ink-2">Te los dio el admin. Toca uno para ver su usuario y su contraseña y pasárselos.</p>
          <ul>
            {shown.map((h) => (
              <HelperRow key={h.id} helper={h} open={openId === h.id} onToggle={() => setOpenId((id) => (id === h.id ? null : h.id))} />
            ))}
          </ul>
          {helpers.length > SHOWN && !showAll && (
            <div className="border-t border-hairline px-2 pt-2">
              <button type="button" onClick={() => setShowAll(true)} className="min-h-11 text-[14px] font-semibold text-accent">
                Ver los otros {helpers.length - SHOWN} ›
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
