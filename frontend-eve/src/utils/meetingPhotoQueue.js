// Las fotos de una reunión de «Mi libreta» tomadas sin señal: quedan en ESTE
// equipo (IndexedDB, que sí aguanta fotos; localStorage no), ya achicadas (la
// foto ~400 KB y su miniatura ~40 KB, ver preparePhoto en photoUpload.js), y se
// suben solas cuando vuelve la señal o al abrir EVE. Cada una con su id: si se
// manda dos veces no pasa nada, porque se borra de aquí apenas sube.

const DB = 'eve-libreta-fotos'
const STORE = 'pendientes'

function open() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('Este equipo no puede guardar fotos sin señal'))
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

const newId = (owner, meetingId, now) => `${owner}|${meetingId}|${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`

// Guarda la foto ya achicada para subirla después; devuelve su id
export async function keepMeetingPhoto(owner, meetingId, { photo, thumb }, now = new Date()) {
  const id = newId(owner, meetingId, now)
  await run('readwrite', (store) => store.put({ id, owner, meetingId, photo, thumb, at: now.toISOString() }))
  return id
}

// Las que tiene guardadas este usuario en este equipo (de una reunión, o todas)
export async function keptMeetingPhotos(owner, meetingId = null) {
  const all = (await run('readonly', (store) => store.getAll())) ?? []
  return all.filter((p) => p.owner === owner && (meetingId === null || p.meetingId === meetingId)).sort((a, b) => a.at.localeCompare(b.at))
}

export function forgetMeetingPhoto(id) {
  return run('readwrite', (store) => store.delete(id))
}
