import { useCallback, useState } from 'react'
import ConfirmDialog from '../pages/ConfirmDialog.jsx'

// Pregunta "¿Seguro?" con el diálogo de la app (ver ConfirmDialog), en vez de
// confirm() del navegador:
//   const [confirm, confirmDialog] = useConfirm()
//   if (!(await confirm({ title, message, confirmLabel, danger: true }))) return
// …y {confirmDialog} en lo que se pinta.
//
// Un borrado con código de seguridad lo hace la ventana misma, y devuelve lo
// que respondió el servidor (o false si canceló):
//   const data = await confirm({ title, message, confirmLabel: 'Borrar', danger: true, code: true,
//     action: (specialCode) => api.delete(url, { data: { specialCode } }).then((r) => r.data),
//     done: (data) => `Se borraron ${data.deleted}.` })
//   if (!data) return
function useConfirm() {
  const [request, setRequest] = useState(null)
  const confirm = useCallback((options) => new Promise((resolve) => setRequest({ options, resolve })), [])

  function answer(value) {
    request.resolve(value)
    setRequest(null)
  }

  const dialog = request ? (
    <ConfirmDialog {...request.options} onConfirm={(value) => answer(value ?? true)} onCancel={() => answer(false)} />
  ) : null
  return [confirm, dialog]
}

export default useConfirm
