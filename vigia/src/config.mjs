// Lo que se configura con variables del servicio vigía en Railway (ver vigia/README.md). Los límites traen un valor de
// partida y se pueden cambiar sin tocar el código. Las llaves (token de Railway, conexión de Postgres, tema de ntfy)
// solo se leen de aquí: nunca se escriben en el registro.

const num = (env, nombre, porDefecto) => {
  const v = Number(env[nombre])
  return env[nombre] != null && env[nombre] !== '' && Number.isFinite(v) ? v : porDefecto
}

export function configDesde(env = process.env) {
  return {
    cadaSegundos: num(env, 'VIGIA_CADA_SEGUNDOS', 60),
    recordarHoras: num(env, 'VIGIA_RECORDAR_HORAS', 2),
    resumenHora: num(env, 'VIGIA_RESUMEN_HORA', 7), // hora de Colombia
    limites: {
      disco: { aviso: num(env, 'DISCO_AVISO', 70), critico: num(env, 'DISCO_CRITICO', 85) },
      diario: { aviso: num(env, 'DIARIO_AVISO', 50), critico: num(env, 'DIARIO_CRITICO', 75) },
      memoria: { aviso: num(env, 'MEMORIA_AVISO', 75), critico: num(env, 'MEMORIA_CRITICO', 90) },
      cpu: { aviso: num(env, 'CPU_AVISO', 80), critico: num(env, 'CPU_CRITICO', 95), sostenido: num(env, 'CPU_MINUTOS', 5) },
      conexiones: { aviso: num(env, 'CONEXIONES_AVISO', 70), critico: num(env, 'CONEXIONES_CRITICO', 85) },
      bloqueo: { aviso: num(env, 'BLOQUEO_SEGUNDOS_AVISO', 30), critico: num(env, 'BLOQUEO_SEGUNDOS_CRITICO', 120) },
      consulta: { aviso: num(env, 'CONSULTA_SEGUNDOS_AVISO', 60), critico: num(env, 'CONSULTA_SEGUNDOS_CRITICO', 300) },
      respuesta: { aviso: num(env, 'RESPUESTA_MS_AVISO', 2000), critico: num(env, 'RESPUESTA_MS_CRITICO', 5000), sostenido: 3 },
      caido: { veces: num(env, 'CAIDO_VECES', 3) },
    },
    // Tamaño del disco de la base si no se lee de Railway (MB)
    discoBaseMb: num(env, 'DISCO_BASE_MB', null),
    web: {
      api: env.EVE_API_URL || null, // el servidor de EVE (Railway)
      pantallas: env.EVE_WEB_URL || null, // las pantallas (Vercel)
    },
    postgres: env.VIGIA_DATABASE_URL || null,
    railway: {
      token: env.RAILWAY_TOKEN || null,
      tipoToken: env.RAILWAY_TOKEN_TIPO === 'cuenta' ? 'cuenta' : 'proyecto',
      api: env.RAILWAY_API_URL || 'https://backboard.railway.com/graphql/v2',
      // Railway las pone solo en cada servicio
      proyecto: env.RAILWAY_PROJECT_ID || null,
      ambiente: env.RAILWAY_ENVIRONMENT_ID || null,
      servicio: env.RAILWAY_SERVICE_ID || null, // el del vigía, para no vigilarse a sí mismo
      volumenBase: env.RAILWAY_VOLUMEN || null, // el nombre del volumen de Postgres, si no se adivina solo
    },
    ntfy: { url: env.NTFY_URL || 'https://ntfy.sh', tema: env.NTFY_TEMA || null, token: env.NTFY_TOKEN || null },
  }
}
