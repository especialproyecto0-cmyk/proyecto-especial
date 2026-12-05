// El vigía de EVE: un servicio aparte que cada minuto mira Railway, Postgres y que EVE responda desde afuera, y avisa
// al celular (ntfy) cuando algo se acerca a su límite. No importa nada de EVE ni escribe en ninguna parte.
//
//   npm start          corre siempre (así va en Railway)
//   npm run una-vez    hace una sola revisión, imprime lo que ve y sale (para probar las variables)
import { fileURLToPath } from 'node:url'
import { crearAvisos } from './avisos.mjs'
import { configDesde } from './config.mjs'
import { lecturasDeDisco } from './disco.mjs'
import { crearPostgres } from './fuentes/postgres.mjs'
import { crearRailway } from './fuentes/railway.mjs'
import { crearWeb } from './fuentes/web.mjs'
import { Vigilante, nivelDe, textoValor } from './reglas.mjs'

const HORA = 60 * 60 * 1000

// Por qué falló una fuente, en palabras y sin direcciones ni claves
const CODIGOS = {
  ECONNREFUSED: 'rechazó la conexión',
  ENOTFOUND: 'no se encontró la dirección',
  EAI_AGAIN: 'no se encontró la dirección',
  ECONNRESET: 'se cortó la conexión',
  ETIMEDOUT: 'no contestó a tiempo',
  '28P01': 'la clave del usuario del vigía no sirve',
  28000: 'el usuario del vigía no puede entrar',
  '3D000': 'la base no existe',
  42501: 'al usuario del vigía le falta el permiso pg_monitor',
  53300: 'la base no acepta más conexiones',
  '57P03': 'la base está arrancando o recuperándose',
}

export function motivoDe(e) {
  if (e?.publico) return e.message
  const codigo = e?.code ?? e?.cause?.code
  if (CODIGOS[codigo]) return CODIGOS[codigo]
  if (e?.name === 'TimeoutError' || /timeout/i.test(e?.message ?? '')) return 'no contestó a tiempo'
  return codigo ? `error ${codigo}` : 'error'
}

export function armarFuentes(config, deps = {}) {
  const fuentes = []
  if (config.railway.token) fuentes.push(crearRailway(config.railway, config, deps))
  if (config.postgres) fuentes.push({ ...crearPostgres(config.postgres, config, deps), avisarTras: 3, nivelFalla: 'critico' })
  const sitios = []
  if (config.web.api) sitios.push({ id: 'web.api', nombre: 'Servidor de EVE', url: config.web.api })
  if (config.web.pantallas) sitios.push({ id: 'web.pantallas', nombre: 'Pantallas de EVE', url: config.web.pantallas })
  if (sitios.length) fuentes.push(crearWeb(sitios, config, deps))
  return fuentes
}

// Una revisión: lee todas las fuentes a la vez. Una fuente que falla no tumba a las demás.
export async function revisar(fuentes, config) {
  const resultados = await Promise.allSettled(fuentes.map((f) => f.leer()))
  const lecturas = []
  const datos = {}
  resultados.forEach((r, i) => {
    const f = fuentes[i]
    if (r.status === 'fulfilled') {
      lecturas.push(...r.value.lecturas, { id: `fuente.${f.id}`, nombre: f.nombre, valor: 0, detalle: 'responde' })
      Object.assign(datos, r.value.datos)
    } else
      lecturas.push({
        id: `fuente.${f.id}`,
        nombre: f.nombre,
        error: motivoDe(r.reason),
        avisarTras: f.avisarTras,
        nivelFalla: f.nivelFalla,
      })
  })
  lecturas.push(
    ...lecturasDeDisco({
      volumen: datos.volumenBase,
      baseMb: datos.baseMb,
      diarioMb: datos.diarioMb,
      discoBaseMb: config.discoBaseMb,
      limites: config.limites,
    }),
  )
  return { lecturas, datos }
}

// La hora y el día en Colombia (UTC−5, sin horario de verano)
export function enColombia(ms = Date.now()) {
  const d = new Date(ms - 5 * HORA)
  return { hora: d.getUTCHours(), dia: d.toISOString().slice(0, 10) }
}

const ICONO = { 'sin-dato': '·', bien: '✓', aviso: '⚠', critico: '🚨' }

