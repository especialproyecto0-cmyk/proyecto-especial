import { attemptsWarning, pauseFrom } from './loginPause.js'
import { bogotaDateInput } from './accessDeadline.js'

// Verificación en dos pasos del Super Admin (ver pages/TwoFactorScreens.jsx y
// backend auth/two-factor.service.ts): lo que no depende de la pantalla.

// Lo que escribe: el código de la app son 6 números; uno de respaldo, 8 letras
// y números («K7PM-3QXD», con o sin guion)
export const cleanAppCode = (text) =>
  String(text ?? '')
    .replace(/\D/g, '')
    .slice(0, 6)
export const cleanBackupCode = (text) =>
  String(text ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8)
export const showBackupCode = (clean) => (clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean)
export const isAppCode = (code) => /^\d{6}$/.test(code)
export const isBackupCode = (code) => /^[A-Z0-9]{8}$/.test(code)

// Los códigos de respaldo: el archivo para guardarlos
export function recoveryFileText(codes, username, date = new Date()) {
  return [
    'EVE · Códigos de respaldo del Super Admin',
    `Usuario: ${username}`,
    `Generados: ${date.toLocaleString('es-CO', { timeZone: 'America/Bogota' })}`,
    '',
    'Cada código sirve una sola vez, para entrar cuando no tengas el celular.',
    'Guárdalos fuera del celular. Si generas códigos nuevos, estos dejan de servir.',
    '',
    ...codes.map((code, i) => `${String(i + 1).padStart(2, ' ')}. ${code}`),
    '',
  ].join('\r\n')
}
export const recoveryFileName = (date = new Date()) => `eve-codigos-de-respaldo-${bogotaDateInput(date)}.txt`

// Cuando quedan pocos códigos de respaldo, se avisa
export const LOW_RECOVERY = 3
export const recoveryLow = (left) => Number.isInteger(left) && left <= LOW_RECOVERY
export function recoveryLeftText(left) {
  if (left === 0) return 'Ya no te quedan códigos de respaldo'
  return left === 1 ? 'Te queda 1 código de respaldo' : `Te quedan ${left} códigos de respaldo`
}

// Un código que no pasó: qué decir.
// pause: demasiados intentos (cuenta hacia atrás, ver utils/loginPause.js).
// restart: el pase corto venció (más de 10 minutos): volver a usuario y contraseña.
export function codeError(err) {
  const res = err?.response
  if (!res) return { text: 'Sin señal: para revisar el código necesitas internet. Inténtalo cuando vuelva.' }
  const data = res.data ?? {}
  if (res.status === 429) return { pause: pauseFrom(data.retryAfterSeconds) }
  const text = typeof data.message === 'string' && data.message ? data.message : 'No se pudo revisar el código. Inténtalo de nuevo.'
  if (res.status === 401 && data.attemptsLeft === undefined) return { text, restart: true }
  return { text, warning: attemptsWarning(data.attemptsLeft, data.pauseMinutes) }
}
