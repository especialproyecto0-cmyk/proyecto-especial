import { useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { DEFAULT_NEUTRAL_NAME } from '../utils/look.js'

// Modo discreto en el panel del Super Admin (ver docs/adr/0015 y utils/look.js): uno solo
// para toda la app, con el nombre que ve la gente, y la dirección neutra. Las campañas ya no
// tienen interruptor propio.

const NAME_MAX = 30
// El «Listo» al prenderlo o apagarlo sale unos segundos y se va: el estado queda en el interruptor
const DONE_MS = 6000
const inputClass = 'w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400'

export function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className={`shrink-0 w-11 h-6 rounded-full transition-colors relative disabled:opacity-50 ${checked ? 'bg-purple-600' : 'bg-gray-300'}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${checked ? 'translate-x-5' : ''}`}
      />
    </button>
  )
}

// Cómo se ve: la pestaña del navegador, la app instalada y la entrada
function Preview({ name }) {
  const shown = name.trim() || DEFAULT_NEUTRAL_NAME
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500">Así se ve:</p>
      <div className="flex flex-wrap gap-3">
        <div className="min-w-0 flex-1 basis-40 space-y-1.5 rounded-lg bg-gray-50 p-3">
          <div className="flex max-w-full items-center gap-1.5 rounded-t-lg border border-gray-200 bg-white px-2.5 py-1.5">
            <img src="/neutral/favicon.svg" alt="" className="h-3.5 w-3.5" />
            <span className="truncate text-[12.5px] text-gray-800">{shown}</span>
          </div>
          <p className="text-xs text-gray-500">La pestaña del navegador</p>
        </div>
        <div className="flex basis-24 flex-col items-start gap-1.5 rounded-lg bg-gray-50 p-3">
          <div className="flex w-[72px] flex-col items-center gap-1">
            <img src="/neutral/favicon.svg" alt="" className="h-12 w-12" />
            <span className="max-w-[72px] truncate text-[11.5px] text-gray-800">{shown}</span>
          </div>
          <p className="text-xs text-gray-500">La app instalada</p>
        </div>
        <div className="min-w-0 flex-1 basis-40 space-y-1.5 rounded-lg bg-gray-50 p-3">
          <div className="flex flex-col items-center gap-1.5 rounded-lg border border-gray-200 bg-white p-3">
            <img src="/neutral/favicon.svg" alt="" className="h-7 w-7" />
            <span className="max-w-full truncate text-sm font-semibold text-gray-800">{shown}</span>
            <span className="block h-2 w-full rounded bg-gray-200" />
            <span className="block h-2 w-full rounded bg-gray-200" />
          </div>
          <p className="text-xs text-gray-500">La entrada</p>
        </div>
      </div>
    </div>
  )
}

