import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { configDesde } from '../src/config.mjs'
import { lecturasDeDisco } from '../src/disco.mjs'
import { crearPostgres } from '../src/fuentes/postgres.mjs'
import { crearRailway, elegirVolumenBase } from '../src/fuentes/railway.mjs'
import { crearWeb } from '../src/fuentes/web.mjs'
import { armarFuentes, enColombia, motivoDe, revisar } from '../src/main.mjs'

const config = configDesde({})
const { limites } = config
const porId = (lecturas) => Object.fromEntries(lecturas.map((l) => [l.id, l]))

describe('disco', () => {
  it('con el volumen de Railway: el disco y cuánto del espacio libre se come el diario', () => {
    const l = porId(lecturasDeDisco({ volumen: { usadoMb: 485, totalMb: 500 }, baseMb: 182, diarioMb: 224, limites }))
    assert.equal(Math.round(l['pg.disco'].valor), 97)
    assert.equal(l['pg.disco'].detalle, '485 MB de 500 MB (97 %)')
    // 224 de diario frente a 224 + 15 libres
    assert.equal(Math.round(l['pg.diario'].valor), 94)
  })

  it('sin Railway, se calcula con DISCO_BASE_MB; sin nada, no hay lectura', () => {
    const l = porId(lecturasDeDisco({ baseMb: 300, diarioMb: 100, discoBaseMb: 1000, limites }))
    assert.equal(l['pg.disco'].valor, 40)
    assert.match(l['pg.disco'].detalle, /calculado/)
    assert.deepEqual(lecturasDeDisco({ baseMb: 300, limites }), [])
  })
})

describe('web', () => {
  const sitios = [{ id: 'web.api', nombre: 'Servidor de EVE', url: 'http://x' }]

  it('responde y cuánto tarda', async () => {
    let t = 0
    const web = crearWeb(sitios, config, {
      fetchImpl: async () => {
        t += 350
        return { status: 200, arrayBuffer: async () => null }
      },
      ahora: () => t,
    })
    const l = porId((await web.leer()).lecturas)
    assert.equal(l['web.api.responde'].valor, 0)
    assert.equal(l['web.api.tiempo'].valor, 350)
  })

  it('cuenta las veces seguidas que no responde; un 404 cuenta como que responde', async () => {
    let estado = 502
    const web = crearWeb(sitios, config, { fetchImpl: async () => ({ status: estado, arrayBuffer: async () => null }) })
    await web.leer()
    let l = porId((await web.leer()).lecturas)
    assert.equal(l['web.api.responde'].valor, 2)
    assert.match(l['web.api.responde'].detalle, /HTTP 502\) en las últimas 2 revisiones/)
    estado = 404
    l = porId((await web.leer()).lecturas)
    assert.equal(l['web.api.responde'].valor, 0)
  })
})

describe('postgres', () => {
  class PoolFalso {
    constructor(opciones) {
      PoolFalso.opciones = opciones
    }
    on() {}
    async end() {}
    async query() {
      return { rows: [PoolFalso.fila] }
    }
  }
  const fila = (extra = {}) => ({
    max: 100,
    reservadas: 3,
    conexiones: 80,
    esperando: 0,
    espera_max: 0,
    consulta_max: 0,
    base_bytes: 182 * 1024 * 1024,
    diario_bytes: 224 * 1024 * 1024,
    deadlocks: 4,
    ...extra,
  })

  it('conexiones frente al máximo, tamaños y deadlocks nuevos', async () => {
    PoolFalso.fila = fila()
    const pg = crearPostgres('postgres://vigia@x/db', config, { Pool: PoolFalso })
    assert.equal(PoolFalso.opciones.max, 1)
    assert.equal(PoolFalso.opciones.application_name, 'eve-vigia')
    let r = await pg.leer()
    let l = porId(r.lecturas)
    assert.equal(Math.round(l['pg.conexiones'].valor), 82)
    assert.equal(l['pg.conexiones'].detalle, '80 de 97 (82 %)')
    assert.equal(r.datos.baseMb, 182)
    assert.equal(r.datos.diarioMb, 224)
    assert.equal(l['pg.deadlocks'].valor, 0) // la primera vez no cuenta los de antes
    PoolFalso.fila = fila({ deadlocks: 6, esperando: 2, espera_max: 45.4 })
    r = await pg.leer()
    l = porId(r.lecturas)
    assert.equal(l['pg.deadlocks'].valor, 2)
    assert.equal(l['pg.bloqueo'].detalle, '2 esperando; la que más lleva 45 s')
  })
})

