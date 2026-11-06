import api from '../api/axios.js'
import { ALERT_SHORT, CAMPAIGN_REJECT_OPTIONS, CAMPAIGN_RETURN_LABELS, CAMPAIGN_RETURN_OPTIONS, groupAlerts } from './campaignVerify.js'
import { REJECT_OPTIONS, RETURN_OPTIONS } from './coordinatorDigit.js'
import { ALERT_KIND_LABELS } from './coordinatorAlerts.js'
import { flaggedCells } from './verifyQueue.js'

// La «Tabla» de verificar (pages/CampaignWorkTable.jsx) y «Ver los N» (pages/VerifyGroupSheet.jsx) sirven para las dos
// verificaciones: la de otra campaña (cada fila es una persona, por su cédula) y la de lo que digitan los coordinadores
// (cada fila es un registro, por su número). Cada una dice aquí cómo se guarda y qué se le dice a quien verifica.

const enc = encodeURIComponent
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const capitalize = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text)

// Verificar otra campaña: lo que se corrige o devuelve queda en la campaña de origen
export function campaignAdapter(base, sourceName) {
  const to = `«${sourceName}»`
  return {
    keyOf: (r) => r.cedula,
    decide: (keys, decision, form = {}) => api.post(`${base}/decide`, { cedulas: keys, decision, ...form }),
    decideOne: (row, decision) => api.post(`${base}/records/${enc(row.cedula)}`, { decision }),
    giveBack: (keys, form) => api.post(`${base}/return`, { cedulas: keys, ...form }),
    fix: (row, field, value) => api.post(`${base}/records/${enc(row.cedula)}/fix`, { field, value }),
    unfix: (row, field) => api.post(`${base}/records/${enc(row.cedula)}/unfix`, { field }),
    loadGroup: (key, kind) => api.get(`${base}/group`, { params: { cedula: key, kind } }),
    groupAlerts,
    alertChip: (a) => (a.kind === 'phone' ? 'Celular' : 'Dirección'),
    alertShort: (a) => ALERT_SHORT[a.kind] ?? a.kind,
    flagged: (row, field) => (field === 'phone' || field === 'address') && (row.alerts ?? []).some((a) => a.kind === field),
    returnOptions: CAMPAIGN_RETURN_OPTIONS,
    rejectOptions: CAMPAIGN_REJECT_OPTIONS,
    returnLabels: CAMPAIGN_RETURN_LABELS,
    to,
    returnIntro: (many) =>
      many
        ? `Les llegan a ${to} en «Por corregir», con lo que marques. Cuando los arregle, vuelven solos a verificarse.`
        : `Le llega a ${to} en «Por corregir», con lo que marques. Cuando lo arregle, vuelve solo a verificarse.`,
    returnedNotice: (count) => `↩ Devolviste ${n(count)} a ${to} para corregir: le llegan en «Por corregir».`,
    fixHint: `Toca un dato para corregirlo (la cédula no: esa se devuelve). Queda en ${to} con tu nombre.`,
    correctedLabel: `corregida por ${to}`,
    groupField: (kind) => kind,
    groupTitle: (kind, value) => `${kind === 'phone' ? 'El mismo celular' : 'La misma dirección'}${value ? `: ${value}` : ''}`,
    groupSubtitle: (data, kind) =>
      `${n(data.total)} personas de ${to} lo tienen${data.leaders > 1 ? `, de ${n(data.leaders)} líderes` : ''}. Mira si es una familia${kind === 'address' ? ' o un edificio' : ''}, o si se ve inventado.`,
    groupHelp:
      'Puedes decidir los que siguen por verificar, aunque estén en el paquete de otro. Los ya decididos solo se ven: quien los decidió puede deshacerlos.',
  }
}

// Las alertas de lo que digitan los coordinadores que se abren en grupo («Ver los N»; ver backend coordinator-alerts.ts)
export const COORDINATOR_GROUP_KINDS = [
  'phone_own',
  'phone_repeated',
  'address_own',
  'address_repeated',
  'address_incomplete',
  'address_majority',
  'cedula_sequence',
]
export const coordinatorGroupAlerts = (alerts) => (alerts ?? []).filter((a) => COORDINATOR_GROUP_KINDS.includes(a.kind) && a.count > 1)

