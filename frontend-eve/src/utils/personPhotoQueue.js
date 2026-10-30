// Las fotos de la persona que el coordinador toma sin señal: quedan en ESTE
// equipo (IndexedDB, que sí aguanta fotos; localStorage no) y se suben solas
// cuando vuelve la señal. Se guarda el archivo tal cual: se achica al subirlo,
// así no hace falta nada más estando sin señal. Una por cédula y por usuario
// (owner, ver ownerOf en offlineQueue.js): si toma otra antes de que suba, la
// nueva reemplaza a la anterior.

const DB = 'eve-fotos-sin-senal'
const STORE = 'pendientes'

function open() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('Este navegador no guarda fotos sin señal'))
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

export const photoKey = (owner, cedula) => `${owner}|${cedula}`

// Guarda la foto de esa persona para subirla después
export function keepPersonPhoto(owner, cedula, file, now = new Date()) {
  return run('readwrite', (store) => store.put({ id: photoKey(owner, cedula), owner, cedula, file, at: now.toISOString() }))
}

// Las que tiene guardadas este usuario en este equipo
export async function keptPersonPhotos(owner) {
  const all = (await run('readonly', (store) => store.getAll())) ?? []
  return all.filter((p) => p.owner === owner)
}

export function forgetPersonPhoto(owner, cedula) {
  return run('readwrite', (store) => store.delete(photoKey(owner, cedula)))
}

// Un error de subida que se arregla con señal (y no un «no» del servidor)
export const isNoSignal = (err) => !err?.final && (err?.status === undefined || err.status >= 500)
