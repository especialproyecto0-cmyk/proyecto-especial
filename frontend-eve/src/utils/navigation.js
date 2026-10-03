// Menú lateral de Admin, Supervisor y Visor en UN solo lugar, agrupado por
// lo que el usuario quiere hacer (no por cómo se fue construyendo la app).
// Antes cada dashboard tenía su propia lista suelta de 8 a 15 opciones.
//
// roles: quién la ve. hiddenInClientMode: herramientas que son solo tuyas y
// se le esconden a un cliente (variable CLIENT_MODE, ver system.service.ts).
const NAV = [
  { id: 'home', label: 'Inicio', roles: ['admin', 'supervisor', 'viewer'] },

  { id: 'organization', label: 'Organización', section: 'Personas', roles: ['admin', 'supervisor', 'viewer'] },
  { id: 'search', label: 'Buscar y cumpleaños', section: 'Personas', roles: ['admin', 'supervisor', 'viewer'] },
  { id: 'uploads', label: 'Cargas y exportes', section: 'Personas', roles: ['admin'] },

  { id: 'review', label: 'Revisión de fotos', section: 'Validación', roles: ['admin'], hiddenInClientMode: true, badge: 'photos' },
  { id: 'census', label: 'Censo electoral', section: 'Validación', roles: ['admin'], hiddenInClientMode: true, badge: 'census' },
  { id: 'externalCross', label: 'Comparar base externa', section: 'Validación', roles: ['admin', 'supervisor'] },

  { id: 'reports', label: 'Informes', section: 'Análisis', roles: ['admin', 'supervisor', 'viewer'] },
  { id: 'graphs', label: 'Gráficas', section: 'Análisis', roles: ['admin', 'supervisor', 'viewer'] },

  { id: 'pedagogy', label: 'Pedagogía de líderes', section: 'Campo', roles: ['admin', 'supervisor', 'viewer'] },
  { id: 'affiliatePedagogy', label: 'Pedagogía de afiliados', section: 'Campo', roles: ['admin', 'supervisor', 'viewer'] },
  { id: 'calls', label: 'Llamadas', section: 'Campo', roles: ['admin'] },
  { id: 'transport', label: 'Transporte', section: 'Campo', roles: ['admin', 'viewer'], hiddenInClientMode: true },
  { id: 'map', label: 'Mapa de planeación', section: 'Campo', roles: ['admin', 'supervisor', 'viewer'] },

  { id: 'credentials', label: 'Credenciales', section: 'Administración', roles: ['admin'], hiddenInClientMode: true },
  { id: 'settings', label: 'Configuración', section: 'Administración', roles: ['admin'] },
]

// badges: { photos: n, census: n } — números para mostrar junto a la opción.
export function menuFor(role, { clientMode = false, badges = {} } = {}) {
  return NAV.filter((item) => item.roles.includes(role) && !(clientMode && item.hiddenInClientMode)).map(
    ({ id, label, section, badge }) => ({ id, label, section, badge: badge ? (badges[badge] ?? 0) : 0 }),
  )
}

export const DEFAULT_ITEM = 'home'
