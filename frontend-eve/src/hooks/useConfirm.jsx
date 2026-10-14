import { useCallback, useState } from 'react'
import ConfirmDialog from '../pages/ConfirmDialog.jsx'

// Pregunta "¿Seguro?" con el diálogo de la app (ver ConfirmDialog), en vez de
// confirm() del navegador:
//   const [confirm, confirmDialog] = useConfirm()
//   if (!(await confirm({ title, message, confirmLabel, danger: true }))) return
// …y {confirmDialog} en lo que se pinta.
function useConfirm() {
  const [request, setRequest] = useState(null)
  const confirm = useCallback((options) => new Promise((resolve) => setRequest({ options, resolve })), [])

  function answer(value) {
    request.resolve(value)
    setRequest(null)
  }

  const dialog = request ? <ConfirmDialog {...request.options} onConfirm={() => answer(true)} onCancel={() => answer(false)} /> : null
  return [confirm, dialog]
}

export default useConfirm
