import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { helperShareText, helperStatus, helpersSummaryText, whatsappLink } from '../utils/coordinatorHelpers.js'
import { campaignIsDiscreet, shareAddress } from '../utils/look.js'
import { helperTiles, staleReturnedText } from '../utils/coordinatorTeam.js'
import { longDay } from '../utils/coordinatorDigit.js'

// «Tus ayudantes para digitar» (solo al coordinador que tiene): los que le dio el admin, con su
// usuario y su contraseña para pasárselos. No hay nada para pedirlos ni crearlos: si no tiene
// ayudantes, esto no sale. Ver backend coordinator-helpers.service.ts.
// Cerrado ocupa una línea («· 12 · ● 3 en línea · hoy digitaron 64») y, si alguno tiene devueltos
// sin corregir hace más de un día, quién. Abierto, cada ayudante con cómo va (hoy, en total, por
// verificar, por corregir y lo que no entró), «Ver lo de María» (filtra su lista: onSee) y «Usuario
// y contraseña» (uno a la vez). Con más de SHOWN, «Ver los otros N». Al final, «Ya no están»: los
// que el admin quitó y dejaron algo en su lista (lo maneja el coordinador). Ver punto 39 de
// docs/contexto.md y backend coordinator-helpers.service.ts › mine.

const SHOWN = 6
// La dirección para entrar: en una campaña discreta, la neutra (ver utils/look.js)
const appUrl = () => shareAddress()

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
  const text = helperShareText(helper, appUrl(), campaignIsDiscreet())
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

// «María» · «Ayudante 3»: para los botones
const firstOf = (name) => (/^Ayudante \d+$/i.test(name) ? name : name.split(' ')[0])

function Tiles({ helper }) {
  const tiles = helperTiles(helper)
  return (
    <dl className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}>
      {tiles.map((t) => (
        <div
          key={t.key}
          className={`rounded-card-sm px-1 py-1.5 text-center ${t.key === 'returned' && helper.returned > 0 ? 'bg-amber-50 text-amber-900' : 'bg-field'}`}
        >
          <dd className="text-[16px] font-semibold text-ink">{t.value}</dd>
          <dt className="text-[11px] leading-tight text-ink-2">{t.label}</dt>
        </div>
      ))}
    </dl>
  )
}

function HelperRow({ helper, open, onToggle, onSee, onFix }) {
  const status = helperStatus(helper)
  const name = titleCaseName(helper.name)
  const stale = staleReturnedText(helper)
  return (
    <li className="border-t border-hairline px-2 py-3 space-y-2">
      <div className="flex items-center gap-2">
        <p className="flex-1 min-w-0 text-[15px] font-semibold text-ink break-words">{name}</p>
        <span className={`text-[12px] shrink-0 ${status.tone === 'online' ? 'text-green-700 font-medium' : 'text-ink-2'}`}>{status.text}</span>
      </div>
      {helper.total > 0 ? <Tiles helper={helper} /> : <p className="text-[13px] text-ink-2">Todavía no ha digitado</p>}
      {stale && (
        <div role="note" className="rounded-card-sm bg-amber-50 border border-amber-300 px-3 py-2 flex items-center gap-2 text-amber-900">
          <span className="flex-1 min-w-0 text-[13px]">
            <b>⚠ {stale}.</b> Corrígelos tú o recuérdaselos.
          </span>
          {onFix && (
            <button
              type="button"
              onClick={() => onFix(helper.username)}
              className="shrink-0 h-9 px-3 rounded-full bg-amber-600 hover:bg-amber-700 text-white text-[13px] font-semibold"
            >
              Corregir
            </button>
          )}
        </div>
      )}
      <div className="flex gap-2">
        {helper.total > 0 && (
          <button
            type="button"
            onClick={() => onSee(helper.username)}
            className="flex-1 min-h-11 px-2 rounded-full border border-accent/40 text-accent text-[13px] font-semibold hover:bg-field"
          >
            Ver lo de {firstOf(name)}
          </button>
        )}
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex-1 min-h-11 px-2 rounded-full border border-hairline text-ink text-[13px] font-medium hover:bg-field inline-flex items-center justify-center gap-1"
        >
          Usuario y contraseña <Chevron up={open} />
        </button>
      </div>
      {open && <HelperDetail helper={helper} />}
    </li>
  )
}

