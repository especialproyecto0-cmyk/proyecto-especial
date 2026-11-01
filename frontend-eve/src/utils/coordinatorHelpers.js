// Los Ayudantes de un coordinador (ver backend coordinator-helpers.service.ts): lo que se dice de
// cada uno en la ventana del admin y en «Tus ayudantes para digitar» del coordinador.
import { isOnline } from './accountStatus.js'
import { agoText } from './coordinatorDigit.js'
import { titleCaseName } from './homeSummary.js'

const n = (value) => (value ?? 0).toLocaleString('es-CO')

// «● En línea» · «Entró hace 2 h» · «Todavía no ha entrado» · «Suspendido»
export function helperStatus(helper, now = new Date()) {
  if (helper?.suspended) return { tone: 'muted', text: 'Suspendido' }
  if (isOnline(helper, new Date(now).getTime())) return { tone: 'online', text: '● En línea' }
  if (helper?.lastSeenAt) return { tone: 'muted', text: `Entró ${agoText(helper.lastSeenAt, now)}` }
  return { tone: 'muted', text: 'Todavía no ha entrado' }
}

// «Hoy digitó 24 · en total 130» · «Todavía no ha digitado»
export function helperCountsText(helper) {
  if (!helper?.total) return 'Todavía no ha digitado'
  return `Hoy digitó ${n(helper.today)} · en total ${n(helper.total)}`
}

// Lo que se copia o se manda por WhatsApp para que el ayudante entre
export function helperShareText(helper, appUrl) {
  const name = titleCaseName(String(helper?.name ?? '').split(',')[0])
  return [
    `Hola${name && !/^Ayudante/.test(name) ? ` ${name.split(' ')[0]}` : ''}, para digitar en EVE como mi ayudante:`,
    `Entra a ${appUrl}`,
    `Usuario: ${helper?.username ?? ''}`,
    `Contraseña: ${helper?.password ?? ''}`,
  ].join('\n')
}

export const whatsappLink = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`

// Corto, para las listas: «María Pérez» o «Ayudante 2» (como helperShortName del servidor)
export function helperShortName(label) {
  const name = String(label ?? '').trim()
  if (name.includes(',')) return titleCaseName(name.split(',')[0])
  return titleCaseName(name.replace(/ DE .*$/i, ''))
}
