// Las reglas del vigía: con las lecturas de cada minuto decide en qué nivel está cada cosa (bien, aviso, crítico) y
// qué avisos mandar. No sabe de dónde salen las lecturas (Railway, Postgres, la web): eso lo arman las fuentes.
//
// Una lectura: { id, nombre, valor, unidad?, detalle?, aviso?, critico?, menorEsPeor?, sostenido?, usado?, total? }
//   - valor: el número que se compara con aviso y crítico (un porcentaje, segundos, milisegundos…).
//   - sostenido: cuántas lecturas seguidas tienen que pasar el límite para avisar (CPU 5, respuesta 3…).
//   - usado y total (MB): para calcular en cuántos días se llena (el disco).
// O una falla de una fuente: { id: 'fuente.railway', nombre: 'Railway', error: 'HTTP 401', avisarTras?, nivelFalla? }.

export const NIVEL = { 'sin-dato': -1, bien: 0, aviso: 1, critico: 2 }
const HORA = 60 * 60 * 1000

// Si la fuente no responde, se avisa después de tantas lecturas seguidas sin dato (5 = 5 minutos)
export const FALLAS_PARA_AVISAR = 5

export function nivelDe(valor, { aviso, critico, menorEsPeor = false } = {}) {
  if (valor == null || Number.isNaN(Number(valor))) return 'sin-dato'
  const pasa = (limite) => limite != null && (menorEsPeor ? valor <= limite : valor >= limite)
  if (pasa(critico)) return 'critico'
  if (pasa(aviso)) return 'aviso'
  return 'bien'
}

// El nivel que se sostiene en las últimas n lecturas (el menor de ellas): un pico de un minuto no avisa
export function nivelSostenido(niveles, n = 1) {
  if (n <= 1) return niveles.at(-1) ?? 'sin-dato'
  if (niveles.length < n) return 'bien'
  return niveles.slice(-n).reduce((min, x) => (NIVEL[x] < NIVEL[min] ? x : min))
}

// En cuántos días se llena, con lo que creció en las últimas horas ([{ t, usado }]); null si no crece
export function diasParaLlenar(historia, total, ahora = Date.now(), ventanaHoras = 6) {
  const desde = ahora - ventanaHoras * HORA
  const puntos = historia.filter((p) => p.t >= desde && p.usado != null)
  if (puntos.length < 2 || !total) return null
  const [a, b] = [puntos[0], puntos.at(-1)]
  const horas = (b.t - a.t) / HORA
  if (horas < 0.5) return null
  const porHora = (b.usado - a.usado) / horas
  if (porHora <= 0) return null
  return (total - b.usado) / porHora / 24
}

const numero = (n, decimales = 0) => Number(n).toLocaleString('es-CO', { maximumFractionDigits: decimales })

function cuantosDias(dias) {
  const n = Math.round(dias)
  if (dias < 1) return 'menos de un día'
  return n === 1 ? '~1 día' : `~${numero(n)} días`
}

export function textoValor(l) {
  if (l.detalle) return l.detalle
  if (l.unidad === '%') return `al ${numero(l.valor)} %`
  if (l.unidad) return `${numero(l.valor, 1)} ${l.unidad}`
  return numero(l.valor, 1)
}

const TITULO = { aviso: '⚠ Aviso', critico: '🚨 Crítico', bien: '✅ Normal otra vez' }

export class Vigilante {
  constructor({ recordarCadaMs = 2 * HORA, ahora = () => Date.now() } = {}) {
    this.recordarCadaMs = recordarCadaMs
    this.ahora = ahora
    this.estado = new Map() // id → { niveles, historia, enviado, enviadoEn, fallas, peor, ultima }
  }

  #de(id) {
    if (!this.estado.has(id))
      this.estado.set(id, { niveles: [], historia: [], enviado: 'bien', enviadoEn: 0, fallas: 0, peor: 'bien', ultima: null })
    return this.estado.get(id)
  }

  // Las lecturas de una vuelta → los avisos que hay que mandar
  evaluar(lecturas) {
    const ahora = this.ahora()
    const avisos = []
    for (const l of lecturas) {
      const s = this.#de(l.id)
      let nivel
      let lectura = l
      if (l.error) {
        s.fallas++
        nivel = s.fallas >= (l.avisarTras ?? FALLAS_PARA_AVISAR) ? (l.nivelFalla ?? 'aviso') : s.enviado
        lectura = { ...l, detalle: `no responde en las últimas ${s.fallas} revisiones (${l.error})` }
      } else {
        s.fallas = 0
        s.niveles.push(nivelDe(l.valor, l))
        if (s.niveles.length > 60) s.niveles.shift()
        if (l.usado != null) {
          s.historia.push({ t: ahora, usado: l.usado })
          while (s.historia.length && s.historia[0].t < ahora - 24 * HORA) s.historia.shift()
        }
        nivel = nivelSostenido(s.niveles, l.sostenido ?? 1)
        if (nivel === 'sin-dato') continue
      }
      s.ultima = lectura
      if (NIVEL[nivel] > NIVEL[s.peor]) s.peor = nivel

      const cambio = nivel !== s.enviado
      const recordar = !cambio && nivel !== 'bien' && ahora - s.enviadoEn >= this.recordarCadaMs
      if (cambio || recordar) {
        avisos.push(this.#mensaje(lectura, nivel, s, recordar ? 'recordar' : cambio && nivel === 'bien' ? 'normal' : 'nuevo', ahora))
        s.enviado = nivel
        s.enviadoEn = ahora
      }
    }
    return avisos
  }

  #mensaje(l, nivel, s, tipo, ahora) {
    let mensaje = `${l.nombre}: ${textoValor(l)}.`
    if (l.usado != null && l.total) {
      const dias = diasParaLlenar(s.historia, l.total, ahora)
      if (dias != null && dias < 60) mensaje += ` A este ritmo se llena en ${cuantosDias(dias)}.`
    }
    if (tipo === 'recordar') mensaje += ' Sigue igual.'
    return { id: l.id, nivel, tipo, titulo: `${TITULO[nivel]}: ${l.nombre}`, mensaje }
  }

  // El resumen del día: lo que estuvo cerca o pasó, y cómo está ahora. Vuelve a empezar la cuenta.
  resumen() {
    const lineas = []
    let peor = 'bien'
    for (const s of this.estado.values()) {
      if (!s.ultima) continue
      if (NIVEL[s.peor] > NIVEL[peor]) peor = s.peor
      if (s.peor !== 'bien')
        lineas.push(
          `${s.peor === 'critico' ? '🚨' : '⚠'} ${s.ultima.nombre}: llegó a ${s.peor === 'critico' ? 'crítico' : 'aviso'}; ahora ${textoValor(s.ultima)}.`,
        )
      s.peor = s.enviado
    }
    const titulo = peor === 'bien' ? '✅ Resumen del día: todo bien' : `${peor === 'critico' ? '🚨' : '⚠'} Resumen del día`
    const mensaje = lineas.length ? lineas.join('\n') : 'Nada estuvo cerca de sus límites en las últimas 24 horas.'
    return { id: 'resumen', nivel: peor, tipo: 'resumen', titulo, mensaje }
  }
}