// El modo discreto de toda la app: prenderlo o apagarlo (con confirmación) y el nombre
export function DiscreetModeCard() {
  const [saved, setSaved] = useState(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [confirm, confirmDialog] = useConfirm()
  const doneTimer = useRef(null)

  useEffect(() => {
    let alive = true
    api
      .get('/platform/discreet-mode')
      .then(({ data }) => {
        if (!alive) return
        setSaved(data)
        setName(data.discreetName ?? '')
      })
      .catch(() => alive && setError('No se pudo leer el modo discreto. Recarga la página.'))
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

  async function save(patch, okText) {
    setBusy(true)
    setError('')
    try {
      const { data } = await api.patch('/platform/discreet-mode', patch)
      setSaved(data)
      setName(data.discreetName ?? '')
      if (okText) flash(okText)
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo guardar. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  async function toggle(on) {
    const shown = name.trim() || DEFAULT_NEUTRAL_NAME
    const ok = await confirm(
      on
        ? {
            title: '¿Prender el modo discreto en toda la app?',
            message: [
              `• Desde ya, quien abra el link ve «${shown}» con un ícono sin letras, desde la entrada y en cualquier celular o computador.`,
              '• En todas las campañas y en las que crees después, para todos los roles, también los Admin.',
              '• Quien ya está adentro lo ve cambiar en menos de un minuto, sin volver a entrar.',
              '• La app que alguien ya instaló con el nombre EVE sigue así en su pantalla de inicio hasta que la instale de nuevo.',
              '',
              'Tú sigues viendo EVE dentro de este panel.',
            ].join('\n'),
            confirmLabel: 'Prender en toda la app',
          }
        : {
            title: '¿Apagar el modo discreto?',
            message:
              'La gente vuelve a ver el nombre EVE en la entrada, en la pestaña y en la app, en todas las campañas. Quien ya está adentro lo ve cambiar en menos de un minuto.',
            confirmLabel: 'Apagar',
            danger: true,
          },
    )
    if (!ok) return
    await save(
      on ? { discreet: true, discreetName: name } : { discreet: false },
      on ? 'Listo: quedó prendido en toda la app.' : 'Listo: quedó apagado. La gente vuelve a ver EVE.',
    )
  }

  const on = saved?.discreet === true
  const savedName = saved?.discreetName ?? ''
  return (
    <section aria-labelledby="modo-discreto" className="bg-white rounded-lg shadow p-4 mb-4 space-y-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="modo-discreto" className="font-medium text-gray-800">
            Modo discreto en toda la app
          </h2>
          <p className="mt-1 text-xs text-gray-500">
            Prendido, nadie ve el nombre EVE: ni en la entrada, ni en la pestaña del navegador, ni en la app instalada, ni en los
            mensajes que se reparten. Vale para todas las campañas y las que crees después, y para todos los roles, también los Admin.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className={`text-sm font-medium ${on ? 'text-green-700' : 'text-gray-500'}`}>{on ? 'Prendido' : 'Apagado'}</span>
          <Switch checked={on} onChange={toggle} disabled={busy || saved === null} label="Modo discreto en toda la app" />
        </div>
      </div>
      {done && (
        <p role="status" className="w-fit max-w-full rounded bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
          ✓ {done}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save({ discreetName: name }, 'Listo: nombre guardado.')
        }}
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <div className="min-w-0 flex-1">
          <label htmlFor="discreto-nombre" className="mb-1 block text-xs text-gray-600">
            Nombre que ve la gente
          </label>
          <input
            id="discreto-nombre"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={NAME_MAX}
            placeholder={DEFAULT_NEUTRAL_NAME}
            disabled={saved === null}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-gray-500">
            Uno solo para toda la app. Si lo dejas vacío, sale «{DEFAULT_NEUTRAL_NAME}». Que no diga EVE ni el nombre de un candidato.
          </p>
        </div>
        <button
          type="submit"
          disabled={busy || saved === null || name.trim() === savedName}
          className="text-sm bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {busy ? 'Guardando…' : 'Guardar el nombre'}
        </button>
      </form>
      <Preview name={name} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {confirmDialog}
    </section>
  )
}

// La dirección neutra: una para toda la plataforma
export function NeutralAddressCard() {
  const [saved, setSaved] = useState(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => {
    let alive = true
    api
      .get('/platform/neutral-address')
      .then(({ data }) => {
        if (!alive) return
        setSaved(data.neutralHost ?? '')
        setValue(data.neutralHost ?? '')
      })
      .catch(() => alive && setMessage({ error: true, text: 'No se pudo leer la dirección neutra. Recarga la página.' }))
    return () => {
      alive = false
    }
  }, [])

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      const { data } = await api.patch('/platform/neutral-address', { neutralHost: value })
      setSaved(data.neutralHost ?? '')
      setValue(data.neutralHost ?? '')
      setMessage({ text: data.neutralHost ? '✓ Guardada.' : '✓ Quitada: se reparte la dirección de siempre.' })
    } catch (err) {
      setMessage({ error: true, text: err.response?.data?.message ?? 'No se pudo guardar. Inténtalo de nuevo.' })
    } finally {
      setBusy(false)
    }
  }

  const host = value.trim().toLowerCase()
  return (
    <div className="bg-white rounded-lg shadow p-4 mb-8">
      <h2 className="font-medium text-gray-800 mb-1">Dirección neutra</h2>
      <p className="text-xs text-gray-500 mb-3">
        Una para toda la plataforma. La dirección de siempre dice «eve»: abierta desde la neutra, ni el link delata la página. Con el
        modo discreto prendido, los mensajes que se reparten (el usuario del ayudante o del auxiliar, las credenciales del digitador)
        llevan esta dirección.
      </p>
      <form onSubmit={save} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor="direccion-neutra" className="mb-1 block text-xs text-gray-600">
            Dirección (el dominio que compres)
          </label>
          <input
            id="direccion-neutra"
            type="text"
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="registro-ejemplo.com"
            disabled={saved === null}
            className={inputClass}
          />
        </div>
        <button
          type="submit"
          disabled={busy || saved === null || value.trim() === saved}
          className="text-sm bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {busy ? 'Guardando…' : 'Guardar la dirección'}
        </button>
      </form>
      {/eve/.test(host) && (
        <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">Esa dirección dice «eve»: puede delatar la página.</p>
      )}
      {saved === '' && !message && (
        <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Todavía no hay dirección neutra: mientras tanto se reparte la de siempre, que sí puede delatar la página.
        </p>
      )}
      {message && <p className={`mt-2 text-sm ${message.error ? 'text-red-600' : 'text-green-700'}`}>{message.text}</p>}
      <p className="mt-2 text-xs text-gray-500">
        Ojo: además hay que conectar el dominio donde están publicadas las pantallas (los pasos quedaron anotados para el montaje).
      </p>
    </div>
  )
}
