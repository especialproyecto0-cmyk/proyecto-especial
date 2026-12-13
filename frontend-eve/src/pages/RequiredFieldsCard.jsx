import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { changeNotice, cleanRequired, FIELD_INFO, GROUP_INFO, ownText, REQUIRED_FIELD_KEYS, requiredText } from '../utils/requiredFields.js'
import { titleCaseName } from '../utils/homeSummary.js'
import PersonLink from './PersonLink.jsx'
import OwnFieldsSheet from './OwnFieldsSheet.jsx'

// «Campos obligatorios al digitar afiliados» (Cargas › Digitadores › Equipo, punto 86 de docs/contexto.md).
// Plegada en una línea, como el modo discreto, para que no estorbe: dice qué se pide hoy. «Cambiar»
// pide el código de seguridad de la campaña (es delicado) y abre los interruptores: uno por campo
// para los coordinadores (con sus ayudantes), los líderes que digitan su propia gente (punto 92) y
// los digitadores. Cada cambio se guarda solo, con el mismo código, y queda en el Historial. Abajo,
// «A la medida de cada persona» (punto 92). Al cerrar, el código se olvida.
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

// changed: un número que cambia cuando se guardaron campos a la medida desde otra parte (Equipo)
// onChanged: avisa cuando se cambian aquí, para que la lista de al lado se ponga al día
export default function RequiredFieldsCard({ withCoordinators = true, changed = 0, onChanged }) {
  const [confirm, confirmDialog] = useConfirm()
  const [saved, setSaved] = useState(null) // { coordinator: [], digitizer: [] }
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const code = useRef('')
  // El mismo código, para «A la medida de cada persona» (se olvida al cerrar)
  const [openCode, setOpenCode] = useState('')
  // Cuántos van a su medida (la línea plegada: «A la medida de cada persona · N · Ver»)
  const [ownTotal, setOwnTotal] = useState(0)
  const loadOwnTotal = useCallback(() => {
    api
      .get('/digitizers/required-fields/people', { params: { offset: 0 } })
      .then((res) => setOwnTotal(res.data.counts?.total ?? res.data.total ?? 0))
      .catch(() => {})
  }, [])
  useEffect(() => {
    loadOwnTotal()
  }, [loadOwnTotal, changed])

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

  const groups = withCoordinators ? ['coordinator', 'leader', 'digitizer'] : ['digitizer']

  function close() {
    setOpen(false)
    code.current = ''
    setOpenCode('')
    loadOwnTotal()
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
    setOpenCode(code.current)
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
          {ownTotal > 0 && !open && (
            <span className="block">
              A la medida de cada persona · <b className="text-ink">{ownTotal.toLocaleString('es-CO')}</b> ·{' '}
              <button type="button" onClick={unlock} disabled={saved === null} className="font-semibold text-accent">
                Ver
              </button>
            </span>
          )}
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
          <OwnPeople
            saved={saved}
            code={openCode}
            withCoordinators={withCoordinators}
            onChanged={() => {
              loadOwnTotal()
              onChanged?.()
            }}
          />
        </div>
      )}
      {confirmDialog}
    </section>
  )
}

// «A la medida de cada persona» (punto 92): a quiénes se les pide algo distinto que a su grupo, con
// «Cambiar» y «Volver a lo de todos» (con el mismo código con que se abrió la tarjeta). Se ponen
// desde Coordinadores, Líderes que digitan o Equipo, marcándolos y tocando «Campos obligatorios…».
const SHOWN = 5

