// El resumen de una prueba de carga, en texto para el registro de Railway: por acción, por tipo, por nivel del
// quiebre, por hora del aguante y lo que se acepta. Sin dependencias de k6 (las pruebas de Node lo revisan).
import { ACCIONES, horaDelAguante, nivelesDelQuiebre } from './escenarios.js'

// Números a la colombiana sin Intl (k6 no lo trae completo): 12.345 y 0,25
export function numero(x, decimales = 0) {
  if (x == null || Number.isNaN(Number(x))) return '—'
  const [entero, dec] = Math.abs(Number(x)).toFixed(decimales).split('.')
  const conPuntos = entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${Number(x) < 0 ? '-' : ''}${conPuntos}${dec ? `,${dec}` : ''}`
}
const ms = (x) => (x == null ? '—' : numero(x))
const pct = (x) => (x == null ? '—' : `${numero(x * 100, 2)} %`)
const col = (texto, ancho, derecha = true) => {
  const t = String(texto)
  if (t.length >= ancho) return t.slice(0, ancho)
  return derecha ? t.padStart(ancho) : t.padEnd(ancho)
}
function duracion(msTotal) {
  const s = Math.round(msTotal / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h} h ${m} min` : `${m} min ${s % 60} s`
}

// Las líneas de una tabla de tiempos: [texto, duración (trend), fallas (rate)]
function tabla(titulo, filas) {
  const lineas = [
    titulo,
    `${col('', 40, false)}${col('cuántas', 9)}${col('p50', 8)}${col('p95', 8)}${col('p99', 8)}${col('máx', 9)}${col('fallas', 10)}`,
  ]
  for (const [texto, t, f] of filas) {
    if (!t?.values?.count) continue
    const v = t.values
    lineas.push(
      `${col(texto, 40, false)}${col(numero(v.count), 9)}${col(ms(v.med), 8)}${col(ms(v['p(95)']), 8)}${col(ms(v['p(99)']), 8)}${col(ms(v.max), 9)}${col(pct(f?.values?.rate), 10)}`,
    )
  }
  return lineas.length > 2 ? lineas : []
}

// Lo que se acepta en el escenario (sin los umbrales que solo están para que salga cada acción en el resumen)
function aceptacion(metricas) {
  const lineas = []
  let todoBien = true
  for (const [nombre, m] of Object.entries(metricas)) {
    for (const [regla, r] of Object.entries(m.thresholds ?? {})) {
      if (regla === 'max>=0' || regla === 'rate>=0') continue
      if (!r.ok) todoBien = false
      lineas.push(`  ${r.ok ? '✓' : '✗'} ${nombre}: ${regla}`)
    }
  }
  return { lineas, todoBien }
}

export function resumen(data, nombre, env = {}) {
  const M = data.metrics ?? {}
  const v = (k) => M[k]?.values ?? {}
  const total = v('http_reqs').count ?? 0
  const segundos = (data.state?.testRunDurationMs ?? 0) / 1000
  const salida = [
    '',
    `===== Prueba de carga: ${nombre} =====`,
    `Duró ${duracion(data.state?.testRunDurationMs ?? 0)} · gente al máximo ${numero(v('vus_max').max ?? v('vus_max').value)} · ${numero(total)} pedidos (${numero(segundos ? total / segundos : 0, 1)} por segundo)`,
    `Fallas ${pct(v('http_req_failed').rate)} · 5xx o sin respuesta ${numero(v('errores_5xx').count ?? 0)} · 409 (ya existe) ${numero(v('conflictos_409').count ?? 0)} · 429 (frenados) ${numero(v('frenados_429').count ?? 0)}`,
    '',
    ...tabla(
      'Por acción (ms)',
      Object.entries(ACCIONES).map(([k, [texto]]) => [texto, M[`http_req_duration{accion:${k}}`], M[`http_req_failed{accion:${k}}`]]),
    ),
    '',
    ...tabla(
      'Por tipo (ms)',
      ['entrar', 'latido', 'diario', 'pesado'].map((t) => [t, M[`http_req_duration{tipo:${t}}`], null]),
    ),
  ]
  if (nombre === 'quiebre') {
    const filas = nivelesDelQuiebre(env).map((n) => [
      `${numero(n)} personas`,
      M[`http_req_duration{etapa:${n},tipo:diario}`],
      M[`http_req_failed{etapa:${n}}`],
    ])
    salida.push('', ...tabla('Quiebre: lo diario por nivel (ms); el último que aparece es donde se frenó', filas))
  }
  if (nombre === 'aguante') {
    const horas = Math.max(1, Number(horaDelAguante(data.state?.testRunDurationMs ?? 0)))
    const filas = []
    for (let h = 1; h <= horas; h++)
      filas.push([`hora ${h}`, M[`http_req_duration{hora:${h},tipo:diario}`], M[`http_req_failed{hora:${h}}`]])
    salida.push('', ...tabla('Aguante: lo diario por hora (ms)', filas))
  }
  const { lineas, todoBien } = aceptacion(M)
  salida.push('', 'Lo que se acepta:', ...(lineas.length ? lineas : ['  (este escenario no tiene límites)']), '')
  salida.push(resultado({ M, nombre, env, todoBien }), '')
  return salida.join('\n')
}

// La última línea: si corrió, si pasó y, en el quiebre, dónde se frenó
function resultado({ M, nombre, env, todoBien }) {
  if (!(M.iterations?.values?.count > 0)) return 'RESULTADO: NO CORRIÓ: k6 se detuvo antes de empezar (ver el motivo arriba)'
  if (nombre === 'quiebre') {
    const niveles = nivelesDelQuiebre(env)
    const falla = (k) => Object.values(M[k]?.thresholds ?? {}).some((r) => !r.ok)
    const frenado = niveles.find((n) => falla(`http_req_duration{etapa:${n},tipo:diario}`) || falla(`http_req_failed{etapa:${n}}`))
    if (frenado == null) return `RESULTADO: aguantó hasta el último nivel (${numero(niveles.at(-1))} personas) sin frenarse`
    const antes = niveles[niveles.indexOf(frenado) - 1]
    return `RESULTADO: se frenó con ${numero(frenado)} personas (p95 de lo diario > 2 s o fallas > 1 %); ${
      antes ? `aguantó bien hasta ${numero(antes)}` : 'no aguantó ni el primer nivel'
    }`
  }
  return todoBien ? 'RESULTADO: PASÓ' : 'RESULTADO: NO PASÓ (ver las líneas con ✗)'
}