// Qué dato comparten los del grupo (el que se resalta)
export const coordinatorGroupField = (kind) =>
  String(kind).startsWith('phone') ? 'phone' : String(kind).startsWith('address') ? 'address' : 'cedula'

// El nombre corto de una alerta en la tabla: «Celular ×4», «Dirección ×6», «Cédulas seguidas ×3»
export function coordinatorAlertChip(alert) {
  if (alert.kind === 'address_majority') return 'Mitad, misma dirección'
  if (alert.kind === 'cedula_sequence') return 'Cédulas seguidas'
  return coordinatorGroupField(alert.kind) === 'phone' ? 'Celular' : 'Dirección'
}

// Lo que digitan los coordinadores: lo que se corrige queda en el registro (antes de entrar a la base) y lo que se
// devuelve le llega al coordinador para que lo corrija
export function coordinatorAdapter() {
  const base = '/coordinator-verify'
  const to = 'el coordinador'
  return {
    keyOf: (r) => r.id,
    // Llega de varios líderes a la vez: cada fila dice de cuál, y se puede filtrar por líder
    showLeader: true,
    leaderOf: (r) => `${r.coordinatorCedula}|${r.leaderCedula}`,
    decide: (keys, decision, form = {}) => api.post(`${base}/decide`, { ids: keys, decision, ...form }),
    decideOne: (row, decision) => api.post(`${base}/drafts/${row.id}`, { decision }),
    giveBack: (keys, form) => api.post(`${base}/return`, { ids: keys, ...form }),
    fix: (row, field, value) => api.post(`${base}/drafts/${row.id}/fix`, { field, value }),
    unfix: (row, field) => api.post(`${base}/drafts/${row.id}/unfix`, { field }),
    loadGroup: (key, kind) => api.get(`${base}/group`, { params: { id: key, kind } }),
    // Las fotos se piden aparte, solo las de las filas que se ven («1,2,3»; ver backend photosOf)
    loadPhotos: (ids) => api.get(`${base}/photos`, { params: { ids } }),
    groupAlerts: coordinatorGroupAlerts,
    alertChip: coordinatorAlertChip,
    alertShort: (a) => capitalize(ALERT_KIND_LABELS[a.kind] ?? a.kind),
    // Lo repetido o raro, resaltado en su celda (según las alertas del registro)
    flagged: (row, field) => Boolean(flaggedCells(row)[field]),
    returnOptions: RETURN_OPTIONS,
    rejectOptions: REJECT_OPTIONS,
    returnLabels: Object.fromEntries(RETURN_OPTIONS.map(([id, label]) => [id, label])),
    to,
    returnIntro: (many) =>
      many
        ? 'Vuelven al coordinador con lo que marques, para que los corrija sin volver a digitar todo. Cuando los corrija, te llegan otra vez marcados «Corregido».'
        : 'Vuelve al coordinador con lo que marques, para que lo corrija sin volver a digitar todo. Cuando lo corrija, te llega otra vez marcado «Corregido».',
    returnedNotice: (count) => `↩ Devolviste ${n(count)} para corregir: le llegan al coordinador con lo que marcaste.`,
    fixHint: 'Toca un dato para corregirlo (la cédula no: si está mal, devuélvelo o déjalo por fuera).',
    correctedLabel: 'corregido por el coordinador',
    groupField: coordinatorGroupField,
    groupTitle: (kind, value) => {
      const field = coordinatorGroupField(kind)
      const what = field === 'phone' ? 'El mismo celular' : field === 'address' ? 'La misma dirección' : 'Cédulas seguidas'
      return `${what}${value ? `: ${value}` : ''}`
    },
    groupSubtitle: (data, kind) =>
      `${data.text ?? ''} ${
        coordinatorGroupField(kind) === 'cedula'
          ? 'Mira si de verdad son personas distintas.'
          : `Mira si es una familia${coordinatorGroupField(kind) === 'address' ? ' o un edificio' : ''}, o si se ve inventado.`
      }`.trim(),
    groupHelp: 'Puedes decidir los que siguen por verificar. Los ya decididos solo se ven: quien los decidió puede deshacerlos.',
  }
}
