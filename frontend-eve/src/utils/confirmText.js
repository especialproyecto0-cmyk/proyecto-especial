// Una pregunta de una sola frase larga ("¿Quitar a Ana sus 3 líderes? Dejará de
// ver…") partida para la ventana de la app (ver ConfirmDialog): la pregunta
// como título y lo demás como explicación.
export function splitQuestion(text) {
  const s = String(text ?? '').trim()
  const end = s.indexOf('?')
  if (end === -1 || end === s.length - 1) return { title: s, message: '' }
  return { title: s.slice(0, end + 1), message: s.slice(end + 1).trim() }
}