// De dónde sale el disco de la base, con los dos números de Railway (la gráfica y el volumen) cuando los hay
export function textoDiscoBase(volumen, config) {
  if (!volumen) return config.discoBaseMb ? 'calculado con DISCO_BASE_MB' : 'sin dato (falta el token de Railway o DISCO_BASE_MB)'
  const mb = (x) => `${Math.round(x).toLocaleString('es-CO')} MB`
  const grafica =
    volumen.graficaMb != null
      ? `gráfica ${mb(volumen.graficaMb)}`
      : `gráfica sin dato${volumen.graficaError ? ` (${volumen.graficaError})` : ''}`
  return `lo dice Railway (${grafica}; volumen ${mb(volumen.volumenMb ?? volumen.usadoMb)}; se usa el mayor)`
}

// Lo que ve una revisión, una línea por lectura (sin llaves ni direcciones: nombres y números)
function imprimir({ lecturas, datos }, config) {
  if (datos.servicios) console.log(`Servicios de Railway: ${datos.servicios.join(', ') || 'ninguno'}`)
  console.log(`Disco de la base: ${textoDiscoBase(datos.volumenBase, config)}`)
  for (const l of lecturas) {
    if (l.error) console.log(`✗ ${l.nombre}: no responde (${l.error})`)
    else if (l.mal) console.log(`✗ ${l.nombre}: ${textoValor(l)}`)
    else if (!l.id.startsWith('fuente.')) console.log(`${ICONO[nivelDe(l.valor, l)]} ${l.nombre}: ${textoValor(l)}`)
  }
}

async function unaVez(fuentes, config) {
  const revision = await revisar(fuentes, config)
  imprimir(revision, config)
  return revision.lecturas.some((l) => l.error) ? 1 : 0
}

async function siempre(fuentes, config) {
  const enviar = crearAvisos(config.ntfy)
  const vigilante = new Vigilante({ recordarCadaMs: config.recordarHoras * HORA })
  const nombres = fuentes.map((f) => f.nombre).join(', ')
  const cada = config.cadaSegundos * 1000
  let { dia: ultimoResumen, hora } = enColombia()
  if (hora < config.resumenHora) ultimoResumen = null
  let vueltas = 0
  let parar = false
  let espera = null
  let despertar = () => {}

  console.log(
    `Vigía encendido: ${nombres}. Revisa cada ${config.cadaSegundos} s. Avisos ${config.ntfy.tema ? 'al celular (ntfy)' : 'solo en el registro: falta NTFY_TEMA'}.`,
  )
  await enviar({
    titulo: '👀 Vigía encendido',
    mensaje: `Vigilando: ${nombres}. Resumen cada día a las ${config.resumenHora} a. m.`,
    nivel: 'bien',
    tipo: 'resumen',
  })

  // Railway manda SIGTERM al desplegar otra versión: se deja de esperar y se sale ya
  const detener = () => {
    parar = true
    clearTimeout(espera)
    despertar()
  }
  process.on('SIGTERM', detener)
  process.on('SIGINT', detener)

  while (!parar) {
    const inicio = Date.now()
    try {
      const revision = await revisar(fuentes, config)
      const { lecturas } = revision
      // La primera revisión queda en el registro (Railway › Deploy Logs) para ver que cada fuente lee bien
      if (vueltas === 0) imprimir(revision, config)
      for (const a of vigilante.evaluar(lecturas)) {
        console.log(`[${a.nivel}] ${a.titulo} — ${a.mensaje}`)
        await enviar(a)
      }
      const ahora = enColombia()
      if (ahora.hora === config.resumenHora && ultimoResumen !== ahora.dia) {
        ultimoResumen = ahora.dia
        await enviar(vigilante.resumen())
      }
      if (++vueltas % 60 === 1) console.log(`Revisión ${vueltas}: ${lecturas.length} lecturas.`)
    } catch (e) {
      // No debería pasar (cada fuente se cuida sola); si pasa, se sigue en la próxima vuelta
      console.error(`La revisión falló (${motivoDe(e)}); se intenta otra vez en ${config.cadaSegundos} s.`)
    }
    if (parar) break
    await new Promise((r) => {
      despertar = r
      espera = setTimeout(r, Math.max(1000, cada - (Date.now() - inicio)))
    })
  }
  console.log('Vigía apagado.')
}

async function main() {
  const config = configDesde()
  const fuentes = armarFuentes(config)
  if (!fuentes.length) {
    console.error('No hay nada que vigilar: poner RAILWAY_TOKEN, VIGIA_DATABASE_URL, EVE_API_URL o EVE_WEB_URL (ver vigia/README.md).')
    process.exit(1)
  }
  let codigo = 0
  try {
    if (process.argv.includes('--una-vez')) codigo = await unaVez(fuentes, config)
    else await siempre(fuentes, config)
  } finally {
    await Promise.allSettled(fuentes.map((f) => f.cerrar?.()))
  }
  process.exit(codigo)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
