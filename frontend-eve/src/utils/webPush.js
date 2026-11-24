import api from '../api/axios.js'

// Avisos de Transporte al celular aunque EVE esté cerrada (Web Push; ver
// docs/adr/0004 y sw/sw.js). Cada persona da permiso una vez en su celular. En
// iPhone solo con EVE instalada en la pantalla de inicio (iOS 16.4 o más).

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

// «La clave pública» del servidor viene en base64 de URL: el navegador la quiere en bytes
export function keyBytes(base64) {
  const padded = `${base64}${'='.repeat((4 - (base64.length % 4)) % 4)}`.replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

// 'unsupported' (este navegador no puede), 'off-server' (faltan las claves en
// Railway), 'denied' (dijo que no), 'on' u 'off'
export async function pushState() {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const key = await api
    .get('/transport/push/key')
    .then((r) => r.data)
    .catch(() => null)
  if (!key?.enabled) return 'off-server'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub || Notification.permission !== 'granted') return 'off'
  // Se vuelve a atar a la sesión de quien está adentro (hallazgo n.º 20): el servidor solo le manda mientras la
  // sesión con la que se activó siga abierta; si se venció y la persona volvió a entrar, sigue recibiendo
  api.post('/transport/push/subscribe', sub.toJSON()).catch(() => undefined)
  return 'on'
}

export async function enablePush() {
  const key = (await api.get('/transport/push/key')).data
  if (!key?.enabled) throw new Error('Los avisos al celular todavía no están activos en el servidor')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Para recibir avisos, dale permiso a la app en este celular')
  const reg = await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.publicKey) }))
  await api.post('/transport/push/subscribe', sub.toJSON())
  return 'on'
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) {
    await api.post('/transport/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => undefined)
    await sub.unsubscribe().catch(() => undefined)
  }
  return 'off'
}

// Al salir (hallazgo n.º 20): este equipo deja de recibir los avisos de esa cuenta. Se le dice al servidor con el
// pase de antes (después de salir ya no sirve) y el navegador quita el permiso. Si no hay señal, el navegador igual
// lo quita, y el servidor ya no le manda porque esa sesión quedó cerrada. Nunca tarda más de unos segundos.
export async function forgetPushOnLogout(token) {
  if (!pushSupported()) return
  const work = (async () => {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (!sub) return
    if (token) {
      await api
        .post('/transport/push/unsubscribe', { endpoint: sub.endpoint }, { headers: { Authorization: `Bearer ${token}` } })
        .catch(() => undefined)
    }
    await sub.unsubscribe().catch(() => undefined)
  })().catch(() => undefined)
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 4000))])
}

// Lo que se le dice a la persona en cada caso
export const PUSH_TEXT = {
  unsupported: 'Este navegador no recibe avisos con la app cerrada. En iPhone, instala la app en la pantalla de inicio.',
  'off-server': 'Los avisos con la app cerrada todavía no están activos.',
  denied: 'Este navegador no le dio permiso a la app para avisar. Actívalo en sus ajustes.',
  on: 'Te avisamos aunque tengas la app cerrada.',
  off: 'Actívalo para enterarte aunque tengas la app cerrada o el celular bloqueado.',
}
