import { describe, expect, it, vi } from 'vitest'
import { oneAtATime, withTimeout } from './oneAtATime.js'

// Una promesa que se resuelve cuando uno quiere
const gate = () => {
  let open
  const promise = new Promise((resolve) => (open = resolve))
  return { promise, open }
}

describe('una subida a la vez', () => {
  it('la que piden mientras otra va queda en fila y corre apenas termina (una sola, por muchas que pidan)', async () => {
    const run = oneAtATime()
    const first = gate()
    const calls = []
    const work = vi.fn(async () => {
      calls.push(calls.length + 1)
      if (calls.length === 1) await first.promise
      return calls.length
    })
    const a = run(work)
    const b = run(work)
    const c = run(work)
    expect(b).toBe(c)
    expect(work).toHaveBeenCalledTimes(1)
    first.open()
    expect(await a).toBe(1)
    expect(await b).toBe(2)
    expect(work).toHaveBeenCalledTimes(2)
  })

  it('al volver la señal (restart), corta la que quedó colgada y empieza otra', async () => {
    const run = oneAtATime()
    const signals = []
    const work = vi.fn(
      (signal) =>
        new Promise((resolve, reject) => {
          signals.push(signal)
          // La primera queda colgada hasta que la corten; la segunda sale bien
          if (signals.length === 1) signal.addEventListener('abort', () => reject(new Error('cortada')))
          else resolve('subió')
        }),
    )
    const stuck = run(work)
    const again = run(work, { restart: true })
    await expect(stuck).rejects.toThrow('cortada')
    expect(signals[0].aborted).toBe(true)
    expect(await again).toBe('subió')
    expect(signals[1].aborted).toBe(false)
  })

  it('si no hay ninguna en curso, restart solo empieza una', async () => {
    const run = oneAtATime()
    expect(await run(async () => 'listo', { restart: true })).toBe('listo')
  })
})

describe('un pedido con tiempo máximo', () => {
  it('se corta solo al pasar el tiempo', async () => {
    vi.useFakeTimers()
    const t = withTimeout(undefined, 1000)
    expect(t.signal.aborted).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(t.signal.aborted).toBe(true)
    vi.useRealTimers()
  })

  it('se corta si cortan la vuelta, y no se corta después de terminar', async () => {
    const outer = new AbortController()
    const t = withTimeout(outer.signal, 60_000)
    outer.abort()
    expect(t.signal.aborted).toBe(true)
    const outer2 = new AbortController()
    const t2 = withTimeout(outer2.signal, 60_000)
    t2.done()
    outer2.abort()
    expect(t2.signal.aborted).toBe(false)
  })
})
