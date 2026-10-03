// Cuentas de staff (no vienen de ningún Excel de la organización: se crean
// escribiendo nombre y apellido). Antes cada rol tenía su propio formulario
// en Credenciales — 6 copias del mismo formulario; ahora es uno con selector
// de rol, y cada rol sigue llamando a su mismo endpoint de siempre.
export const STAFF_ROLES = [
  {
    role: 'reviewer',
    label: 'Revisor de fotos',
    endpoint: '/users/reviewers',
    description: 'Solo puede entrar a aprobar/rechazar fotos — no ve censo, credenciales ni el resto de la organización.',
  },
  {
    role: 'pedagogo',
    label: 'Pedagogo de Líderes',
    endpoint: '/users/pedagogos',
    description: 'Visita líderes de campo y deja notas de pedagogía — asígnale sus Coordinadores desde el panel de Pedagogía.',
  },
  {
    role: 'pedagogo_afiliados',
    label: 'Pedagogo de Afiliados',
    endpoint: '/users/pedagogos-afiliados',
    description:
      'Rol y credenciales aparte del Pedagogo de Líderes — sube la foto de cada afiliado por ronda, asígnale sus líderes desde el panel de Pedagogía de Afiliados.',
  },
  {
    role: 'supervisor',
    label: 'Supervisor',
    endpoint: '/users/supervisores',
    description:
      'Un "admin" recortado: ve y trabaja Organización, Informes (menos Credenciales), Gráficas, Comparar base externa, Pedagogía (Líderes y Afiliados) y Mapa de planeación — sin Revisión de fotos, Credenciales, Censo, Cargas ni Configuración.',
  },
  {
    role: 'viewer',
    label: 'Visor',
    endpoint: '/users/visores',
    description:
      'Solo consulta: ve Organización, Informes (menos Credenciales), Gráficas, Pedagogía, Mapa de planeación y Transporte — pero no puede crear, asignar, marcar, borrar ni calcular nada (ni Pedagogía ni Transporte dejan que dispare un cálculo que cueste dinero).',
  },
  {
    role: 'llamador',
    label: 'Llamador',
    endpoint: '/users/llamadores',
    description:
      'Busca Afiliados libremente (sin asignación) y registra el resultado de cada llamada — no ve nada más del sistema. El historial se revisa desde "Llamadas" en el menú del Admin.',
  },
]

export function staffRole(role) {
  return STAFF_ROLES.find((r) => r.role === role) ?? null
}
