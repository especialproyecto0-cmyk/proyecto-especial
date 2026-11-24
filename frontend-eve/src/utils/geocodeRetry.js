// Pedagogía › Ubicar Líderes: qué decir de las direcciones que Google no encontró (hallazgo n.º 23, punto 72).
// «Reintentar» solo vuelve a pedir las que se intentaron hace más de un día y menos de 3 veces: cada intento se paga.
// Las demás se explican: las de 3 veces hay que corregirlas; las de hace menos de un día, mañana.
export function failedSummary(status) {
  const failed = Math.max(0, status?.failed ?? 0)
  const needFix = Math.min(Math.max(0, status?.needFix ?? 0), failed)
  const later = Math.min(Math.max(0, status?.retryLater ?? 0), failed - needFix)
  const retryable = failed - needFix - later
  const notes = []
  if (needFix)
    notes.push(needFix === 1 ? '1 ya se intentó 3 veces: hay que corregirla.' : `${needFix} ya se intentaron 3 veces: hay que corregirlas.`)
  if (later)
    notes.push(
      later === 1
        ? '1 se intentó hace menos de un día: se puede reintentar mañana.'
        : `${later} se intentaron hace menos de un día: se pueden reintentar mañana.`,
    )
  const retryLabel = retryable === failed ? 'Reintentar' : retryable === 1 ? 'Reintentar la otra' : `Reintentar las otras ${retryable}`
  return { failed, retryable, notes, retryLabel }
}
