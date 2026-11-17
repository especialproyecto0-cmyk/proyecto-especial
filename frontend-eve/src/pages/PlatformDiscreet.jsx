import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { DEFAULT_NEUTRAL_NAME } from '../utils/look.js'

// Modo discreto en el panel del Super Admin (ver docs/adr/0011 y utils/look.js):
// prenderlo al crear la campaña o después en cada una, el nombre que ve la
// gente, y la dirección neutra de toda la plataforma.

const NAME_MAX = 30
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

// Cómo se ve: el ícono sin letras con el nombre, y la pestaña del navegador
function Preview({ name }) {
  const shown = name.trim() || DEFAULT_NEUTRAL_NAME
  return (
    <div className="flex items-center gap-4 rounded-lg bg-gray-50 p-3">
      <div className="flex w-[72px] flex-col items-center gap-1">
        <img src="/neutral/favicon.svg" alt="" className="h-12 w-12" />
        <span className="max-w-[72px] truncate text-[11.5px] text-gray-800">{shown}</span>
      </div>
      <div className="min-w-0 space-y-1.5">
        <p className="text-xs text-gray-500">Así se ve en el celular y en la pestaña del navegador:</p>
        <div className="flex w-52 max-w-full items-center gap-1.5 rounded-t-lg border border-gray-200 bg-white px-2.5 py-1.5">
          <img src="/neutral/favicon.svg" alt="" className="h-3.5 w-3.5" />
          <span className="truncate text-[12.5px] text-gray-800">{shown}</span>
        </div>
      </div>
    </div>
  )
}

function NameField({ id, value, onChange }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-gray-600">
        Nombre que ve la gente
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={NAME_MAX}
        placeholder={DEFAULT_NEUTRAL_NAME}
        className={inputClass}
      />
      <p className="mt-1 text-xs text-gray-500">
        Si lo dejas vacío, sale «{DEFAULT_NEUTRAL_NAME}». Que no diga EVE ni el nombre del candidato.
      </p>
    </div>
  )
}

const WHO =
  'La gente de fuera no ve el nombre EVE: ni en la pestaña, ni en la entrada, ni en la app instalada, ni en los avisos o archivos.'

// En «Nueva campaña»: mejor desde que se crea, antes de repartir usuarios
export function DiscreetCreateFields({ value, onChange }) {
  return (
    <div className="space-y-3 rounded-lg border border-gray-200 p-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-gray-800">Modo discreto</p>
          <p className="text-xs text-gray-500">{WHO} Vale para todos menos el Admin de la campaña.</p>
        </div>
        <Switch checked={value.discreet} onChange={(discreet) => onChange({ discreet })} label="Modo discreto" />
      </div>
      {value.discreet && (
        <>
          <NameField id="nueva-discreta-nombre" value={value.discreetName} onChange={(discreetName) => onChange({ discreetName })} />
          <Preview name={value.discreetName} />
          <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Préndelo antes de repartir los usuarios. A quien ya instaló la app con el nombre EVE le toca quitarla e instalarla de nuevo.
          </p>
        </>
      )}
    </div>
  )
}

export function DiscreetBadge({ campaign }) {
  if (!campaign.discreet) return null
  return <span className="rounded-full bg-slate-600 px-2 py-0.5 text-xs font-medium text-white">Discreta</span>
}

// En la tarjeta de cada campaña: abrir «Modo discreto ▾», prender o apagar, cambiar el nombre
export function CampaignDiscreet({ campaign: c, onChanged }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(c.discreetName && c.discreetName !== DEFAULT_NEUTRAL_NAME ? c.discreetName : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saved = c.discreetName && c.discreetName !== DEFAULT_NEUTRAL_NAME ? c.discreetName : ''

  async function save(patch) {
    setBusy(true)
    setError('')
    try {
      await api.patch(`/platform/campaigns/${c.id}`, patch)
      await onChanged()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo guardar. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`text-sm px-3 py-2 rounded border ${open ? 'border-purple-300 bg-purple-50 text-purple-700' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}
      >
        Modo discreto {open ? '▴' : '▾'}
      </button>
      {open && (
        <div className="mt-2 space-y-3 rounded-lg border border-gray-200 p-3">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-gray-800">Modo discreto</p>
              <p className="text-xs text-gray-500">{WHO} El Admin sí lo ve.</p>
            </div>
            <Switch
              checked={c.discreet === true}
              onChange={(discreet) => save({ discreet, discreetName: name })}
              disabled={busy}
              label={`Modo discreto de ${c.name}`}
            />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <NameField id={`discreta-nombre-${c.id}`} value={name} onChange={setName} />
            </div>
            <button
              type="button"
              onClick={() => save({ discreetName: name })}
              disabled={busy || name.trim() === saved}
              className="text-sm bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              {busy ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
          {c.discreet && <Preview name={name} />}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <p className="text-xs text-gray-500">
            {c.discreet
              ? 'Si lo apagas, la gente vuelve a ver EVE en todas partes (la app instalada se queda con el nombre neutro hasta que la instalen de nuevo).'
              : 'Apagado: la campaña se ve como siempre, con el nombre EVE. A quienes estén adentro les cambia en menos de un minuto.'}
          </p>
        </div>
      )}
    </div>
  )
}

// Una para todas las campañas discretas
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
        Una para todas las campañas discretas. Abierta desde ahí, la app no dice EVE desde la entrada. Los mensajes que se reparten (el
        usuario del ayudante, las credenciales del digitador) llevan esta dirección.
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
