// La copia de EVE en este equipo, para que abra aunque no haya internet (ver
// vite.config.js › appCopy y src/utils/appCopy.js). Guarda SOLO los archivos
// de la app (las pantallas), nunca lo que responde el servidor: los datos de
// las personas no pasan por aquí.
// - Abrir EVE: primero el servidor (con señal, siempre la versión más nueva);
//   si no hay señal o no responde en 5 s, la copia.
// - Los archivos de la app (/assets/…, con nombre único por versión): de la
//   copia; si no está, del servidor, y queda guardado.
// - Cada versión publicada trae su lista (la pone el build en COPY);
//   al activarse, borra las copias de versiones viejas.
const COPY = self.__EVE_COPY__
const CACHE = `eve-app-${COPY.version}`
const FILES = new Set(COPY.files)
const OPEN_TIMEOUT_MS = 5000

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(COPY.files.map((file) => new Request(file, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('eve-app-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

async function openApp(request) {
  try {
    return await withTimeout(fetch(request), OPEN_TIMEOUT_MS)
  } catch {
    return (await caches.match('/index.html')) ?? Response.error()
  }
}

async function appFile(request) {
  // ignoreVary: si el servidor responde «Vary: Origin», el navegador pide los
  // módulos con Origin y la copia no los reconocería (cada archivo tiene un
  // nombre único por versión: no hay nada que distinguir)
  const copy = await caches.match(request, { ignoreVary: true })
  if (copy) return copy
  const response = await fetch(request)
  // Si ya se activó una versión más nueva, esta copia se borró: no se vuelve a crear
  if (response.ok && response.type === 'basic' && (await caches.has(CACHE))) {
    const cache = await caches.open(CACHE)
    await cache.put(request, response.clone())
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  // El servidor de datos (otro dominio) y /version.json: siempre directo, nunca se guardan
  if (url.origin !== self.location.origin) return
  if (request.mode === 'navigate') {
    event.respondWith(openApp(request))
    return
  }
  if (url.pathname.startsWith('/assets/') || FILES.has(url.pathname)) event.respondWith(appFile(request))
})

// Avisos de Transporte con EVE cerrada o el celular bloqueado (Web Push; ver
// docs/adr/0004): un punto que pide carros (al admin) o la respuesta del admin
// (al punto). Tocar el aviso abre EVE (o la trae al frente si ya estaba abierta).
self.addEventListener('push', (event) => {
  let data
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: 'Aviso', body: event.data ? event.data.text() : '' }
  }
  // El ícono lo manda el servidor: con el modo discreto, el que escogió el
  // Super Admin (una dirección completa del servidor) o el sin letras (ver
  // docs/adr/0011 y 0015); si no, el de siempre
  const icon =
    typeof data.icon === 'string' && (/^\/[^/]/.test(data.icon) || /^https?:\/\/[^/]+\//.test(data.icon)) ? data.icon : '/icon-192.png'
  event.waitUntil(
    self.registration.showNotification(data.title || 'Aviso', {
      body: data.body || '',
      tag: data.tag || 'eve',
      renotify: true,
      icon,
      badge: icon,
      data: { url: data.url || '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin)
      if (open) return open.focus()
      return self.clients.openWindow(url)
    }),
  )
})
