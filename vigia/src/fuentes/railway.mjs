// Railway, por su API GraphQL (https://backboard.railway.com/graphql/v2), con un token del proyecto: el estado de cada
// servicio (si se cayó), CPU y memoria frente a su límite, y el disco de cada volumen (el mayor entre el tamaño del
// volumen y la gráfica de Metrics). Solo consultas de lectura.
//
// Los nombres de los campos se tomaron de la API pública de Railway y se validan contra el Railway de prueba con
// `npm run una-vez` antes de darlos por buenos (vigia/README.md). Si Railway cambia algo, la consulta falla, el vigía
// avisa que «Railway no responde» con el mensaje de Railway, y lo demás (Postgres, la web) sigue funcionando.

const Q_TOKEN = `query vigiaToken { projectToken { projectId environmentId } }`

const Q_PROYECTO = `query vigiaProyecto($id: String!) {
  project(id: $id) {
    services { edges { node { id name
      serviceInstances { edges { node { environmentId latestDeployment { status } } } } } } }
    volumes { edges { node { id name
      volumeInstances { edges { node { environmentId serviceId currentSizeMB sizeMB } } } } } }
  }
}`

const Q_METRICAS = `query vigiaMetricas($p: String!, $e: String!, $desde: DateTime!) {
  metrics(projectId: $p, environmentId: $e, startDate: $desde, sampleRateSeconds: 60, groupBy: [SERVICE_ID],
          measurements: [CPU_USAGE, CPU_LIMIT, MEMORY_USAGE_GB, MEMORY_LIMIT_GB]) {
    measurement tags { serviceId } values { ts value }
  }
}`

// El disco que usa un servicio, como en la gráfica de Railway › Metrics. Se pide por servicio, como lo hace el CLI de
// Railway (`railway metrics`, que también lo prefiere al tamaño del volumen cuando el servicio tiene un solo volumen):
// el 5 dic 2026 el volumen decía 363 MB (`currentSizeMB`) y la gráfica 891,62 MB.
const Q_DISCO = `query vigiaDisco($e: String!, $s: String!, $desde: DateTime!) {
  metrics(environmentId: $e, serviceId: $s, startDate: $desde, sampleRateSeconds: 60, measurements: [DISK_USAGE_GB]) {
    measurement values { ts value }
  }
}`

// El estado del último despliegue → [valor, qué quiere decir]. 2 = crítico, 1 = aviso.
// FAILED es aviso: Railway deja corriendo el despliegue anterior. CRASHED es que el que corría se cayó.
const ESTADO = {
  CRASHED: [2, 'se cayó (Railway: CRASHED)'],
  FAILED: [1, 'el último despliegue falló (Railway: FAILED); sigue el anterior si había uno'],
  SUCCESS: [0, 'funcionando'],
  SLEEPING: [0, 'dormido'],
  BUILDING: [0, 'desplegando'],
  DEPLOYING: [0, 'desplegando'],
  INITIALIZING: [0, 'desplegando'],
  QUEUED: [0, 'desplegando'],
  WAITING: [0, 'desplegando'],
}

const nodos = (c) => (c?.edges ?? []).map((e) => e.node).filter(Boolean)
const n = (x, d = 0) => Number(x).toLocaleString('es-CO', { maximumFractionDigits: d })

// Un error con un mensaje que se puede mostrar (no lleva el token ni direcciones internas)
function errorPublico(mensaje) {
  const e = new Error(mensaje)
  e.publico = true
  return e
}

const ultimo = (serie) => {
  const v = serie?.values ?? []
  return v.length ? Number(v.at(-1).value) : null
}

// El volumen de la base: el que se nombra en RAILWAY_VOLUMEN, si no el de un servicio que se llame como Postgres,
// y si solo hay uno, ese.
export function elegirVolumenBase(volumenes, nombre) {
  if (nombre) return volumenes.find((v) => v.nombre === nombre) ?? null
  return volumenes.find((v) => /postgres/i.test(`${v.servicio} ${v.nombre}`)) ?? (volumenes.length === 1 ? volumenes[0] : null)
}