describe('railway', () => {
  const cfg = { token: 't', tipoToken: 'proyecto', api: 'http://rw', proyecto: 'p1', ambiente: 'e1', servicio: 'vigia' }
  const proyecto = {
    project: {
      services: {
        edges: [
          {
            node: {
              id: 's1',
              name: 'backend-eve',
              serviceInstances: { edges: [{ node: { environmentId: 'e1', latestDeployment: { status: 'SUCCESS' } } }] },
            },
          },
          {
            node: {
              id: 's2',
              name: 'Postgres',
              serviceInstances: { edges: [{ node: { environmentId: 'e1', latestDeployment: { status: 'CRASHED' } } }] },
            },
          },
          {
            node: {
              id: 'vigia',
              name: 'vigia',
              serviceInstances: { edges: [{ node: { environmentId: 'e1', latestDeployment: { status: 'SUCCESS' } } }] },
            },
          },
          {
            node: {
              id: 's3',
              name: 'otro',
              serviceInstances: { edges: [{ node: { environmentId: 'e2', latestDeployment: { status: 'CRASHED' } } }] },
            },
          },
        ],
      },
      volumes: {
        edges: [
          {
            node: {
              id: 'v1',
              name: 'postgres-volume',
              volumeInstances: { edges: [{ node: { environmentId: 'e1', serviceId: 's2', currentSizeMB: 860, sizeMB: 1000 } }] },
            },
          },
        ],
      },
    },
  }
  const metricas = {
    metrics: [
      { measurement: 'CPU_USAGE', tags: { serviceId: 's1' }, values: [{ value: 0.1 }, { value: 0.4 }] },
      { measurement: 'CPU_LIMIT', tags: { serviceId: 's1' }, values: [{ value: 8 }] },
      { measurement: 'MEMORY_USAGE_GB', tags: { serviceId: 's1' }, values: [{ value: 0.5 }] },
      { measurement: 'MEMORY_LIMIT_GB', tags: { serviceId: 's1' }, values: [{ value: 8 }] },
    ],
  }
  function fetchFalso(respuestas) {
    const pedidos = []
    const fn = async (url, opciones) => {
      const { query } = JSON.parse(opciones.body)
      pedidos.push({ url, opciones, query })
      const r = respuestas(query)
      return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.cuerpo }
    }
    fn.pedidos = pedidos
    return fn
  }

  it('estado de cada servicio del ambiente (sin el vigía), CPU, memoria y el volumen de la base', async () => {
    const f = fetchFalso((q) => ({ cuerpo: { data: q.includes('metrics(') ? metricas : proyecto } }))
    const rw = crearRailway(cfg, config, { fetchImpl: f })
    const r = await rw.leer()
    const l = porId(r.lecturas)
    assert.equal(f.pedidos[0].opciones.headers['project-access-token'], 't')
    assert.equal(l['rw.s1.estado'].valor, 0)
    assert.equal(l['rw.s2.estado'].valor, 2)
    assert.equal(l['rw.s2.estado'].nombre, 'Servicio Postgres en Railway')
    assert.equal(l['rw.vigia.estado'], undefined)
    assert.equal(l['rw.s3.estado'], undefined)
    assert.equal(l['rw.s1.cpu'].valor, 5)
    assert.equal(l['rw.s1.memoria'].detalle, '512 MB de 8 GB (6 %)')
    assert.equal(l['fuente.railway-metricas'].valor, 0)
    assert.deepEqual(r.datos.volumenBase, { usadoMb: 860, totalMb: 1000 })
  })

  it('si fallan las métricas, lo demás sigue; si falla el proyecto, la fuente falla con el mensaje de Railway', async () => {
    let rw = crearRailway(cfg, config, {
      fetchImpl: fetchFalso((q) =>
        q.includes('metrics(') ? { cuerpo: { errors: [{ message: 'Problem processing request' }] } } : { cuerpo: { data: proyecto } },
      ),
    })
    const l = porId((await rw.leer()).lecturas)
    assert.equal(l['fuente.railway-metricas'].error, 'Railway: Problem processing request')
    assert.equal(l['rw.s2.estado'].valor, 2)

    rw = crearRailway(cfg, config, { fetchImpl: fetchFalso(() => ({ ok: false, status: 401, cuerpo: null })) })
    await assert.rejects(rw.leer(), (e) => motivoDe(e) === 'HTTP 401')
  })

  it('con token de cuenta va como Bearer; sin ids, los pide al token', async () => {
    const f = fetchFalso((q) => ({
      cuerpo: {
        data: q.includes('projectToken')
          ? { projectToken: { projectId: 'p1', environmentId: 'e1' } }
          : q.includes('metrics(')
            ? metricas
            : proyecto,
      },
    }))
    await crearRailway({ ...cfg, proyecto: null, ambiente: null }, config, { fetchImpl: f }).leer()
    assert.match(f.pedidos[0].query, /projectToken/)
    const g = fetchFalso((q) => ({ cuerpo: { data: q.includes('metrics(') ? metricas : proyecto } }))
    await crearRailway({ ...cfg, tipoToken: 'cuenta' }, config, { fetchImpl: g }).leer()
    assert.equal(g.pedidos[0].opciones.headers.authorization, 'Bearer t')
  })

  it('el volumen de la base: por nombre, por Postgres o el único', () => {
    const v = [
      { nombre: 'fotos', servicio: 'backend-eve' },
      { nombre: 'datos', servicio: 'Postgres' },
    ]
    assert.equal(elegirVolumenBase(v).nombre, 'datos')
    assert.equal(elegirVolumenBase(v, 'fotos').nombre, 'fotos')
    assert.equal(elegirVolumenBase([v[0]]).nombre, 'fotos')
    assert.equal(elegirVolumenBase([]), null)
  })
})

