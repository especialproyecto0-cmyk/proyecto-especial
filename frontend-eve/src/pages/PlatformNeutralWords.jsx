import { useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { usualWords, wordsFrom } from '../utils/words.js'
import { Switch } from './PlatformDiscreet.jsx'

// Palabras neutras para la gente de calle, en el panel del Super Admin (punto 94, docs/adr/0023): su propio
// interruptor, aparte del modo discreto. Plegado en una línea debajo del modo discreto; «Cambiar» abre el
// interruptor, las palabras (de listas cerradas, para que las frases queden bien escritas), a quiénes les
// aplica y cómo lo ve un líder. Lo guarda el servidor en public.platform_settings (backend tenancy/neutral-words.ts).

const DONE_MS = 6000
// Lo que hoy dice la app, en el orden de las filas
const TODAY = {
  campaign: 'Campaña',
  coordinator: 'Coordinador',
  leader: 'Líder',
  affiliate: 'Afiliado',
  pedagogo: 'Pedagogo / pedagogía',
  votingPlace: 'Puesto de votación',
  table: 'Mesa',
  votes: 'Votos',
  electionDay: 'Día de elecciones',
}
const ROLE_NAMES = {
  coordinator: 'Coordinador',
  ayudante: 'Ayudante',
  leader: 'Líder',
  digitador: 'Digitador',
  llamador: 'Llamador',
  pedagogo: 'Pedagogo de líderes',
  pedagogo_afiliados: 'Pedagogo de afiliados',
  encargado_punto: 'Encargado de punto',
  reviewer: 'Revisor',
}
const cap = (text) => text[0].toUpperCase() + text.slice(1)
// Cómo se lee una opción: «Visitador / visitas» para el pedagogo, las demás con mayúscula
const optionLabel = (key, value) =>
  key === 'pedagogo' ? `${cap(value)} / ${wordsFrom({ pedagogo: value }).pedagogo.activity}` : cap(value)
const sameList = (a, b) => a.length === b.length && a.every((item) => b.includes(item))
const sameWords = (a, b) => Object.keys(TODAY).every((key) => a?.[key] === b?.[key])

// Así lo ve un líder: el título de su pantalla y una persona de su lista
function Preview({ choice }) {
  const w = wordsFrom(choice)
  const before = usualWords()
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium text-gray-800">Así lo ve un {w.leader.one}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-gray-50 p-3">
          <p className="text-xs text-gray-500">Arriba de su pantalla</p>
          <p className="text-base font-semibold text-gray-800">Mis {w.affiliate.Many}</p>
          <p className="text-xs text-gray-600">
            {w.leader.One} · 6 de 19 {w.affiliate.many} con foto
          </p>
        </div>
        <div className="rounded-lg bg-gray-50 p-3">
          <p className="text-xs text-gray-500">En cada persona</p>
          <p className="text-sm text-gray-800">
            <b>{w.votingPlace.Short}</b> · COLEGIO SAN JOSÉ · {w.table.One} 7
          </p>
          <p className="text-xs text-gray-500">
            Antes: {before.votingPlace.Short} · COLEGIO SAN JOSÉ · {before.table.One} 7
          </p>
        </div>
      </div>
    </div>
  )
}

