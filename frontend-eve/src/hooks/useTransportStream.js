import { useEffect, useRef } from 'react'
import api from '../api/axios.js'

// Avisos al instante de Transporte (ver docs/adr/0004): una conexión abierta
// con el servidor que trae cada cambio en el momento (eventos del servidor).
// Se abre con fetch y no con EventSource, porque EventSource no deja mandar el
// pase (Authorization). Si se corta, se vuelve a abrir sola; mientras tanto, y
// por si acaso, la pantalla pregunta cada 60 segundos (fallbackMs).
//
// path: '/transport/plan/live/stream' (admin) o '/transport/point/stream' (punto)
// onEvent({ kind, pointId }): cada cambio (no los «ping» de señal de vida)
export default function useTransportStream(path, onEvent, { enabled = true, fallbackMs = 60_000 } = {}) {
  const handler = useRef(onEvent)
  useEffect(() => {
    handler.current = onEvent
  }, [onEvent])

  useEffect(() => {
    if (!enabled) return undefined
    let stopped = false
    let ctrl = null
    let retry = null

    async function open() {
      ctrl = new AbortController()
      try {
        const token = localStorage.getItem('token')
        const res = await fetch(`${api.defaults.baseURL}${path}`, {
          headers: { Accept: 'text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          signal: ctrl.signal,
          cache: 'no-store',
        })
        if (!res.ok || !res.body) throw new Error(String(res.status))
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const parts = buffer.split('\n\n')
          buffer = parts.pop() ?? ''
          for (const part of parts) {
            const data = part
              .split('\n')
              .filter((l) => l.startsWith('data:'))
              .map((l) => l.slice(5).trim())
              .join('')
            if (!data) continue
            try {
              const event = JSON.parse(data)
              if (event?.kind && event.kind !== 'ping') handler.current?.(event)
            } catch {
              // Un aviso que no se entiende se ignora
            }
          }
        }
      } catch {
        // Sin señal o el servidor se reinició: se vuelve a intentar
      }
      if (!stopped) retry = setTimeout(open, 5_000)
    }
    open()

    // Por si la conexión no se puede abrir (o se pierde un aviso), pregunta cada tanto
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') handler.current?.({ kind: 'poll' })
    }, fallbackMs)
    // Al volver a la pantalla, se pone al día
    const onVisible = () => {
      if (document.visibilityState === 'visible') handler.current?.({ kind: 'poll' })
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      stopped = true
      clearTimeout(retry)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      ctrl?.abort()
    }
  }, [path, enabled, fallbackMs])
}
