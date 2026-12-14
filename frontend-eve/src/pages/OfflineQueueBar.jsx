import { useState } from 'react'
import Sheet from './Sheet.jsx'
import { pendingText, resultsSummary } from '../utils/offlineQueue.js'
import { sessionExpired } from '../utils/offlineData.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { words } from '../utils/words.js'

// Lo digitado sin señal en la pantalla del Digitador (ver useOfflineQueue):
// el aviso de arriba, la cajita en la barra (siempre a la vista, también en
// el celular con el formulario largo) y «Revisar» con lo que pasó con cada uno.

const n = (value) => Number(value ?? 0).toLocaleString('es-CO')
const STEP = 100

const STATUS = {
  saved: ['Entró', 'bg-ok/10 text-ink border-ok/40'],
  same: ['Ya estaba', 'bg-field text-ink-2 border-hairline'],
  cross: ['Cruce anotado', 'bg-amber-50 text-amber-800 border-amber-300'],
  error: ['No entró', 'bg-bad/10 text-bad border-bad/40'],
}
// Con las palabras neutras, «Promotores de» (punto 94, utils/words.js)
const kindLabel = (kind) => ({ affiliate: 'Planilla de', leader: `${words().leader.Many} de`, coordinator: 'Grupo' })[kind] ?? ''

const expired = () => {
  try {
    return sessionExpired(localStorage.getItem('token') ?? '')
  } catch {
    return false
  }
}

// Qué decir según cómo va: sin señal (aunque esté reintentando: hasta que
// algo entre), subiendo, por subir o ya subido
function stateOf(queue) {
  const errors = queue.results.filter((r) => r.status === 'error').length
  if (queue.stopped === 'session')
    return {
      tone: 'bad',
      pill: `${n(queue.pending.length)} por subir`,
      title: 'Tu sesión terminó',
      text: `Vuelve a entrar con tu usuario en este equipo para subir los ${pendingText(queue.pending.length)}.`,
    }
  if (queue.stopped === 'storage')
    return {
      tone: 'bad',
      pill: 'Sin espacio',
      title: 'Este equipo se quedó sin espacio para guardar',
      text: 'Lo guardado no se pierde. Libera espacio en el navegador o espera a que se suba.',
    }
  if (queue.offline) {
    return {
      tone: 'warn',
      pill: queue.pending.length ? `Sin señal · ${n(queue.pending.length)}` : 'Sin señal',
      title: 'Sin señal: sigue digitando',
      text: [
        'Lo que guardes queda en este equipo y se sube solo cuando vuelva.',
        queue.pending.length ? `Van ${pendingText(queue.pending.length)}.` : '',
        expired() ? 'Tu sesión ya venció: sigue digitando; cuando vuelva la señal te pedirá tu contraseña y ahí se sube.' : '',
      ]
        .filter(Boolean)
        .join(' '),
      upload: queue.pending.length > 0,
    }
  }
  if (queue.progress) {
    const { done, total } = queue.progress
    return {
      tone: 'accent',
      pill: `Subiendo ${n(done + 1)}/${n(total)}`,
      title: `Subiendo lo guardado sin señal: ${n(done + 1)} de ${n(total)}…`,
      text: 'Puedes seguir digitando.',
      bar: done / total,
    }
  }
  if (queue.pending.length)
    return {
      tone: 'warn',
      pill: `${n(queue.pending.length)} por subir`,
      title: `${pendingText(queue.pending.length)}, por subir`,
      text: 'Se suben solos en un momento.',
      upload: true,
    }
  if (queue.results.length) {
    return {
      tone: errors ? 'bad' : 'ok',
      pill: errors ? `${n(errors)} no ${errors === 1 ? 'entró' : 'entraron'}` : null,
      title: 'Ya se subió lo guardado sin señal',
      text: resultsSummary(queue.results),
      done: true,
    }
  }
  return null
}

const TONES = {
  warn: 'border-amber-300 bg-amber-50',
  accent: 'border-accent/30 bg-purple-50',
  ok: 'border-ok/40 bg-ok/10',
  bad: 'border-bad/40 bg-bad/10',
}
const PILLS = {
  warn: 'bg-amber-100 text-amber-900 border-amber-300',
  accent: 'bg-purple-50 text-purple-700 border-purple-200',
  ok: 'bg-ok/10 text-ink border-ok/40',
  bad: 'bg-bad/10 text-bad border-bad/40',
}

// En la barra de arriba: corto, y abre «Revisar»
export function OfflinePill({ queue, onOpen }) {
  const state = stateOf(queue)
  if (!state?.pill) return null
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`shrink-0 h-8 px-2.5 rounded-full border text-[12px] font-semibold whitespace-nowrap ${PILLS[state.tone]}`}
    >
      {state.pill}
    </button>
  )
}

