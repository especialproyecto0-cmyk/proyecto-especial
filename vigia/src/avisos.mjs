// Los avisos al celular, con ntfy (https://ntfy.sh: app gratis para Android y iPhone). El vigía publica en un tema
// privado (un nombre largo al azar, en NTFY_TEMA) y la app del celular, suscrita a ese tema, muestra el aviso.
// Se manda en JSON para que las tildes y los emojis lleguen bien. Los mensajes nunca llevan datos de personas.

const PRIORIDAD = { critico: 5, aviso: 4, bien: 3, resumen: 2 }
const ETIQUETAS = { critico: ['rotating_light'], aviso: ['warning'], bien: ['white_check_mark'] }

export function crearAvisos({ url = 'https://ntfy.sh', tema, token, fetchImpl = fetch, log = console } = {}) {
  return async function enviar({ titulo, mensaje, nivel, tipo }) {
    if (!tema) {
      // Sin tema: solo se escribe en el registro (para probar en local)
      log.log(`[aviso] ${titulo} — ${mensaje}`)
      return true
    }
    const body = {
      topic: tema,
      title: titulo,
      message: mensaje,
      priority: tipo === 'resumen' ? PRIORIDAD.resumen : (PRIORIDAD[nivel] ?? 3),
      tags: ETIQUETAS[nivel] ?? [],
    }
    try {
      const r = await fetchImpl(url.replace(/\/$/, ''), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      })
      if (!r.ok) log.error(`[aviso] ntfy respondió ${r.status}; no llegó: ${titulo}`)
      return r.ok
    } catch (e) {
      log.error(`[aviso] no se pudo mandar (${e?.name ?? 'error'}): ${titulo}`)
      return false
    }
  }
}
