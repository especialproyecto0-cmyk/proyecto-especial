import { createPortal } from 'react-dom'

// Super Admin › Integrar: la pantalla mientras se integra. Integrar toda la campaña corre como trabajo del servidor
// (ver backend campaign-ops.service.ts › startIntegration): esta pantalla solo mira cómo va (los pasos, cuánto va) y, al
// terminar, cómo quedó. Se puede cerrar la ventana: sigue en el servidor y al volver se ve aquí. Es todo o nada: si falla,
// no entró nada. IntegratingCover: para «Personas específicas», que espera la respuesta.

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const STEPS = [
  ['backup', (d) => `Respaldo de «${d}», por si hay que volver atrás`],
  ['plan', () => 'Calculando qué entra'],
  ['persons', () => 'Personas'],
  ['structure', () => 'Coordinadores y líderes'],
  ['affiliates', () => 'Afiliados'],
  ['photos', () => 'Fotos (se copian después, solas)'],
]
// inline: un resultado que ya estaba (al volver a la pantalla), como aviso que no tapa nada
function IntegrationProgress({ job, onClose, onRetry, inline = false }) {
  const running = job.state === 'running'
  const percent = job.total > 0 ? Math.round((job.done / job.total) * 100) : null
  const destination = job.destination.name
  const body = (
    <>
      {running ? (
        <>
          <div>
            <p className="text-[12px] font-semibold tracking-wide text-ink-2">INTEGRANDO</p>
            <h2 id="integrando-titulo" className="text-[20px] font-bold text-ink">
              «{job.source.name}» → «{destination}»
            </h2>
          </div>
          <div aria-live="polite">
            <div
              className="h-3 rounded-full bg-hairline overflow-hidden"
              role="progressbar"
              aria-label="Cómo va la integración"
              aria-valuemin={0}
              aria-valuemax={STEPS.length}
              aria-valuenow={job.step}
            >
              <div
                className="h-full bg-accent transition-all duration-700"
                style={{ width: `${Math.round(((Math.max(1, job.step) - 1 + (percent ?? 0) / 100) / STEPS.length) * 100)}%` }}
              />
            </div>
            {percent !== null && (
              <p className="text-[14px] text-ink mt-2">
                <b>{percent} %</b> · {STEPS[job.step - 1]?.[0] === 'affiliates' ? 'afiliados' : 'personas'}: {n(job.done)} de {n(job.total)}
              </p>
            )}
          </div>
          <ol className="space-y-1" aria-label="Pasos">
            {STEPS.map(([id, label], i) => {
              const step = i + 1
              const state = step < job.step ? 'done' : step === job.step ? 'now' : 'next'
              return (
                <li
                  key={id}
                  className={`flex items-center gap-3 rounded-card-sm px-2.5 py-2 text-[15px] ${state === 'now' ? 'bg-accent/10 font-semibold text-ink' : state === 'done' ? 'text-ink' : 'text-ink-2'}`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-[13px] font-bold ${
                      state === 'done'
                        ? 'bg-ok/15 text-ok'
                        : state === 'now'
                          ? 'border-[3px] border-accent border-r-accent/20 animate-spin'
                          : 'border-2 border-hairline'
                    }`}
                  >
                    {state === 'done' ? '✓' : ''}
                  </span>
                  <span className="flex-1">{label(destination)}</span>
                  <span className="sr-only">{state === 'done' ? 'listo' : state === 'now' ? 'en curso' : 'falta'}</span>
                </li>
              )
            })}
          </ol>
          <p className="text-[14px] text-ink bg-accent/10 rounded-card-sm px-3 py-2.5">
            <b>Puedes cerrar esta ventana o irte a otra pestaña:</b> la integración sigue en el servidor. Cuando vuelvas a Integrar, aquí
            verás cómo va o cómo terminó.
          </p>
          <p className="text-[13px] text-ink-2">
            Es todo o nada: si algo falla, no entra nada y «{destination}» queda como estaba. Mientras tanto, nadie más puede integrar en
            esa campaña.
          </p>
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="min-h-11 px-5 rounded-full border border-hairline text-[15px] text-ink">
              Seguir en otra cosa
            </button>
          </div>
        </>
      ) : job.state === 'done' ? (
        <Done job={job} onClose={onClose} />
      ) : (
        <>
          <div className="flex gap-3 items-start">
            <span
              aria-hidden="true"
              className="w-9 h-9 shrink-0 rounded-full bg-bad/10 text-bad flex items-center justify-center font-bold"
            >
              !
            </span>
            <div>
              <h2 id="integrando-titulo" className="text-[18px] font-bold text-ink">
                No se integró: no entró nada
              </h2>
              <p className="text-[13px] text-ink-2">
                {job.state === 'interrupted' ? 'Se cortó porque el servidor se reinició' : 'Algo falló'}
                {STEPS[job.step - 1] ? ` en el paso «${STEPS[job.step - 1][1](destination)}»` : ''}.
              </p>
            </div>
          </div>
          <p className="text-[15px] text-ink">
            «{destination}» quedó exactamente como estaba antes de empezar. No hay nada a medias que arreglar.
          </p>
          <p className="text-[13px] text-ink-2">Puedes intentarlo otra vez ahora. Si vuelve a pasar, avísale a soporte con la hora.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="min-h-11 px-5 rounded-full border border-hairline text-[15px] text-ink">
              Cerrar
            </button>
            {onRetry && (
              <button type="button" onClick={onRetry} className="min-h-11 px-5 rounded-full bg-accent text-white text-[15px] font-semibold">
                Intentar otra vez
              </button>
            )}
          </div>
        </>
      )}
    </>
  )
  if (inline)
    return (
      <section
        aria-labelledby="integrando-titulo"
        className="bg-surface rounded-card shadow-card-sm border border-hairline p-4 sm:p-5 space-y-4"
      >
        {body}
      </section>
    )
  return createPortal(
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-end sm:items-center justify-center sm:p-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="integrando-titulo"
        className="bg-surface w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-card p-5 sm:p-7 space-y-4"
      >
        {body}
      </section>
    </div>,
    document.body,
  )
}

function Done({ job, onClose }) {
  const s = job.summary ?? {}
  const lines = [
    ['Coordinadores nuevos', s.newCoordinators],
    ['Líderes nuevos', s.newLeaders],
    ['Afiliados nuevos', s.newAffiliates],
    ['Ya estaban (se les llenó lo que faltaba)', s.existingPersons],
    ['Quedaron como cruce (ya tenían otro líder)', s.conflicts],
    ['Fotos que se están copiando', s.photos],
  ]
  return (
    <>
      <div className="flex gap-3 items-start">
        <span aria-hidden="true" className="w-9 h-9 shrink-0 rounded-full bg-ok/15 text-ok flex items-center justify-center font-bold">
          ✓
        </span>
        <div>
          <h2 id="integrando-titulo" className="text-[18px] font-bold text-ink">
            Listo: {s.verification ? 'lo aprobado de ' : ''}«{job.source.name}» ya está en «{job.destination.name}»
          </h2>
          {job.startedAt && job.finishedAt && (
            <p className="text-[13px] text-ink-2">
              Terminó a las {new Date(job.finishedAt).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })} · tardó{' '}
              {Math.max(1, Math.round((job.finishedAt - job.startedAt) / 60_000))} min
            </p>
          )}
        </div>
      </div>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-[15px]">
        {lines.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink">{label}</dt>
            <dd className="text-right font-semibold text-ink">{n(value)}</dd>
          </div>
        ))}
      </dl>
      {s.verification && (
        <p className="text-[14px] text-ink bg-field rounded-card-sm px-3 py-2">
          Siguen esperando {n(s.verification.waiting)} aprobados (su líder o coordinador todavía no) y {n(s.verification.notVerified)} que
          no pasan todavía: entran en la próxima integración, cuando los aprueben.
        </p>
      )}
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className="min-h-11 px-6 rounded-full bg-accent text-white text-[15px] font-semibold">
          Entendido
        </button>
      </div>
    </>
  )
}

// «Personas específicas»: tapa la pantalla mientras responde el servidor (no deja tocar nada a medias)
export function IntegratingCover({ source, destination }) {
  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cubre-titulo"
    >
      <div className="bg-surface rounded-card p-6 max-w-md w-full space-y-3 text-center">
        <span aria-hidden="true" className="inline-block w-10 h-10 rounded-full border-4 border-accent border-r-accent/20 animate-spin" />
        <h2 id="cubre-titulo" className="text-[18px] font-bold text-ink">
          Integrando en «{destination}»…
        </h2>
        <p className="text-[14px] text-ink">
          Pasando las personas que escogiste de «{source}». Puede tardar unos minutos: espera aquí a que termine para ver el resultado.
        </p>
        <p className="text-[13px] text-ink-2">Es todo o nada: si algo falla, no entra nada.</p>
      </div>
    </div>,
    document.body,
  )
}

export default IntegrationProgress
