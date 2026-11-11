import { timeText } from './accessDeadline.js'
import { takenText } from './affiliateSearch.js'

// «Dónde tienes tu sesión abierta» (ver backend auth/login-sessions.service.ts):
// el admin, el supervisor y el visor lo ven abajo en el menú; el Super Admin, en
// Seguridad. Los roles de campo no lo tienen.

export const SESSION_ROLES = ['admin', 'supervisor', 'viewer']

// El Super Admin dando soporte entra como el admin: no ve sus sesiones
export const showsSessions = (user) => SESSION_ROLES.includes(user?.role) && !user?.impersonatedBy

// La app instalada en el equipo (no una pestaña del navegador)
export function installedApp() {
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches === true || window.navigator?.standalone === true
  } catch {
    return false
  }
}

// "Computador con Windows", "Celular Android · app de EVE", "iPhone"
export function deviceTitle(s) {
  const os = s?.os
  const base =
    s?.device === 'phone'
      ? os === 'iPhone'
        ? 'iPhone'
        : `Celular${os ? ` ${os}` : ''}`
      : s?.device === 'tablet'
        ? os === 'iPad'
          ? 'iPad'
          : `Tableta${os ? ` ${os}` : ''}`
        : `Computador${os ? ` con ${os}` : ''}`
  return s?.app ? `${base} · la app instalada` : base
}

// Para las frases: "el celular Android", "el computador con Edge", "el iPhone"
export function deviceShort(s) {
  if (s?.device === 'phone') return s.os === 'iPhone' ? 'el iPhone' : `el celular${s.os ? ` ${s.os}` : ''}`
  if (s?.device === 'tablet') return s.os === 'iPad' ? 'el iPad' : `la tableta${s.os ? ` ${s.os}` : ''}`
  return s?.browser ? `el computador con ${s.browser}` : `el computador${s?.os ? ` con ${s.os}` : ''}`
}

// "este computador", "este celular", "esta tableta"
export const thisDevice = (s) => (s?.device === 'phone' ? 'este celular' : s?.device === 'tablet' ? 'esta tableta' : 'este computador')

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)

// "5:13 a. m." sin partirse en dos líneas (en el celular quedaba "a." arriba y "m." abajo)
const keepTime = (text) => text.replace(/(\d) ([ap])\. m\./g, '$1\u00a0$2.\u00a0m.')

// "Chrome · entraste hoy a las 7:42 a. m." (en la app, sin el navegador)
export function enteredText(s, now = new Date()) {
  const entered = `entraste ${takenText(s.createdAt, now)}`
  return keepTime(s.browser && !s.app ? `${s.browser} · ${entered}` : capital(entered))
}

// La de este equipo: hasta cuándo dura. Las otras: cuándo se usaron.
export function usedText(s, now = new Date()) {
  if (s.current) return keepTime(`Abierta ahora · se cierra sola a las ${timeText(s.expiresAt)}`)
  const minutes = Math.floor((new Date(now) - new Date(s.lastSeenAt)) / 60_000)
  if (minutes < 2) return 'La usaste hace un momento'
  if (minutes < 60) return `La usaste hace ${minutes} minutos`
  return keepTime(`La usaste por última vez ${takenText(s.lastSeenAt, now).replace(/^hoy /, '')}`)
}

// El botón del menú
export function countLabel(total) {
  if (!total) return 'Dónde está abierta tu sesión'
  return total === 1 ? 'Abierta solo en este equipo' : `Abierta en ${total} equipos`
}

export const othersLabel = (n) => (n === 1 ? 'Cerrar la otra' : `Cerrar las otras ${n}`)

// La pregunta antes de «Cerrar las otras» (ventana de la app)
export function closeOthersQuestion(others, total = others.length) {
  const n = Math.max(total, others.length)
  const names = others.map(deviceShort)
  const where =
    n === 1
      ? `En ${names[0]}`
      : n <= 3 && names.length === n
        ? `En ${names.slice(0, -1).join(', ')} y en ${names[names.length - 1]}`
        : 'En esos equipos'
  return {
    title: n === 1 ? '¿Cerrar tu sesión en el otro equipo?' : `¿Cerrar tu sesión en los otros ${n} equipos?`,
    message: `${where}, la app te va a pedir tu usuario y contraseña otra vez. Este equipo sigue abierto.`,
    confirmLabel: n === 1 ? 'Cerrarla' : `Cerrar las ${n}`,
  }
}

// ¿No reconoce un equipo? Qué hacer, según quién es
export function unknownDeviceTip(role) {
  if (role === 'admin') return 'Ciérralo y cambia tu contraseña en Credenciales: puede que alguien más la tenga.'
  if (role === 'superadmin') return 'Ciérralo y cambia tu contraseña en Railway (SUPERADMIN_PASSWORD): puede que alguien más la tenga.'
  return 'Ciérralo y pídele al admin una contraseña nueva: puede que alguien más tenga la tuya.'
}

// here: este equipo está en la lista (no lo está si entró antes de que la app anotara los equipos)
export function subtitleText(total, here = true) {
  const where = here
    ? total === 1
      ? 'Solo en este equipo'
      : `En ${total} equipos`
    : total === 0
      ? 'Ninguno en la lista'
      : `${total} ${total === 1 ? 'equipo' : 'equipos'} en la lista`
  return `${where}. Cada uno se cierra solo 8 horas después de entrar.`
}

// Los primeros días: entró antes de esta función y su pase no dice cuál es su sesión
export const NOT_LISTED_HERE =
  'Este equipo no sale en la lista porque entraste antes de que la app anotara los equipos. Si sales y vuelves a entrar, aparece.'