describe('main', () => {
  it('arma solo las fuentes que tienen variables', () => {
    assert.deepEqual(armarFuentes(configDesde({})), [])
    const ids = armarFuentes(configDesde({ EVE_API_URL: 'http://x', VIGIA_DATABASE_URL: 'postgres://vigia@x/db' }), {
      Pool: class {
        on() {}
      },
    }).map((f) => f.id)
    assert.deepEqual(ids, ['postgres', 'web'])
  })

  it('una fuente que falla no tumba a las demás y su motivo no lleva direcciones', async () => {
    const mala = {
      id: 'postgres',
      nombre: 'Postgres',
      avisarTras: 3,
      leer: async () => {
        throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' })
      },
    }
    const buena = {
      id: 'web',
      nombre: 'EVE',
      leer: async () => ({ lecturas: [{ id: 'web.api.responde', nombre: 'EVE', valor: 0 }], datos: {} }),
    }
    const { lecturas } = await revisar([mala, buena], config)
    const l = porId(lecturas)
    assert.equal(l['fuente.postgres'].error, 'rechazó la conexión')
    assert.equal(l['fuente.postgres'].avisarTras, 3)
    assert.equal(l['fuente.web'].valor, 0)
    assert.ok(l['web.api.responde'])
    assert.ok(!JSON.stringify(lecturas).includes('10.0.0.5'))
    assert.equal(motivoDe(new Error('algo con postgres://usuario:clave@host')), 'error')
  })

  it('la hora de Colombia es UTC−5', () => {
    assert.deepEqual(enColombia(Date.UTC(2026, 10, 26, 12, 0)), { hora: 7, dia: '2026-11-26' })
    assert.deepEqual(enColombia(Date.UTC(2026, 10, 27, 3, 0)), { hora: 22, dia: '2026-11-26' })
  })
})