// El aviso arriba de todo
export function OfflineBanner({ queue, onOpen }) {
  const state = stateOf(queue)
  if (!state) return null
  return (
    <section role="status" aria-label="Guardado sin señal" className={`rounded-card border px-4 py-3 ${TONES[state.tone]}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex-1 min-w-[14rem]">
          <p className="text-[15px] font-semibold text-ink">{state.title}</p>
          <p className="text-[13px] text-ink-2 mt-0.5">{state.text}</p>
        </div>
        <div className="flex gap-2">
          {state.upload && (
            <button
              type="button"
              onClick={queue.sync}
              className={`h-10 px-4 rounded-full text-[14px] font-medium ${queue.offline ? 'bg-surface border border-hairline text-ink hover:bg-field' : 'bg-accent text-white hover:bg-accent-hover'}`}
            >
              Subir ahora
            </button>
          )}
          <button
            type="button"
            onClick={onOpen}
            className="h-10 px-4 rounded-full bg-surface border border-hairline text-[14px] font-medium text-ink hover:bg-field"
          >
            Revisar
          </button>
          {state.done && !queue.results.some((r) => r.status === 'error') && (
            <button
              type="button"
              onClick={queue.clearDone}
              className="h-10 px-4 rounded-full text-[14px] font-medium text-ink-2 hover:bg-field"
            >
              Listo
            </button>
          )}
        </div>
      </div>
      {state.bar != null && (
        <div aria-hidden="true" className="h-1.5 rounded-full bg-white/70 overflow-hidden mt-2">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.round(state.bar * 100)}%` }} />
        </div>
      )}
    </section>
  )
}

// «Revisar»: lo que está por subir y lo que pasó con lo subido
export function OfflineReview({ queue, onClose }) {
  const [shown, setShown] = useState(STEP)
  const { pending, results } = queue
  const errors = results.filter((r) => r.status === 'error')
  const others = results.filter((r) => r.status !== 'error')
  return (
    <Sheet title="Guardado sin señal" subtitle="En este equipo, en este navegador. Se sube solo cuando hay señal." onClose={onClose} wide>
      {pending.length > 0 && (
        <Group title={`Por subir · ${n(pending.length)}`}>
          {pending.slice(0, shown).map((p) => (
            <Item key={p.id} item={p} tag={['por subir', 'bg-amber-50 text-amber-800 border-amber-300']} />
          ))}
          {pending.length > shown && <More count={pending.length - shown} onClick={() => setShown((s) => s + STEP)} />}
          {!queue.progress && (
            <li className="pt-3">
              <button
                type="button"
                onClick={queue.sync}
                className="w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover"
              >
                Subir ahora
              </button>
            </li>
          )}
        </Group>
      )}
      {errors.length > 0 && (
        <Group
          title={`No entraron · ${n(errors.length)}`}
          note={`Revisa por qué. Si ya se arregló (ej. te volvieron a asignar ${words().leader.the}), dale «Reintentar».`}
        >
          {errors.map((r) => (
            <Item key={r.id} item={r} tag={STATUS.error} message={r.message}>
              <div className="flex gap-2 mt-1.5">
                <button
                  type="button"
                  onClick={() => queue.retry(r.id)}
                  className="h-9 px-3 rounded-full bg-field text-[13px] font-medium text-ink hover:bg-hairline"
                >
                  Reintentar
                </button>
                <button
                  type="button"
                  onClick={() => queue.drop(r.id)}
                  className="h-9 px-3 rounded-full text-[13px] font-medium text-bad hover:bg-field"
                >
                  Descartar
                </button>
              </div>
            </Item>
          ))}
        </Group>
      )}
      {others.length > 0 && (
        <Group title={`Ya se subieron · ${n(others.length)}`} note={resultsSummary(others)}>
          {others.slice(0, shown).map((r) => (
            <Item key={r.id} item={r} tag={STATUS[r.status]} message={r.message} />
          ))}
          {others.length > shown && <More count={others.length - shown} onClick={() => setShown((s) => s + STEP)} />}
          <li className="pt-3">
            <button
              type="button"
              onClick={queue.clearDone}
              className="w-full h-11 rounded-full bg-field text-[15px] font-medium text-ink hover:bg-hairline"
            >
              Listo, borrar esta lista
            </button>
          </li>
        </Group>
      )}
      {pending.length === 0 && results.length === 0 && (
        <p className="text-[14px] text-ink-2 py-4">Nada guardado sin señal en este equipo.</p>
      )}
    </Sheet>
  )
}

function Group({ title, note, children }) {
  return (
    <div className="mt-4 first:mt-2">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">{title}</p>
      {note && <p className="text-[12px] text-ink-2 mt-0.5">{note}</p>}
      <ul className="mt-1 divide-y divide-hairline">{children}</ul>
    </div>
  )
}

function Item({ item, tag, message, children }) {
  const [label, tone] = tag
  return (
    <li className="py-2.5">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-medium text-ink break-words">{titleCaseName(item.name) || '—'}</p>
          <p className="text-[12px] text-ink-2">
            CC {item.cedula}
            {item.parentName ? ` · ${kindLabel(item.kind)} ${titleCaseName(item.parentName)}` : ''}
          </p>
          {message && <p className="text-[12px] text-ink mt-0.5">{message}</p>}
        </div>
        <span className={`shrink-0 text-[12px] font-semibold rounded-full border px-2.5 py-1 ${tone}`}>{label}</span>
      </div>
      {children}
    </li>
  )
}

function More({ count, onClick }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="w-full h-10 text-[13px] font-medium text-accent">
        Ver más ({n(count)})
      </button>
    </li>
  )
}
