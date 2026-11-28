import { campaignHas } from './campaignFeatures.js'

// Menú lateral de Admin, Supervisor y Visor en UN solo lugar, agrupado por
// lo que el usuario quiere hacer (no por cómo se fue construyendo la app).
// Antes cada dashboard tenía su propia lista suelta de 8 a 15 opciones.
//
// roles: quién la ve. hiddenInClientMode: herramientas que son solo tuyas y
// se le esconden a un cliente (variable CLIENT_MODE, ver system.service.ts).
// feature: el módulo al que pertenece — una campaña que no lo tiene (ej. Edil
// sin fotos) no ve la opción (ver utils/campaignFeatures.js).

const NAV = [
  { id: 'home', label: 'Inicio', roles: ['admin', 'supervisor', 'viewer'] },
  // Sus notas privadas y sus reuniones con lista de asistencia (ver NotebookPanel). badge: los
  // recordatorios de hoy y los atrasados (punto 83, n.º 4)
  { id: 'notebook', label: 'Mi libreta', roles: ['viewer'], badge: 'notebook' },

  { id: 'organization', label: 'Organización', section: 'Personas', roles: ['admin', 'supervisor', 'viewer'] },
  { id: 'search', label: 'Buscar y cumpleaños', section: 'Personas', roles: ['admin', 'supervisor', 'viewer'] },
  { id: 'uploads', label: 'Cargas y exportes', section: 'Personas', roles: ['admin'] },
  // Su equipo de digitación (antes dentro de Cargas y exportes). badge: lo que espera verificación de
  // coordinadores sin verificador (solo el admin lo puede verificar)
  { id: 'digitizers', label: 'Digitadores', section: 'Personas', roles: ['admin'], badge: 'verify' },

  { id: 'review', label: 'Revisión de fotos', section: 'Validación', roles: ['admin'], hiddenInClientMode: true, badge: 'photos', feature: 'photos' },
  { id: 'census', label: 'Censo electoral', section: 'Validación', roles: ['admin'], hiddenInClientMode: true, badge: 'census', feature: 'census' },
  { id: 'externalCross', label: 'Comparar base externa', section: 'Validación', roles: ['admin', 'supervisor'], feature: 'externalCross' },
  // Solo mientras otra campaña la verifica antes de integrarla (ver VerifyReturnsPanel)
  { id: 'verifyReturns', label: 'Verificación', section: 'Validación', roles: ['admin'], badge: 'verifyReturns', when: 'verifyReturns' },
  // Solo mientras esta campaña verifica a otra antes de integrarla (lo prende el Super Admin; ver
  // VerifyTeamTab). El nombre lleva el de la otra campaña (labels.verifyCampaign)
  { id: 'verifyCampaign', label: 'Verificar otra campaña', section: 'Validación', roles: ['admin'], when: 'verifyCampaign' },
  // Lo que el Visor mandó desde sus Contactos para que entre como afiliado (ver VisorContactsPanel):
  // solo mientras haya algo por revisar. feature credentials: una Edil no tiene Visor
  {
    id: 'visorContacts',
    label: 'Del Visor',
    section: 'Validación',
    roles: ['admin'],
    badge: 'visorContacts',
    when: 'visorContacts',
    feature: 'credentials',
  },
  // Los afiliados eliminados: por revisar, los que volvieron y los que siguen afuera (punto 77; antes
  // «Volvieron a entrar», que solo salía mientras hubiera alguno). El número: los que están por revisar
  {
    id: 'affiliateReturns',
    label: 'Afiliados eliminados',
    section: 'Validación',
    roles: ['admin'],
    badge: 'affiliateReturns',
  },

  { id: 'reports', label: 'Informes', section: 'Análisis', roles: ['admin', 'supervisor', 'viewer'] },
  { id: 'graphs', label: 'Gráficas', section: 'Análisis', roles: ['admin', 'supervisor', 'viewer'] },

  // Líderes y Afiliados como pestañas de una misma opción (antes eran dos).
  { id: 'pedagogy', label: 'Pedagogía', section: 'Campo', roles: ['admin', 'supervisor', 'viewer'], feature: 'pedagogy' },
  // Entregas con los líderes, con foto (punto 64): las hacen los coordinadores y los pedagogos desde el celular
  { id: 'activities', label: 'Actividades', section: 'Campo', roles: ['admin', 'supervisor', 'viewer'], feature: 'activities' },
  // El Supervisor solo consulta el historial (sin subir Excel ni borrar).
  { id: 'calls', label: 'Llamadas', section: 'Campo', roles: ['admin', 'supervisor'], feature: 'calls' },
  // El día de elecciones: puntos, carros por coordinador, carros recomendados y en vivo (ver TransportHome).
  // «Distancia al puesto» (calcula con Google) sigue escondida en modo cliente, adentro.
  { id: 'transport', label: 'Transporte', section: 'Campo', roles: ['admin', 'viewer'], feature: 'transport' },
  { id: 'map', label: 'Mapa de planeación', section: 'Campo', roles: ['admin', 'supervisor', 'viewer'] },
  // Las reuniones del Visor para mirar y sus notas solo con el código (ver AdminNotebookPanel).
  // feature credentials: el Visor se crea en Credenciales (una Edil no tiene)
  { id: 'visorNotebook', label: 'Libreta del Visor', section: 'Campo', roles: ['admin'], feature: 'credentials' },

  { id: 'credentials', label: 'Credenciales', section: 'Administración', roles: ['admin'], hiddenInClientMode: true, feature: 'credentials' },
  { id: 'settings', label: 'Configuración', section: 'Administración', roles: ['admin'] },
  // Quién descargó, borró, pasó o cambió permisos (docs/contexto.md, punto 11): nada del Super Admin
  { id: 'history', label: 'Historial', section: 'Administración', roles: ['admin'] },
]

// badges: { photos: n, census: n } — números para mostrar junto a la opción.
// when: opciones que solo salen si pasa algo (ej. { verifyReturns: true }: otra campaña la está verificando).
// labels: el nombre de una opción que depende de algo (ej. { verifyCampaign: 'Verificar «Edil X»' }).
// noCensus: el Super Admin le quitó el censo a la campaña (punto 67): sin «Censo electoral».
export function menuFor(role, { clientMode = false, badges = {}, campaignType = 'concejal', when = {}, labels = {}, noCensus = false } = {}) {
  return NAV.filter(
    (item) =>
      item.roles.includes(role) &&
      !(clientMode && item.hiddenInClientMode) &&
      campaignHas(campaignType, item.feature) &&
      !(noCensus && item.feature === 'census') &&
      (!item.when || when[item.when]),
  ).map(
    ({ id, label, section, badge }) => ({ id, label: labels[id] ?? label, section, badge: badge ? (badges[badge] ?? 0) : 0 }),
  )
}

export const DEFAULT_ITEM = 'home'

// El nombre de una opción del menú (ej. para decir desde qué pantalla se descargó algo)
export const navLabel = (id) => NAV.find((item) => item.id === id)?.label ?? null