export function crearRailway(cfg, { limites }, { fetchImpl = fetch, ahora = () => Date.now() } = {}) {
  const headers = { 'content-type': 'application/json' }
  if (cfg.tipoToken === 'cuenta') headers.authorization = `Bearer ${cfg.token}`
  else headers['project-access-token'] = cfg.token
  let ids = cfg.proyecto && cfg.ambiente ? { proyecto: cfg.proyecto, ambiente: cfg.ambiente } : null

  async function gql(query, variables = {}) {
    const r = await fetchImpl(cfg.api, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15_000),
    })
    let cuerpo = null
    try {
      cuerpo = await r.json()
    } catch {
      // sin JSON: se informa el código HTTP
    }
    if (!r.ok && !cuerpo?.errors) throw errorPublico(`HTTP ${r.status}`)
    if (cuerpo?.errors?.length) throw errorPublico(`Railway: ${String(cuerpo.errors[0].message ?? 'error').slice(0, 120)}`)
    return cuerpo?.data ?? {}
  }

  async function idsDelProyecto() {
    if (ids) return ids
    const { projectToken: t } = await gql(Q_TOKEN)
    if (!t?.projectId || !t?.environmentId)
      throw errorPublico('el token no dice de qué proyecto es (poner RAILWAY_PROJECT_ID y RAILWAY_ENVIRONMENT_ID)')
    ids = { proyecto: t.projectId, ambiente: t.environmentId }
    return ids
  }

  return {
    id: 'railway',
    nombre: 'Railway',
    async leer() {
      const { proyecto, ambiente } = await idsDelProyecto()
      const { project } = await gql(Q_PROYECTO, { id: proyecto })
      if (!project) throw errorPublico('no se encontró el proyecto')

      const servicios = new Map()
      for (const s of nodos(project.services)) {
        if (s.id === cfg.servicio) continue // el vigía no se vigila a sí mismo
        const inst = nodos(s.serviceInstances).find((i) => i.environmentId === ambiente)
        if (inst) servicios.set(s.id, { nombre: s.name, estado: inst.latestDeployment?.status ?? null })
      }

      const volumenes = []
      for (const v of nodos(project.volumes)) {
        const inst = nodos(v.volumeInstances).find((i) => i.environmentId === ambiente)
        if (inst?.sizeMB)
          volumenes.push({
            id: v.id,
            nombre: v.name,
            servicioId: inst.serviceId,
            servicio: servicios.get(inst.serviceId)?.nombre ?? '',
            usadoMb: Number(inst.currentSizeMB ?? 0),
            volumenMb: Number(inst.currentSizeMB ?? 0),
            totalMb: Number(inst.sizeMB),
          })
      }

      const lecturas = []
      for (const [sid, s] of servicios) {
        if (!s.estado) continue
        const [valor, detalle] = ESTADO[s.estado] ?? [0, s.estado.toLowerCase()]
        lecturas.push({ id: `rw.${sid}.estado`, nombre: `Servicio ${s.nombre} en Railway`, valor, aviso: 1, critico: 2, detalle })
      }

      // CPU y memoria: si esta consulta falla, lo demás de Railway sigue sirviendo
      try {
        const desde = new Date(ahora() - 10 * 60_000).toISOString()
        const { metrics = [] } = await gql(Q_METRICAS, { p: proyecto, e: ambiente, desde })
        const por = new Map()
        for (const m of metrics) {
          const sid = m.tags?.serviceId
          if (!servicios.has(sid)) continue
          if (!por.has(sid)) por.set(sid, {})
          por.get(sid)[m.measurement] = ultimo(m)
        }
        for (const [sid, m] of por) {
          const { nombre } = servicios.get(sid)
          if (m.CPU_USAGE != null && m.CPU_LIMIT) {
            const pct = (m.CPU_USAGE / m.CPU_LIMIT) * 100
            lecturas.push({
              id: `rw.${sid}.cpu`,
              nombre: `${nombre}: CPU`,
              unidad: '%',
              valor: pct,
              detalle: `${n(m.CPU_USAGE, 2)} de ${n(m.CPU_LIMIT)} vCPU (${n(pct)} %)`,
              ...limites.cpu,
            })
          }
          if (m.MEMORY_USAGE_GB != null && m.MEMORY_LIMIT_GB) {
            const pct = (m.MEMORY_USAGE_GB / m.MEMORY_LIMIT_GB) * 100
            lecturas.push({
              id: `rw.${sid}.memoria`,
              nombre: `${nombre}: memoria`,
              unidad: '%',
              valor: pct,
              detalle: `${n(m.MEMORY_USAGE_GB * 1024)} MB de ${n(m.MEMORY_LIMIT_GB, 1)} GB (${n(pct)} %)`,
              ...limites.memoria,
            })
          }
        }
        lecturas.push({ id: 'fuente.railway-metricas', nombre: 'Railway (CPU y memoria)', valor: 0, detalle: 'responde' })
      } catch (e) {
        lecturas.push({ id: 'fuente.railway-metricas', nombre: 'Railway (CPU y memoria)', error: e.publico ? e.message : 'error' })
      }

      // El disco de la gráfica: si el servicio tiene un solo volumen, se usa el mayor entre la gráfica y el volumen (avisar
      // tarde es peor que avisar un poco antes). Si esta consulta falla, queda el del volumen y lo demás sigue.
      const volumenesPorServicio = new Map()
      for (const v of volumenes) volumenesPorServicio.set(v.servicioId, (volumenesPorServicio.get(v.servicioId) ?? 0) + 1)
      const conGrafica = volumenes.filter((v) => v.servicioId && volumenesPorServicio.get(v.servicioId) === 1)
      if (conGrafica.length) {
        // La última media hora: el disco cambia despacio y así no queda sin dato si Railway lo mide menos seguido
        const desde = new Date(ahora() - 30 * 60_000).toISOString()
        const fallas = []
        await Promise.all(
          conGrafica.map(async (v) => {
            try {
              const { metrics = [] } = await gql(Q_DISCO, { e: ambiente, s: v.servicioId, desde })
              const gb = ultimo(metrics.find((m) => m.measurement === 'DISK_USAGE_GB'))
              if (gb == null || !Number.isFinite(gb)) return
              v.graficaMb = gb * 1024
              v.usadoMb = Math.max(v.usadoMb, v.graficaMb)
            } catch (e) {
              v.graficaError = e.publico ? e.message : 'error'
              fallas.push(v.graficaError)
            }
          }),
        )
        // Sin la gráfica el disco puede quedarse corto: si no contesta en 30 revisiones seguidas, avisa
        lecturas.push(
          fallas.length
            ? { id: 'fuente.railway-disco', nombre: 'Railway (disco de la gráfica)', error: fallas[0], avisarTras: 30 }
            : { id: 'fuente.railway-disco', nombre: 'Railway (disco de la gráfica)', valor: 0, detalle: 'responde' },
        )
      }

      // Los volúmenes que no son el de la base (el de la base lo junta main con el diario de Postgres)
      const base = elegirVolumenBase(volumenes, cfg.volumenBase)
      for (const v of volumenes) {
        if (v === base) continue
        const pct = (v.usadoMb / v.totalMb) * 100
        lecturas.push({
          id: `rw.vol.${v.id}`,
          nombre: `Disco ${v.nombre}${v.servicio ? ` (${v.servicio})` : ''}`,
          unidad: '%',
          valor: pct,
          usado: v.usadoMb,
          total: v.totalMb,
          detalle: `${n(v.usadoMb)} MB de ${n(v.totalMb)} MB (${n(pct)} %)`,
          ...limites.disco,
        })
      }

      return {
        lecturas,
        datos: {
          volumenBase: base
            ? {
                usadoMb: base.usadoMb,
                totalMb: base.totalMb,
                volumenMb: base.volumenMb,
                graficaMb: base.graficaMb ?? null,
                ...(base.graficaError ? { graficaError: base.graficaError } : {}),
              }
            : null,
          servicios: [...servicios.values()].map((s) => s.nombre),
        },
      }
    },
  }
}