function OwnPeople({ saved, code, withCoordinators, onChanged }) {
  const [page, setPage] = useState(null)
  const [rows, setRows] = useState([])
  const [all, setAll] = useState(false)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(
    (offset = 0) =>
      api
        .get('/digitizers/required-fields/people', { params: { q: query || undefined, offset } })
        .then((res) => {
          setPage(res.data)
          setRows((prev) => (offset ? [...prev, ...res.data.rows] : res.data.rows))
          setError('')
        })
        .catch(() => setError('No se pudo traer la lista de personas a su medida.')),
    [query],
  )
  useEffect(() => {
    const t = setTimeout(() => load(0), query ? 300 : 0)
    return () => clearTimeout(t)
  }, [load, query])

  async function backToAll(row) {
    try {
      await api.post('/digitizers/required-fields/people', { specialCode: code, group: row.group, cedulas: [row.cedula], fields: {} })
      setNotice(`Listo: ${titleCaseName(row.name)} vuelve a lo de todos.`)
      load(0)
      onChanged?.()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar.')
    }
  }

  const total = page?.total ?? 0
  const shown = all || query ? rows : rows.slice(0, SHOWN)
  const where = withCoordinators ? 'Coordinadores, Líderes que digitan o Equipo' : 'Equipo'
  return (
    <section aria-labelledby="own-people-title" className="mt-4 border-t border-hairline pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="own-people-title" className="text-[15px] font-semibold text-ink">
          A la medida de cada persona{page ? ` · ${(page.counts?.total ?? total).toLocaleString('es-CO')}` : ''}
        </h4>
        {!query && total > SHOWN && (
          <button type="button" onClick={() => setAll((v) => !v)} className="min-h-10 text-[14px] font-semibold text-accent">
            {all ? 'Ver menos' : `Ver los ${total.toLocaleString('es-CO')}`}
          </button>
        )}
      </div>
      <p className="text-[13px] text-ink-2">
        A estas personas se les pide algo distinto que a su grupo; lo demás sigue como su columna. Para poner a alguien a su medida: márcalo
        en {where} y toca «Campos obligatorios…». El ayudante sigue lo de su coordinador.
      </p>
      {(page?.counts?.total ?? 0) > 12 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nombre…"
          aria-label="Buscar entre los que van a su medida"
          className="mt-2 h-11 w-full max-w-md rounded-card-sm border border-hairline bg-field px-3 text-[15px]"
        />
      )}
      {notice && (
        <p role="status" className="mt-2 rounded-card-sm border border-ok/40 bg-ok/10 px-3 py-2 text-[14px] text-ink">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-bad">
          {error}
        </p>
      )}
      {page && total === 0 && <p className="mt-2 text-[14px] text-ink-2">{query ? 'Nadie con ese nombre.' : 'Nadie todavía.'}</p>}
      <ul className="mt-2 space-y-2">
        {shown.map((row) => (
          <li key={`${row.group}-${row.cedula}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card-sm bg-field px-3 py-2.5">
            <PersonLink cedula={row.cedula} className="font-semibold text-[15px]">
              {titleCaseName(row.name)}
            </PersonLink>
            <span className="text-[13px] text-ink-2">{GROUP_INFO[row.group]?.label ?? ''}</span>
            <span className="min-w-[200px] flex-1 text-[14px] text-ink">{ownText(row.own)}</span>
            <button
              type="button"
              onClick={() => setEditing(row)}
              className="min-h-9 rounded-full border border-hairline bg-surface px-3 text-[13px] text-ink"
            >
              Cambiar
            </button>
            <button type="button" onClick={() => backToAll(row)} className="min-h-9 px-2 text-[13px] font-semibold text-accent">
              Volver a lo de todos
            </button>
          </li>
        ))}
      </ul>
      {(all || query) && rows.length < total && (
        <button type="button" onClick={() => load(rows.length)} className="mt-2 min-h-10 text-[14px] font-semibold text-accent">
          Ver más
        </button>
      )}
      {editing && (
        <OwnFieldsSheet
          group={editing.group}
          cedulas={[editing.cedula]}
          names={[editing.name]}
          groupList={saved?.[editing.group] ?? []}
          current={editing.own}
          code={code}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            setNotice(`Listo: se guardaron los campos de ${titleCaseName(editing.name)}.`)
            load(0)
            onChanged?.()
          }}
        />
      )}
    </section>
  )
}
