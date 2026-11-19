import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { whatsappLink } from '../utils/coordinatorHelpers.js'
import { campaignIsDiscreet, shareAddress } from '../utils/look.js'
import { auxDidText, auxShareText } from '../utils/visorAux.js'

// «Tus auxiliares» (docs/contexto.md, punto 60): en «Mi libreta» del Visor, los que le creó el admin, con
// su usuario y su contraseña para pasárselos. El Visor no los crea ni los quita: eso lo hace el admin. Si
// no tiene, la tarjeta no sale. Ver backend notebook/visor-aux.service.ts › teamOf.
export default function VisorTeamCard() {
  const [team, setTeam] = useState(null)
  const [open, setOpen] = useState(null)

  useEffect(() => {
    api
      .get('/notebook/team')
      .then((res) => setTeam(res.data.auxiliaries ?? []))
      .catch(() => setTeam([]))
  }, [])

  if (!team || team.length === 0) return null
  return (
    <section aria-labelledby="tus-auxiliares" className="bg-surface rounded-card shadow-card-sm px-4 py-3.5 space-y-2">
      <div>
        <h3 id="tus-auxiliares" className="text-[16px] font-semibold text-ink">
          Tus auxiliares · {team.length}
        </h3>
        <p className="text-[13px] text-ink-2">
          Te ayudan con tu libreta y lo que hacen sale con su nombre. No ven tus notas. Para crear, suspender o quitar uno, habla con el
          admin.
        </p>
      </div>
      <ul className="divide-y divide-hairline">
        {team.map((a) => (
          <li key={a.id} className="py-2">
            <button
              type="button"
              aria-expanded={open === a.id}
              onClick={() => setOpen(open === a.id ? null : a.id)}
              className="w-full flex items-center gap-2 text-left min-h-11"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold text-ink truncate">{titleCaseName(a.name)}</span>
                <span className="block text-[13px] text-ink-2">{auxDidText(a)}</span>
              </span>
              <span className={`shrink-0 text-[12px] font-semibold ${a.suspended ? 'text-warn' : 'text-ok'}`}>
                {a.suspended ? 'Suspendido' : 'Activo'}
              </span>
            </button>
            {open === a.id && <AuxAccount aux={a} />}
          </li>
        ))}
      </ul>
    </section>
  )
}

function AuxAccount({ aux }) {
  const [copied, setCopied] = useState(false)
  const text = auxShareText(aux, shareAddress(), { discreet: campaignIsDiscreet() })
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
    <div className="pt-1 pb-2 space-y-2">
      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-card-sm bg-field px-2.5 py-2 min-w-0">
          <dt className="text-[11px] text-ink-2">Usuario</dt>
          <dd className="text-[15px] font-semibold text-ink break-all">{aux.username}</dd>
        </div>
        <div className="rounded-card-sm bg-field px-2.5 py-2 min-w-0">
          <dt className="text-[11px] text-ink-2">Contraseña</dt>
          <dd data-secret className="text-[15px] font-semibold text-ink break-all tracking-wide">
            {aux.password ?? 'Pídele una nueva al admin'}
          </dd>
        </div>
      </dl>
      {aux.suspended ? (
        <p className="text-[13px] text-ink-2">El admin lo suspendió: por ahora no puede entrar.</p>
      ) : (
        aux.password && (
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
