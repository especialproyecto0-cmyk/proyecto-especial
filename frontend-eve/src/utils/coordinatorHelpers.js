// Los Ayudantes de un coordinador (ver backend coordinator-helpers.service.ts): lo que se dice de
// cada uno en la ventana del admin y en «Tus ayudantes para digitar» del coordinador.
import { isOnline } from './accountStatus.js'
import { agoText } from './coordinatorDigit.js'
import { titleCaseName } from './homeSummary.js'
import { words } from './words.js'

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
// discreet: la campaña está en modo discreto (ver utils/look.js): sin «en EVE»
export function helperShareText(helper, appUrl, discreet = false) {
  const name = titleCaseName(String(helper?.name ?? '').split(',')[0])
  return [
    `Hola${name && !/^Ayudante/.test(name) ? ` ${name.split(' ')[0]}` : ''}, para digitar${discreet ? '' : ' en EVE'} como mi ayudante:`,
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

// El Ayudante con «Foto obligatoria para digitar» (ver backend helperPhotoProblem): las
// fotos las toma el coordinador. first: su primer nombre («Carlos»).
export const coordinatorFirstName = (name) => titleCaseName(String(name ?? '').trim().split(/\s+/)[0] ?? '') || words().coordinator.The

// El aviso de la lista: «A 3 de los líderes de Carlos les falta la foto…»
export function helperLacksPhotosText(count, first) {
  const one = count === 1
  return `A ${n(count)} de los ${words().leader.many} de ${first} ${one ? 'le' : 'les'} falta la foto. Sin foto no se ${one ? 'le' : 'les'} puede digitar: ${first} se la toma desde su celular.`
}

// La línea de «Tus ayudantes para digitar» cerrada: «● 3 en línea · hoy digitaron 64»
export function helpersSummaryText(helpers, now = new Date()) {
  const list = helpers ?? []
  const online = list.filter((h) => !h.suspended && isOnline(h, new Date(now).getTime())).length
  const today = list.reduce((sum, h) => sum + (h.today ?? 0), 0)
  const verb = list.length === 1 ? 'digitó' : 'digitaron'
  return [online ? `● ${n(online)} en línea` : 'Nadie en línea', today ? `hoy ${verb} ${n(today)}` : `hoy no ${list.length === 1 ? 'ha' : 'han'} digitado`].join(' · ')
}
