import api from '../api/axios.js'
import { sendPrepared } from './photoUpload.js'
import { isUnreachable, mustBeSignedIn } from './offlineQueue.js'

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

// Que no se suban dos veces a la vez (dos pestañas o dos clics)
let flushing = null

// Sube lo pendiente, en orden. Devuelve { sent, left, failed: [{ op, message }] }.
// Sin señal se detiene y deja lo demás para después; si el servidor rechaza una
// (ej. el líder ya no está), se quita de la fila y se avisa.
export function flushOps(owner) {
  if (flushing) return flushing
  flushing = (async () => {
    let sent = 0
    const failed = []
    const ops = await pendingOps(owner).catch(() => [])
    for (const op of ops) {
      try {
        // Antes de cada pedido: que siga adentro quien lo guardó (si no, queda para cuando vuelva; ver signedInAs)
        mustBeSignedIn(owner, asPoint)
        // Ya llegó al servidor (quedó pendiente la foto): no se manda otra vez
        if (!op.sent) {
          if (op.kind === 'undo') await api.delete(op.path)
          else await api.post(op.path, op.body)
          // Mientras sube la foto ya está en el servidor: se marca para no contarlo dos veces en pantalla
          if (op.photo) await keepOp({ ...op, sent: true })
        }
        if (op.photo) {
          mustBeSignedIn(owner, asPoint)
          const ticket = (await api.get(`/transport/point/deliveries/${op.id}/photo-ticket`)).data
          await sendPrepared(ticket, op.photo)
          mustBeSignedIn(owner, asPoint)
          await api.post(`/transport/point/deliveries/${op.id}/photo`, { photoPath: ticket.key })
        }
        await forget(op.id)
        sent++
      } catch (err) {
        if (isUnreachable(err) || !err.response || err.response.status >= 500 || err.response.status === 401) break
        failed.push({ op, message: err.response?.data?.message || 'No se pudo guardar' })
        await forget(op.id)
      }
    }
    const left = (await pendingOps(owner).catch(() => [])).length
    return { sent, left, failed }
  })().finally(() => {
    flushing = null
  })
  return flushing
}

// «Corregir» algo que todavía no subió: se quita de la fila y listo
export const dropOp = (id) => forget(id)
