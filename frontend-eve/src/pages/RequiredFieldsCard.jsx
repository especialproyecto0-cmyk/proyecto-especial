import { useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { changeNotice, cleanRequired, FIELD_INFO, GROUP_INFO, REQUIRED_FIELD_KEYS, requiredText } from '../utils/requiredFields.js'

// «Campos obligatorios al digitar afiliados» (Cargas › Digitadores › Equipo, punto 86 de docs/contexto.md).
// Plegada en una línea, como el modo discreto, para que no estorbe: dice qué se pide hoy. «Cambiar»
// pide el código de seguridad de la campaña (es delicado) y abre los interruptores: uno por campo
// para los coordinadores (con sus ayudantes) y otro para los digitadores. Cada cambio se guarda
// solo, con el mismo código, y queda en el Historial. Al cerrar, el código se olvida.
// withCoordinators: si la campaña tiene coordinadores que digitan (si no, solo la columna de digitadores).

const small =
  'min-h-[44px] rounded-full border border-hairline bg-surface px-4 text-[14px] font-medium text-ink hover:bg-field disabled:opacity-50'

function Switch({ on, label, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      disabled={disabled}
      className="flex h-11 w-14 items-center justify-center disabled:opacity-50"
    >
      <span className={`relative block h-6 w-11 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-gray-300'}`}>
        <span
          className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`}
        />
      </span>
    </button>
  )
}

export default function RequiredFieldsCard({ withCoordinators = true }) {
  const [confirm, confirmDialog] = useConfirm()
  const [saved, setSaved] = useState(null) // { coordinator: [], digitizer: [] }
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const code = useRef('')

  useEffect(() => {
    let alive = true
    api
      .get('/digitizers/required-fields')
      .then((res) => alive && setSaved(res.data))
      .catch(() => alive && setError('No se pudieron leer los campos obligatorios. Recarga la página.'))
    return () => {
      alive = false
    }
  }, [])

  const groups = withCoordinators ? ['coordinator', 'digitizer'] : ['digitizer']

  function close() {
    setOpen(false)
    code.current = ''
  }

  async function unlock() {
    setError('')
    const data = await confirm({
      title: 'Cambiar los campos obligatorios',
      message: 'Es delicado: cambia lo que se le pide a quien digita. Escribe el código de seguridad de la campaña para abrirlo.',
      confirmLabel: 'Abrir',
      code: true,
      action: async (specialCode) => {
        const res = await api.post('/digitizers/required-fields/open', { specialCode })
        code.current = specialCode
        return res.data
      },
    })
    if (!data) return
    setSaved(data)
    setNotice('')
    setOpen(true)
  }

  async function toggle(group, key, on) {
    if (busy || !saved) return
    const list = cleanRequired(on ? [...saved[group], key] : saved[group].filter((k) => k !== key))
    setBusy(true)
    setError('')
    try {
      const res = await api.patch('/digitizers/required-fields', { specialCode: code.current, [group]: list })
      setSaved(res.data)
      setNotice(changeNotice(group, key, on))
    } catch (err) {
      setNotice('')
      // El código cambió mientras estaba abierta, o se acabaron los intentos: se cierra y hay que volver a abrir
      if (err.response?.status === 400 || err.response?.status === 429) close()
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setBusy(false)
    }
  }

  const summary = saved ? groups.map((group) => `${GROUP_INFO[group].label}: ${requiredText(saved[group])}`).join(' · ') : 'Cargando…'

  return (
    <section aria-label="Campos obligatorios al digitar afiliados" className="rounded-card bg-surface shadow-card-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <p className="min-w-0 flex-1 text-[14px] text-ink-2">
          <span className="font-semibold text-ink">Campos obligatorios al digitar afiliados</span>
          <span className="block sm:inline">
            <span className="hidden sm:inline"> · </span>
            {summary}
          </span>
        </p>
        <button type="button" aria-expanded={open} onClick={open ? close : unlock} disabled={saved === null} className={small}>
          {open ? 'Cerrar ▴' : 'Cambiar ▾'}
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className="mx-4 mb-3 flex items-start gap-2 rounded-card-sm border border-ok/40 bg-ok/10 px-3 py-2 text-[14px] text-ink"
        >
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso" className="h-6 w-6 text-lg leading-none text-ink-2">
            ×
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mx-4 mb-3 text-[13px] text-bad">
          {error}
        </p>
      )}

      {open && saved && (
        <div className="border-t border-hairline px-4 pb-4 pt-3">
          <p className="text-[13px] text-ink-2">
            Lo que prendas aquí no se puede dejar vacío al guardar un afiliado. Cédula, nombres y apellidos siempre son obligatorios.
          </p>
          <table className="mt-2 w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-hairline">
                <th scope="col" className="py-2 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
                  Campo
                </th>
                {groups.map((group) => (
                  <th key={group} scope="col" className="py-2 text-center text-[12px] font-semibold uppercase tracking-wide text-ink-2">
                    {GROUP_INFO[group].label}
                    <span className="block text-[12px] font-normal normal-case tracking-normal">{GROUP_INFO[group].sub}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {REQUIRED_FIELD_KEYS.map((key) => (
                <tr key={key} className="border-b border-hairline/60 last:border-0">
                  <th scope="row" className="py-1 text-[15px] font-normal text-ink">
                    {FIELD_INFO[key].label}
                  </th>
                  {groups.map((group) => {
                    const on = saved[group].includes(key)
                    return (
                      <td key={group} className="py-1">
                        <div className="flex items-center justify-center gap-1">
                          <Switch
                            on={on}
                            disabled={busy}
                            label={`${FIELD_INFO[key].label} obligatorio para los ${GROUP_INFO[group].who}`}
                            onChange={(next) => toggle(group, key, next)}
                          />
                          <span className={`w-6 text-[13px] ${on ? 'text-ink' : 'text-ink-2'}`}>{on ? 'Sí' : 'No'}</span>
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[13px] text-ink-2">
            Lo que ya está guardado no cambia. Las cargas por Excel tampoco. Sin señal se pide igual; la foto, como siempre, no se guarda
            sin señal.
          </p>
        </div>
      )}
      {confirmDialog}
    </section>
  )
}
