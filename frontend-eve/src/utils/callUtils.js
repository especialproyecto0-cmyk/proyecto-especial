// Mismos códigos y mismo orden que CALL_RESULT_LABELS en call-log.entity.ts (backend) —
// si se agrega un resultado nuevo, hay que agregarlo en los dos lados.
export const CALL_RESULT_OPTIONS = [
  { value: 'no_contesta', label: 'No contestó', className: 'bg-gray-100 text-gray-700' },
  { value: 'no_conoce_candidato', label: 'No conoce al candidato', className: 'bg-yellow-100 text-yellow-800' },
  { value: 'grosero', label: 'Grosero / maltrato', className: 'bg-red-100 text-red-800' },
  { value: 'otro_compromiso', label: 'Tiene otro compromiso', className: 'bg-orange-100 text-orange-800' },
  { value: 'confirmado', label: 'Confirmado — sí apoya', className: 'bg-green-100 text-green-800' },
  { value: 'numero_equivocado', label: 'Número equivocado o no existe', className: 'bg-gray-100 text-gray-500' },
  { value: 'buzon', label: 'Buzón de voz / no suena', className: 'bg-gray-100 text-gray-600' },
  { value: 'no_molestar', label: 'Pidió que no lo llamen más', className: 'bg-red-100 text-red-700' },
  { value: 'volver_a_llamar', label: 'Volver a llamar después', className: 'bg-blue-100 text-blue-800' },
  { value: 'otro', label: 'Otro', className: 'bg-gray-100 text-gray-600' },
]

export const CALL_RESULT_LABEL = Object.fromEntries(CALL_RESULT_OPTIONS.map((r) => [r.value, r.label]))
export const CALL_RESULT_CLASS = Object.fromEntries(CALL_RESULT_OPTIONS.map((r) => [r.value, r.className]))
