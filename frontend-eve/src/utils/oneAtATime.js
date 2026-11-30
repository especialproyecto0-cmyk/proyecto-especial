// Una subida a la vez (la fila sin señal del punto de transporte). Si piden otra mientras una va, queda en fila y corre
// apenas termine (una sola, por muchas que pidan). restart: cortar la que va, que puede estar colgada porque la señal
// se fue en medio, y empezar otra apenas se suelte (al volver la señal). Cada vuelta recibe su señal para cortar.
export function oneAtATime() {
  let running = null
  let controller = null
  let queued = null

  return function run(work, { restart = false } = {}) {
    if (running) {
      if (restart) controller?.abort()
      queued ??= running
        .catch(() => undefined)
        .then(() => {
          queued = null
          return run(work)
        })
      return queued
    }
    controller = new AbortController()
    const signal = controller.signal
    // Empieza en el momento (no en la próxima vuelta del navegador)
    running = (async () => work(signal))().finally(() => {
      running = null
      controller = null
    })
    return running
  }
}

// Un pedido que no puede quedar colgado para siempre: se corta a los ms, o antes si cortan la vuelta (signal)
export function withTimeout(signal, ms) {
  const controller = new AbortController()
  const stop = () => controller.abort()
  const timer = setTimeout(stop, ms)
  if (signal?.aborted) stop()
  else signal?.addEventListener('abort', stop, { once: true })
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    },
  }
}
