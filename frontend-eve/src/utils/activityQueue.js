import api from '../api/axios.js'
import { sendPrepared } from './photoUpload.js'
import { isUnreachable, mustBeSignedIn } from './offlineQueue.js'

// Las entregas de «Actividades» (punto 64) en fila en ESTE celular (IndexedDB, que aguanta
// fotos; localStorage no) hasta que el servidor las recibe, como lo del punto de transporte (ver
// transportQueue.js). Todo pasa por aquí, con o sin señal: se guarda primero en el celular y se
// sube en orden. Cada una lleva su id (el «mark»): si se manda dos veces, el servidor no la guarda
// dos veces, y la foto va siempre al mismo camino.
//
// op: { id, owner, kind: 'deliver' | 'correct', activityId, leaderCedula, leaderName,
//       deliveryId (al corregir), note, noteChanged, at, photo?: { photo, thumb }, failed?: el porqué no entró }
// Una que el servidor rechazó (ej. la actividad ya se cerró) queda marcada con el porqué, sin la foto, hasta que
// la persona toca «Entendido»: así el aviso no se pierde aunque cierre la app o se acabe la actividad.

const DB = 'eve-actividades'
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

export function keepActivityOp(op) {
  return run('readwrite', (store) => store.put({ ...op, at: op.at ?? new Date().toISOString() }))
}

export async function pendingActivityOps(owner) {
  const all = (await run('readonly', (store) => store.getAll())) ?? []
  return all.filter((o) => o.owner === owner).sort((a, b) => a.at.localeCompare(b.at))
}

export const dropActivityOp = (id) => run('readwrite', (store) => store.delete(id))

// «Entendido»: se olvidan las que no entraron
export async function dismissFailedOps(owner) {
  for (const op of await pendingActivityOps(owner)) if (op.failed) await dropActivityOp(op.id)
}

// Lo que el servidor contestó: ¿se deja en la fila para después (sin señal, el servidor caído o
// la sesión vencida) o ya no va a entrar nunca (lo rechazó: queda marcada con el porqué y se avisa)?
export const keepForLater = (err) => isUnreachable(err) || !err?.response || err.response.status >= 500 || err.response.status === 401

// Que no se suban dos veces a la vez (dos pestañas o dos clics)
let flushing = null

// Sube lo pendiente, en orden. Devuelve { sent, left, failed: [{ op, message }] }.
export function flushActivityOps(owner) {
  if (flushing) return flushing
  flushing = (async () => {
    let sent = 0
    const failed = []
    const ops = await pendingActivityOps(owner).catch(() => [])
    for (const op of ops) {
      if (op.failed) continue
      try {
        // Antes de cada pedido: que siga adentro quien lo guardó (si no, queda para cuando vuelva; ver signedInAs)
        mustBeSignedIn(owner)
        let photoPath
        if (op.photo) {
          const ticket = (
            await api.get(`/activities/mine/${op.activityId}/photo-ticket`, { params: { leader: op.leaderCedula, mark: op.id } })
          ).data
          await sendPrepared(ticket, op.photo)
          photoPath = ticket.key
          mustBeSignedIn(owner)
        }
        if (op.kind === 'correct') {
          await api.patch(`/activities/mine/deliveries/${op.deliveryId}`, {
            ...(photoPath ? { photoPath } : {}),
            ...(op.noteChanged ? { note: op.note ?? '' } : {}),
          })
        } else {
          await api.post(`/activities/mine/${op.activityId}/deliveries`, {
            clientId: op.id,
            leaderCedula: op.leaderCedula,
            photoPath,
            note: op.note ?? '',
            at: op.at,
          })
        }
        await dropActivityOp(op.id)
        sent++
      } catch (err) {
        if (keepForLater(err)) break
        const message = err.response?.data?.message || 'No se pudo guardar'
        failed.push({ op, message })
        await keepActivityOp({ ...op, photo: null, failed: message })
      }
    }
    const left = (await pendingActivityOps(owner).catch(() => [])).filter((o) => !o.failed).length
    return { sent, left, failed }
  })().finally(() => {
    flushing = null
  })
  return flushing
}