// Uno que el admin ya quitó: lo que dejó sigue en su lista, a su nombre
function GoneRow({ helper, onSee }) {
  const name = titleCaseName(helper.name)
  return (
    <li className="border-t border-hairline px-2 py-3 space-y-2">
      <div className="flex items-center gap-2">
        <p className="flex-1 min-w-0 text-[15px] font-semibold text-ink-2 break-words">{name}</p>
        {helper.lastAt && <span className="text-[12px] shrink-0 text-ink-2">Digitó hasta el {longDay(helper.lastAt)}</span>}
      </div>
      <Tiles helper={helper} />
      <p className="text-[13px] text-ink-2">Lo que dejó sigue en tu lista a su nombre. Si se lo devuelven, lo corriges tú.</p>
      <button
        type="button"
        onClick={() => onSee(helper.username)}
        className="w-full min-h-11 rounded-full border border-accent/40 text-accent text-[13px] font-semibold hover:bg-field"
      >
        Ver lo de {firstOf(name)}
      </button>
    </li>
  )
}

export default function CoordinatorHelpersCard({ onSee = () => {}, onFix = null }) {
  const [list, setList] = useState([])
  const [open, setOpen] = useState(false)
  const [openId, setOpenId] = useState(null)
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    api
      .get('/coordinator-digit/helpers')
      .then((res) => setList(res.data ?? []))
      .catch(() => setList([]))
  }, [])
  const helpers = list.filter((h) => !h.gone)
  const gone = list.filter((h) => h.gone)
  if (list.length === 0) return null
  const shown = showAll ? helpers : helpers.slice(0, SHOWN)
  const summary = helpers.length ? helpersSummaryText(helpers) : 'El admin quitó a tus ayudantes'
  // El que lleva más tiempo con devueltos sin corregir, en la línea de cerrado
  const late = helpers
    .map((h) => ({ h, text: staleReturnedText(h) }))
    .filter((x) => x.text)
    .sort((a, b) => new Date(a.h.oldestReturnedAt) - new Date(b.h.oldestReturnedAt))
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
          {late.length > 0 && (
            <span className="block text-[13px] font-semibold text-amber-800">
              {titleCaseName(late[0].h.name)} tiene {late[0].text}
              {late.length > 1 ? ` (y ${late.length - 1} más)` : ''}
            </span>
          )}
        </span>
        <Chevron up={open} />
      </button>
      {open && (
        <div className="px-2 pb-2">
          <p className="px-2 pb-2 text-[13px] text-ink-2">
            Te los dio el admin. Lo que digitan queda en tu lista y lo puedes manejar tú: corregirlo, borrarlo si no se ha verificado o
            ponerle foto.
          </p>
          <ul>
            {shown.map((h) => (
              <HelperRow
                key={h.id}
                helper={h}
                open={openId === h.id}
                onToggle={() => setOpenId((id) => (id === h.id ? null : h.id))}
                onSee={onSee}
                onFix={onFix}
              />
            ))}
          </ul>
          {helpers.length > SHOWN && !showAll && (
            <div className="border-t border-hairline px-2 pt-2">
              <button type="button" onClick={() => setShowAll(true)} className="min-h-11 text-[14px] font-semibold text-accent">
                Ver los otros {helpers.length - SHOWN} ›
              </button>
            </div>
          )}
          {gone.length > 0 && (
            <div className="mt-2 rounded-card-sm bg-field/60">
              <p className="px-2 pt-2 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Ya no están · {gone.length}</p>
              <ul>
                {gone.map((h) => (
                  <GoneRow key={h.username} helper={h} onSee={onSee} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
