// Motivos (opcionales) al eliminar un afiliado desde su ficha o con una lista de
// cédulas. Mismos valores que REMOVAL_REASONS en
// backend-eve/src/affiliates/affiliate-removals.service.ts: quedan en el rastro
// de eliminados y los ve quien verifique si esa cédula vuelve a entrar.
export const REMOVAL_REASON_OPTIONS = [
  { value: 'fallecio', label: 'Falleció' },
  { value: 'no_vive_aqui', label: 'No vive aquí' },
  { value: 'otro_compromiso', label: 'Otro compromiso o no quiere participar' },
  { value: 'no_ubicado', label: 'No lo ubican' },
  { value: 'repetido', label: 'Repetido o error' },
  { value: 'otro', label: 'Otro' },
]

export const REMOVAL_NOTE_MAX = 300

// Lo que se manda al servidor: solo lo que se llenó
export function removalBody(reason, note) {
  const body = {}
  if (reason) body.reason = reason
  const clean = String(note ?? '')
    .trim()
    .replace(/\s+/g, ' ')
  if (clean) body.note = clean.slice(0, REMOVAL_NOTE_MAX)
  return body
}
