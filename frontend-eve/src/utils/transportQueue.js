import api from '../api/axios.js'
import { sendPrepared } from './photoUpload.js'
import { isUnreachable, mustBeSignedIn } from './offlineQueue.js'
import { oneAtATime, withTimeout } from './oneAtATime.js'

// Aquí el dueño es el usuario del punto (ver keepOp)
const asPoint = (user) => user?.username ?? ''

// Lo que anota el punto de transporte, en fila en ESTE celular (IndexedDB, que
// aguanta fotos; localStorage no) hasta que el servidor lo recibe: entregas
// (con su foto ya achicada), carros que llegan sin líder, pedidos de carros,
// «Ya se solucionó» y «Corregir». Todo pasa por aquí, con o sin señal: se
// guarda primero en el celular y se sube en orden. Cada cosa lleva su id
// (clientId): si se manda dos veces, el servidor no la guarda dos veces.

const DB = 'eve-transporte'
const STORE = 'pendientes'

function open() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('Este celular no puede guardar sin señal'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run(mode, work) {
  const db = await open()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const out = work(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(out?.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

// op: { id (clientId), owner (usuario del punto), kind, path, body, photo?: { photo, thumb } }
export function keepOp(op) {
  return run('readwrite', (store) => store.put({ ...op, at: op.at ?? new Date().toISOString() }))
}

export async function pendingOps(owner) {
  const all = (await run('readonly', (store) => store.getAll())) ?? []
  return all.filter((o) => o.owner === owner).sort((a, b) => a.at.localeCompare(b.at))
}

const forget = (id) => run('readwrite', (store) => store.delete(id))

// Que no se suban dos veces a la vez (dos pestañas o dos clics). Si la señal se va en medio de una subida, esa puede
// quedar colgada: al volver la señal se corta y empieza otra (restart), y cada pedido tiene su tiempo máximo.
const turn = oneAtATime()
const API_MS = 30_000
const PHOTO_MS = 120_000

// Un pedido al servidor o a Amazon que se corta solo si se demora de más o si cortan la vuelta
async function within(signal, ms, send) {
  const t = withTimeout(signal, ms)
  try {
    return await send(t.signal)
  } finally {
    t.done()
  }
}

// Sube lo pendiente, en orden. Devuelve { sent, left, failed: [{ op, message }] }.
// Sin señal se detiene y deja lo demás para después; si el servidor rechaza una
// (ej. el líder ya no está), se quita de la fila y se avisa. Todo se puede mandar
// otra vez sin duplicarse (cada cosa lleva su id).
// restart: al volver la señal, cortar la subida que quedó colgada y empezar otra.
export function flushOps(owner, { restart = false } = {}) {
  return turn(
    async (signal) => {
      let sent = 0
      const failed = []
      const ops = await pendingOps(owner).catch(() => [])
      for (const op of ops) {
        if (signal.aborted) break
        try {
          // Antes de cada pedido: que siga adentro quien lo guardó (si no, queda para cuando vuelva; ver signedInAs)
          mustBeSignedIn(owner, asPoint)
          // Ya llegó al servidor (quedó pendiente la foto): no se manda otra vez
          if (!op.sent) {
            if (op.kind === 'undo') await within(signal, API_MS, (s) => api.delete(op.path, { signal: s }))
            else await within(signal, API_MS, (s) => api.post(op.path, op.body, { signal: s }))
            // Mientras sube la foto ya está en el servidor: se marca para no contarlo dos veces en pantalla
            if (op.photo) await keepOp({ ...op, sent: true })
          }
          if (op.photo) {
            mustBeSignedIn(owner, asPoint)
            const ticket = (
              await within(signal, API_MS, (s) => api.get(`/transport/point/deliveries/${op.id}/photo-ticket`, { signal: s }))
            ).data
            await within(signal, PHOTO_MS, (s) => sendPrepared(ticket, op.photo, { signal: s }))
            mustBeSignedIn(owner, asPoint)
            await within(signal, API_MS, (s) =>
              api.post(`/transport/point/deliveries/${op.id}/photo`, { photoPath: ticket.key }, { signal: s }),
            )
          }
          await forget(op.id)
          sent++
        } catch (err) {
          // Sin señal, cortado o demorado: queda para la próxima vuelta
          if (isUnreachable(err) || !err.response || err.response.status >= 500 || err.response.status === 401) break
          failed.push({ op, message: err.response?.data?.message || 'No se pudo guardar' })
          await forget(op.id)
        }
      }
      const left = (await pendingOps(owner).catch(() => [])).length
      return { sent, left, failed }
    },
    { restart },
  )
}

// «Corregir» algo que todavía no subió: se quita de la fila y listo
export const dropOp = (id) => forget(id)
