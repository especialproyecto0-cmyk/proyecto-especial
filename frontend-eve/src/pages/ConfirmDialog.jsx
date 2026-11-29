import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'

// Pregunta de confirmación de la app, en vez de confirm() / prompt() del
// navegador (que arriba muestran la dirección de la página,
// "eve-sigma-five.vercel.app dice", y se ven feos). Úsala con useConfirm
// (hooks/useConfirm.jsx).
// Va directo al <body>: el menú lateral se abre con un transform, y un "fixed"
// adentro quedaría del ancho del menú en vez de cubrir la pantalla.
// danger: el botón de confirmar en rojo (quitar, borrar). Botones en píldora y el rojo de EVE (punto 79).
//
// Para los borrados que piden el código de seguridad, todo pasa aquí mismo:
// - code: pide el código de la campaña dentro de la ventana (true, o el texto
//   de la etiqueta);
// - action(code): lo hace la ventana ("Borrando…"); si el servidor lo rechaza
//   (ej. código incorrecto) dice por qué sin cerrarse;
// - done(resultado): el texto del final ("Listo. Se borraron…"), con un botón
//   «Listo».
// onConfirm recibe lo que devolvió action (o el código, si no hay action).
// overFicha: abierta desde la ficha de una persona: va encima de ella (ver Sheet).
function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancelar',
  danger = false,
  code = false,
  action,
  busyLabel = 'Un momento…',
  done,
  onConfirm,
  onCancel,
  overFicha = false,
}) {
  const id = useId()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Al terminar: { text, result } — la ventana muestra el resultado
  const [finished, setFinished] = useState(null)
  const needsCode = Boolean(code)

  // Escape y tocar afuera cierran, salvo mientras trabaja
  function close() {
    if (busy) return
    if (finished) onConfirm(finished.result)
    else onCancel()
  }
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || busy) return
      if (finished) onConfirm(finished.result)
      else onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, finished, onConfirm, onCancel])

  async function submit(e) {
    e.preventDefault()
    if (busy || (needsCode && !value.trim())) return
    const answer = needsCode ? value.trim() : true
    if (!action) return onConfirm(answer)
    setBusy(true)
    setError('')
    try {
      const result = await action(needsCode ? value.trim() : undefined)
      const text = done?.(result)
      if (text) {
        setFinished({ text, result: result ?? true })
        setBusy(false)
      } else {
        onConfirm(result ?? true)
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'No se pudo. Revisa tu conexión e inténtalo de nuevo.')
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className={`fixed inset-0 bg-black/50 flex items-center justify-center ${overFicha ? 'z-[1260]' : 'z-[70]'} p-4`}
      data-over-ficha={overFicha || undefined}
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        className="bg-surface rounded-card shadow-card p-5 max-w-sm w-full"
        onClick={(e) => e.stopPropagation()}
      >
        {finished ? (
          <>
            <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
              Listo
            </p>
            <p id={`${id}-text`} role="status" className="text-sm text-ink-2 mt-1.5 whitespace-pre-line">
              {finished.text}
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => onConfirm(finished.result)}
              className="mt-5 w-full h-11 px-4 rounded-full bg-accent hover:bg-accent-hover text-white text-[15px] font-semibold"
            >
              Listo
            </button>
          </>
        ) : (
          <form onSubmit={submit}>
            <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
              {title}
            </p>
            {message && (
              <p id={`${id}-text`} className="text-sm text-ink-2 mt-1.5 whitespace-pre-line">
                {message}
              </p>
            )}
            {needsCode && (
              <label className="block mt-4 text-[13px] text-ink-2">
                {typeof code === 'string' ? code : 'Código de seguridad de la campaña'}
                <input
                  type="password"
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value)
                    setError('')
                  }}
                  autoComplete="off"
                  autoFocus
                  disabled={busy}
                  aria-invalid={!!error}
                  className="mt-1 w-full h-11 rounded-card-sm border border-hairline bg-field px-3 text-base tracking-widest text-ink focus:outline-none focus:ring-2 focus:ring-accent/40"
                />
              </label>
            )}
            {error && (
              <p role="alert" className="mt-2 text-[13px] text-bad">
                {error}
              </p>
            )}
            <div className="flex gap-2 mt-5">
              <button
                type="button"
                autoFocus={!needsCode}
                disabled={busy}
                onClick={onCancel}
                className="h-11 px-4 rounded-full border border-hairline bg-surface text-[15px] font-medium text-ink hover:bg-field disabled:opacity-50"
              >
                {cancelLabel}
              </button>
              <button
                type="submit"
                disabled={busy || (needsCode && !value.trim())}
                className={`flex-1 h-11 px-4 rounded-full text-white text-[15px] font-semibold disabled:opacity-50 ${
                  danger ? 'bg-bad hover:brightness-90' : 'bg-accent hover:bg-accent-hover'
                }`}
              >
                {busy ? busyLabel : confirmLabel}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  )
}

export default ConfirmDialog