export function NeutralWordsCard() {
  const [saved, setSaved] = useState(null)
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState({})
  const [roles, setRoles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [confirm, confirmDialog] = useConfirm()
  const doneTimer = useRef(null)

  function take(data) {
    setSaved(data)
    setChoice({ ...data.words })
    setRoles([...data.roles])
  }

  useEffect(() => {
    let alive = true
    api
      .get('/platform/neutral-words')
      .then(({ data }) => alive && take(data))
      .catch(() => alive && setError('No se pudieron leer las palabras neutras. Recarga la página.'))
    return () => {
      alive = false
      clearTimeout(doneTimer.current)
    }
  }, [])

  function flash(text) {
    clearTimeout(doneTimer.current)
    setDone(text)
    doneTimer.current = setTimeout(() => setDone(''), DONE_MS)
  }

  async function run(body, okText) {
    setBusy(true)
    setError('')
    try {
      take((await api.patch('/platform/neutral-words', body)).data)
      flash(okText)
    } catch (err) {
      setError(err.response?.data?.message ?? err.message ?? 'No se pudo guardar. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  const on = saved?.on === true
  const savedWords = wordsFrom(saved?.words)

  async function toggle(next) {
    const ok = await confirm(
      next
        ? {
            title: '¿Prender las palabras neutras?',
            message: [
              `• La gente de calle que marcaste deja de ver líder, coordinador, campaña, afiliado, votos y elecciones: ve «${savedWords.leader.many}», «${savedWords.affiliate.many}» y las demás de la lista.`,
              '• Quien ya está adentro lo ve cambiar en menos de un minuto, sin volver a entrar.',
              '• El Admin, el Supervisor, el Visor y tú siguen viendo las de siempre.',
              '• Va aparte del modo discreto: no cambia el nombre ni el ícono.',
            ].join('\n'),
            confirmLabel: 'Prender',
          }
        : {
            title: '¿Apagar las palabras neutras?',
            message:
              'La gente de calle vuelve a ver las palabras de siempre: líder, coordinador, afiliado… Quien ya está adentro lo ve cambiar en menos de un minuto.',
            confirmLabel: 'Apagar',
            danger: true,
          },
    )
    if (!ok) return
    await run(
      { on: next },
      next ? 'Listo: quedaron prendidas.' : 'Listo: quedaron apagadas. La gente de calle vuelve a ver las palabras de siempre.',
    )
  }

  const dirty = saved !== null && (!sameWords(choice, saved.words) || !sameList(roles, saved.roles))
  const noRoles = roles.length === 0

  function toggleRole(role) {
    setRoles((list) => (list.includes(role) ? list.filter((r) => r !== role) : [...list, role]))
  }

  return (
    <section aria-label="Palabras neutras" className="mb-4 rounded-lg bg-white shadow">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <span
          aria-hidden="true"
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sm font-semibold ${on ? 'bg-purple-100 text-purple-700' : 'bg-gray-100 text-gray-400'}`}
        >
          Aa
        </span>
        <p className="min-w-0 flex-1 text-sm text-gray-700">
          <span className="font-medium text-gray-800">Palabras neutras: {saved === null ? '…' : on ? 'prendidas' : 'apagadas'}</span>
          {saved !== null &&
            (on
              ? ` · la gente de calle ve «${savedWords.leader.many}» y «${savedWords.affiliate.many}»`
              : ' · todos ven las palabras de siempre')}
        </p>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          disabled={saved === null}
          className="min-h-[44px] rounded border border-gray-300 px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {open ? 'Cerrar ▴' : 'Cambiar ▾'}
        </button>
      </div>
      {done && (
        <p role="status" className="mx-3 mb-2 w-fit max-w-full rounded bg-green-50 px-3 py-1.5 text-sm font-medium text-green-800">
          ✓ {done}
        </p>
      )}
      {error && !open && <p className="mx-3 mb-2 text-sm text-red-600">{error}</p>}

      {open && saved && (
        <div className="space-y-5 border-t border-gray-100 p-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-medium text-gray-800">Palabras neutras para la gente de calle</h2>
              <p className="mt-1 text-xs text-gray-500">
                Prendido, quien trabaja en la calle ve las palabras de un programa cualquiera en lugar de líder, coordinador, campaña,
                afiliado, votos o elecciones. El Admin, el Supervisor, el Visor y tú siguen viendo las de siempre. Va aparte del modo
                discreto: puedes prender uno, el otro o los dos.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className={`text-sm font-medium ${on ? 'text-green-700' : 'text-gray-500'}`}>{on ? 'Prendido' : 'Apagado'}</span>
              <Switch checked={on} onChange={toggle} disabled={busy} label="Palabras neutras para la gente de calle" />
            </div>
          </div>
          <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Por ahora cambian las pantallas del coordinador, el ayudante y el líder. Las de los demás roles, las descargas, los avisos al
            celular y los mensajes para compartir cambian en la próxima entrega.
          </p>

          <div>
            <h3 className="text-sm font-medium text-gray-800">Las palabras</h3>
            <p className="mb-2 text-xs text-gray-500">
              Se escogen de una lista para que las frases sigan bien escritas («tus {wordsFrom(choice).leader.many}», «un{' '}
              {wordsFrom(choice).affiliate.one} nuevo»).
            </p>
            <div className="divide-y divide-gray-100 rounded-lg border border-gray-200">
              {Object.entries(TODAY).map(([key, today]) => {
                const options = saved.options[key] ?? []
                const id = `palabra-${key}`
                return (
                  <div key={key} className="flex min-h-[48px] flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
                    <label htmlFor={id} className="min-w-0 flex-1 basis-40 text-sm text-gray-700">
                      {today}
                    </label>
                    <span aria-hidden="true" className="text-gray-400">
                      →
                    </span>
                    {options.length > 1 ? (
                      <select
                        id={id}
                        value={choice[key] ?? options[0]}
                        onChange={(e) => setChoice({ ...choice, [key]: e.target.value })}
                        className="min-h-[40px] min-w-[11rem] rounded border border-gray-300 bg-white px-2 text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
                      >
                        {options.map((option) => (
                          <option key={option} value={option}>
                            {optionLabel(key, option)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <output id={id} className="min-w-[11rem] px-2 text-sm font-medium text-gray-800">
                        {optionLabel(key, choice[key] ?? options[0])}
                      </output>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-gray-800">¿A quiénes?</legend>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {saved.allRoles.map((role) => (
                <label key={role} className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={roles.includes(role)} onChange={() => toggleRole(role)} />
                  {ROLE_NAMES[role] ?? role}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              El Admin, el Supervisor y el Visor siempre ven las de siempre: ellos configuran y necesitan los nombres reales.
            </p>
            {noRoles && <p className="mt-1 text-sm text-amber-800">Marca al menos uno: si no, nadie ve las palabras neutras.</p>}
          </fieldset>

          <Preview choice={choice} />

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => run({ words: choice, roles }, 'Listo: quedaron guardados los cambios.')}
              disabled={busy || !dirty || noRoles}
              className="min-h-[44px] rounded bg-purple-600 px-4 text-sm font-medium text-white hover:bg-purple-700 disabled:opacity-50"
            >
              {busy ? 'Guardando…' : 'Guardar los cambios'}
            </button>
            <p className="text-xs text-gray-500">
              Hasta que guardes, la gente sigue viendo lo de antes. Después le cambia en menos de un minuto, sin volver a entrar.
            </p>
            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>
        </div>
      )}
      {confirmDialog}
    </section>
  )
}
