// Que EVE responda desde afuera: el servidor (Railway) y las pantallas (Vercel). Cuenta las veces seguidas que no
// responde y cuánto tarda. Solo pide la entrada (GET), sin sesión.

const motivoDe = (e) => (e?.name === 'TimeoutError' ? 'no contestó en 10 s' : (e?.cause?.code ?? e?.code ?? 'sin conexión'))

export function crearWeb(sitios, { limites }, { fetchImpl = fetch, ahora = () => performance.now() } = {}) {
  const fallas = new Map()
  return {
    id: 'web',
    nombre: 'EVE desde afuera',
    async leer() {
      const lecturas = []
      for (const { id, nombre, url } of sitios) {
        const t = ahora()
        let ok = false
        let motivo = ''
        try {
          const r = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000) })
          await r.arrayBuffer().catch(() => null)
          ok = r.status < 500
          if (!ok) motivo = `HTTP ${r.status}`
        } catch (e) {
          motivo = motivoDe(e)
        }
        const ms = ahora() - t
        const seguidas = ok ? 0 : (fallas.get(id) ?? 0) + 1
        fallas.set(id, seguidas)
        lecturas.push({
          id: `${id}.responde`,
          nombre,
          valor: seguidas,
          critico: limites.caido.veces,
          mal: !ok, // para «una vez»: no respondió aunque todavía no sea para avisar
          detalle: ok
            ? 'responde'
            : `no responde (${motivo}) ${seguidas === 1 ? 'en la última revisión' : `en las últimas ${seguidas} revisiones`}`,
        })
        if (ok)
          lecturas.push({
            id: `${id}.tiempo`,
            nombre: `${nombre}: tiempo de respuesta`,
            valor: ms,
            detalle: `tarda ${Math.round(ms).toLocaleString('es-CO')} ms`,
            ...limites.respuesta,
          })
      }
      return { lecturas, datos: {} }
    },
  }
}
