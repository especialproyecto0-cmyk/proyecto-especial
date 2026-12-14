import { useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { APP_BACKGROUNDS, APP_COLORS, DEFAULT_NEUTRAL_NAME, iconUrl } from '../utils/look.js'
import { COLORS, DEFAULT_CHOICE, ICONS, OWN_ICON, galleryPngs, iconById, ownPngs } from '../utils/neutralIcons.js'
import IconUploadDialog from './IconUploadDialog.jsx'

// Modo discreto en el panel del Super Admin (ver docs/adr/0015, puntos 61 a 63 del contexto y
// utils/look.js): uno solo para toda la app. Plegado en una línea arriba de las campañas, para que no
// estorbe; «Cambiar» abre el interruptor, qué ve la gente en la entrada (el nombre y el ícono, o
// nada), el nombre, el ícono (de la galería o el propio), la frase, el color y el fondo de la app (punto 94)
// y la dirección neutra.

const NAME_MAX = 30
const PHRASE_MAX = 40
const DEFAULT_COLOR = 'azul'
const DEFAULT_BACKGROUND = 'gris'
const swatchOf = (list, id) => list.find((item) => item.id === id)?.swatch
// El «Listo» al prender, apagar o guardar sale unos segundos y se va: el estado queda en la línea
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

// Un dibujo de la galería con su color
function GalleryIcon({ id, color, size = 32, className = '' }) {
  const icon = iconById(id)
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={className}>
      <rect width="24" height="24" rx="5.5" fill={color} />
      <path d={icon.d} stroke="#ffffff" strokeWidth={icon.sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  )
}

// El ícono escogido (aún sin guardar): de la galería, el propio recién subido o el propio ya guardado
function ChosenIcon({ choice, savedV, size, className = '' }) {
  if (choice.own) return <img src={choice.own.preview} alt="" width={size} height={size} className={className} />
  if (choice.id === OWN_ICON && savedV)
    return <img src={iconUrl({ icon: savedV }, '192')} alt="" width={size} height={size} className={`rounded-[22%] ${className}`} />
  return <GalleryIcon id={choice.id} color={choice.color} size={size} className={className} />
}

// Cómo se ve: la pestaña del navegador, la app instalada y la entrada
function Preview({ name, bare, choice, savedV, phrase = '', color = DEFAULT_COLOR, background = DEFAULT_BACKGROUND }) {
  const shown = name.trim() || DEFAULT_NEUTRAL_NAME
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500">Así se ve:</p>
      <div className="flex flex-wrap gap-3">
        <div className="min-w-0 flex-1 basis-40 space-y-1.5 rounded-lg bg-gray-50 p-3">
          <div className="flex max-w-full items-center gap-1.5 rounded-t-lg border border-gray-200 bg-white px-2.5 py-1.5">
            {bare ? <span className="h-3.5 w-3.5" /> : <ChosenIcon choice={choice} savedV={savedV} size={14} />}
            <span className="truncate text-[12.5px] text-gray-800">{bare ? '(la dirección de la página)' : shown}</span>
          </div>
          <p className="text-xs text-gray-500">La pestaña del navegador</p>
        </div>
        <div className="flex basis-24 flex-col items-start gap-1.5 rounded-lg bg-gray-50 p-3">
          <div className="flex w-[72px] flex-col items-center gap-1">
            <ChosenIcon choice={choice} savedV={savedV} size={48} />
            <span className="max-w-[72px] truncate text-[11.5px] text-gray-800">{shown}</span>
          </div>
          <p className="text-xs text-gray-500">La app instalada</p>
        </div>
        <div className="min-w-0 flex-1 basis-40 space-y-1.5 rounded-lg bg-gray-50 p-3">
          <div
            className="flex flex-col items-center gap-1.5 rounded-lg border border-gray-200 p-3"
            style={{ background: swatchOf(APP_BACKGROUNDS, background) }}
          >
            {!bare && <ChosenIcon choice={choice} savedV={savedV} size={28} />}
            {!bare && <span className="max-w-full truncate text-sm font-semibold text-gray-800">{shown}</span>}
            {!bare && phrase.trim() && <span className="-mt-1 max-w-full truncate text-xs text-gray-600">{phrase.trim()}</span>}
            <span className="block h-2 w-full rounded bg-white" />
            <span className="block h-2 w-full rounded bg-white" />
            <span className="block h-2.5 w-full rounded" style={{ background: swatchOf(APP_COLORS, color) }} />
          </div>
          <p className="text-xs text-gray-500">La entrada</p>
        </div>
      </div>
    </div>
  )
}

// El color o el fondo de la app: uno de la lista, con su muestra (punto 94)
function SwatchChoice({ legend, name, options, value, onChange, help }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-gray-800">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.id}
            className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-3 text-sm text-gray-700 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-purple-600 ${value === option.id ? 'border-purple-600 ring-2 ring-purple-100' : 'border-gray-300'}`}
          >
            <input type="radio" name={name} className="sr-only" checked={value === option.id} onChange={() => onChange(option.id)} />
            <span aria-hidden="true" className="h-5 w-5 rounded-full ring-1 ring-black/10" style={{ background: option.swatch }} />
            {option.label}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-gray-500">{help}</p>
    </fieldset>
  )
}

// Lo que quedó guardado → lo que se escoge en la tarjeta
const choiceOf = (icon) => (icon ? { id: icon.id, color: icon.color ?? DEFAULT_CHOICE.color } : { ...DEFAULT_CHOICE })
const sameChoice = (a, b) => !a.own && !b.own && a.id === b.id && (a.id === OWN_ICON || a.color === b.color)

export function DiscreetModeCard() {
  const [saved, setSaved] = useState(null)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [bare, setBare] = useState(false)
  const [choice, setChoice] = useState({ ...DEFAULT_CHOICE })
  const [phrase, setPhrase] = useState('')
  const [color, setColor] = useState(DEFAULT_COLOR)
  const [background, setBackground] = useState(DEFAULT_BACKGROUND)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [confirm, confirmDialog] = useConfirm()
  const doneTimer = useRef(null)

  function take(data) {
    setSaved(data)
    setName(data.discreetName ?? '')
    setBare(data.bare === true)
    setChoice(choiceOf(data.icon))
    setPhrase(data.phrase ?? '')
    setColor(data.color ?? DEFAULT_COLOR)
    setBackground(data.background ?? DEFAULT_BACKGROUND)
  }

  useEffect(() => {
    let alive = true
    api
      .get('/platform/discreet-mode')
      .then(({ data }) => alive && take(data))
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

  async function run(work, okText) {
    setBusy(true)
    setError('')
    try {
      take(await work())
      if (okText) flash(okText)
    } catch (err) {
      setError(err.response?.data?.message ?? err.message ?? 'No se pudo guardar. Inténtalo de nuevo.')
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
              bare
                ? '• Desde ya, quien abra el link ve solo el formulario para entrar, sin nombre ni ícono, en cualquier celular o computador.'
                : `• Desde ya, quien abra el link ve «${shown}» con su ícono, desde la entrada y en cualquier celular o computador.`,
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
    await run(
      async () => (await api.patch('/platform/discreet-mode', on ? { discreet: true } : { discreet: false })).data,
      on ? 'Listo: quedó prendido en toda la app.' : 'Listo: quedó apagado. La gente vuelve a ver EVE.',
    )
  }

  const savedChoice = choiceOf(saved?.icon)
  const iconChanged = !sameChoice(choice, savedChoice) || !!choice.own
  // El nombre, lo de la entrada, la frase, el color y el fondo van juntos al servidor
  const textChanged =
    saved !== null &&
    (name.trim() !== (saved.discreetName ?? '') ||
      bare !== (saved.bare === true) ||
      phrase.trim() !== (saved.phrase ?? '') ||
      color !== (saved.color ?? DEFAULT_COLOR) ||
      background !== (saved.background ?? DEFAULT_BACKGROUND))
  const dirty = saved !== null && (textChanged || iconChanged)

  async function saveChanges() {
    await run(async () => {
      let data = saved
      if (iconChanged) {
        if (!choice.own && sameChoice(choice, DEFAULT_CHOICE)) {
          data = (await api.delete('/platform/discreet-mode/icon')).data
        } else {
          const images = choice.own ? ownPngs(choice.own.img, choice.own.crop) : await galleryPngs(choice.id, choice.color)
          data = (await api.put('/platform/discreet-mode/icon', { id: choice.own ? OWN_ICON : choice.id, color: choice.color, images }))
            .data
        }
      }
      if (textChanged) {
        data = (await api.patch('/platform/discreet-mode', { discreetName: name, bare, phrase, color, background })).data
      }
      return data
    }, 'Listo: quedaron guardados los cambios.')
  }

  const on = saved?.discreet === true
  const savedV = saved?.icon?.v ?? null
  const shown = (saved?.discreetName ?? '') || DEFAULT_NEUTRAL_NAME
  return (
    <section aria-label="Modo discreto" className="bg-white rounded-lg shadow mb-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <span className={on ? '' : 'opacity-40 grayscale'}>
          <ChosenIcon choice={savedChoice} savedV={savedV} size={28} className="block" />
        </span>
        <p className="min-w-0 flex-1 text-sm text-gray-700">
          <span className="font-medium text-gray-800">Modo discreto: {saved === null ? '…' : on ? 'prendido' : 'apagado'}</span>
          {saved !== null &&
            (on ? (saved.bare ? ' · la entrada sin nombre ni ícono' : ` · la gente ve «${shown}»`) : ' · la gente ve EVE')}
          {on && saved && !saved.neutralHost && <span className="text-amber-800"> · sin dirección neutra</span>}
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
              <h2 className="font-medium text-gray-800">Modo discreto en toda la app</h2>
              <p className="mt-1 text-xs text-gray-500">
                Prendido, nadie ve el nombre EVE: ni en la entrada, ni en la pestaña del navegador, ni en la app instalada, ni en los
                mensajes que se reparten. Vale para todas las campañas y las que crees después, y para todos los roles, también los Admin.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className={`text-sm font-medium ${on ? 'text-green-700' : 'text-gray-500'}`}>{on ? 'Prendido' : 'Apagado'}</span>
              <Switch checked={on} onChange={toggle} disabled={busy} label="Modo discreto en toda la app" />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-gray-800">Qué ve la gente en la entrada</legend>
            <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700">
              <input type="radio" name="discreto-entrada" checked={!bare} onChange={() => setBare(false)} />
              El nombre y el ícono
            </label>
            <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700">
              <input type="radio" name="discreto-entrada" checked={bare} onChange={() => setBare(true)} />
              Nada: solo el formulario para entrar
            </label>
            {bare && (
              <p className="rounded bg-gray-50 px-3 py-2 text-xs text-gray-600">
                Sin nombre ni ícono en la entrada, en la pestaña (el navegador muestra la dirección) ni en el menú. La app instalada en el
                celular sí necesita un nombre y un ícono: usa los de abajo.
              </p>
            )}
          </fieldset>

          <div>
            <label htmlFor="discreto-nombre" className="mb-1 block text-sm font-medium text-gray-800">
              Nombre que ve la gente
            </label>
            <input
              id="discreto-nombre"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={NAME_MAX}
              placeholder={DEFAULT_NEUTRAL_NAME}
              className={inputClass}
            />
            <p className="mt-1 text-xs text-gray-500">
              Uno solo para toda la app. Si lo dejas vacío, sale «{DEFAULT_NEUTRAL_NAME}». Que no diga EVE ni el nombre de un candidato.
            </p>
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-gray-800">Ícono que ve la gente</legend>
            <div className="grid grid-cols-6 gap-2 sm:max-w-md">
              {ICONS.map((icon) => {
                const picked = !choice.own && choice.id === icon.id
                return (
                  <button
                    key={icon.id}
                    type="button"
                    aria-label={icon.label}
                    aria-pressed={picked}
                    onClick={() => setChoice({ id: icon.id, color: choice.id === OWN_ICON || choice.own ? savedChoice.color : choice.color })}
                    className={`flex aspect-square min-h-[44px] items-center justify-center rounded-xl bg-white ${picked ? 'border-2 border-purple-600 ring-2 ring-purple-100' : 'border border-gray-200'}`}
                  >
                    <GalleryIcon id={icon.id} color={choice.id === OWN_ICON || choice.own ? DEFAULT_CHOICE.color : choice.color} size={32} />
                  </button>
                )
              })}
            </div>
            {!choice.own && choice.id !== OWN_ICON && (
              <div className="flex flex-wrap gap-2 pt-1" role="group" aria-label="Color de fondo">
                {COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={c.label}
                    aria-pressed={choice.color === c.hex}
                    onClick={() => setChoice({ ...choice, color: c.hex })}
                    style={{ background: c.hex }}
                    className={`h-11 w-11 rounded-full border-[3px] border-white ${choice.color === c.hex ? 'ring-[3px] ring-purple-600' : 'ring-1 ring-gray-300'}`}
                  />
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-gray-300 p-3">
              {(choice.own || choice.id === OWN_ICON) && <ChosenIcon choice={choice} savedV={savedV} size={40} />}
              <p className="min-w-0 flex-1 basis-52 text-xs text-gray-600">
                {choice.own || choice.id === OWN_ICON
                  ? 'Tu propia imagen. Puedes cambiarla o escoger uno de la galería.'
                  : '¿Prefieres tu propia imagen? PNG o JPG, mejor cuadrada. La recortas y se guarda en los tamaños de la pestaña, el iPhone y Android.'}
              </p>
              <button
                type="button"
                onClick={() => setUploading(true)}
                className="min-h-[44px] rounded border border-purple-600 px-3 text-sm font-medium text-purple-700 hover:bg-purple-50"
              >
                {choice.own || choice.id === OWN_ICON ? 'Cambiar tu imagen' : 'Subir el tuyo'}
              </button>
            </div>
            {saved.icon && (
              <button
                type="button"
                onClick={() => setChoice({ ...DEFAULT_CHOICE })}
                className="min-h-[44px] text-sm text-purple-700 underline-offset-2 hover:underline"
              >
                Volver al ícono de siempre
              </button>
            )}
          </fieldset>

          <div>
            <label htmlFor="discreto-frase" className="mb-1 block text-sm font-medium text-gray-800">
              Frase debajo del nombre (opcional)
            </label>
            <input
              id="discreto-frase"
              type="text"
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              maxLength={PHRASE_MAX}
              placeholder="Ej.: Registro de visitas"
              className={inputClass}
            />
            <p className="mt-1 text-xs text-gray-500">
              {bare
                ? 'Con «Nada» en la entrada no sale: la entrada queda solo con el formulario.'
                : 'Sale en la entrada, debajo del nombre. Vacía, no sale nada. Que no diga EVE ni nada de la campaña.'}
            </p>
          </div>

          <SwatchChoice
            legend="Color de la app"
            name="discreto-color"
            options={APP_COLORS}
            value={color}
            onChange={setColor}
            help="Con el modo prendido, la entrada, los botones y el menú usan este color en lugar del azul de EVE, que se reconoce. Tú sigues viendo el azul."
          />
          <SwatchChoice
            legend="Fondo de la app"
            name="discreto-fondo"
            options={APP_BACKGROUNDS}
            value={background}
            onChange={setBackground}
            help="El color de atrás de todas las pantallas, también de la entrada. Son tonos claros para que todo se siga leyendo bien; las tarjetas siguen blancas."
          />

          <Preview name={name} bare={bare} choice={choice} savedV={savedV} phrase={phrase} color={color} background={background} />

          <div className="space-y-1">
            <button
              type="button"
              onClick={saveChanges}
              disabled={busy || !dirty}
              className="min-h-[44px] rounded bg-purple-600 px-4 text-sm font-medium text-white hover:bg-purple-700 disabled:opacity-50"
            >
              {busy ? 'Guardando…' : 'Guardar los cambios'}
            </button>
            <p className="text-xs text-gray-500">Hasta que guardes, la gente sigue viendo lo de antes. Después lo ve en menos de un minuto.</p>
            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>

          <div className="border-t border-gray-100 pt-4">
            <NeutralAddressCard onSaved={(neutralHost) => setSaved((s) => (s ? { ...s, neutralHost } : s))} />
          </div>
        </div>
      )}
      {uploading && (
        <IconUploadDialog
          onClose={() => setUploading(false)}
          onUse={(own) => {
            setChoice({ id: OWN_ICON, color: null, own })
            setUploading(false)
          }}
        />
      )}
      {confirmDialog}
    </section>
  )
}

// La dirección neutra: una para toda la plataforma
export function NeutralAddressCard({ onSaved }) {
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
      onSaved?.(data.neutralHost ?? null)
    } catch (err) {
      setMessage({ error: true, text: err.response?.data?.message ?? 'No se pudo guardar. Inténtalo de nuevo.' })
    } finally {
      setBusy(false)
    }
  }

  const host = value.trim().toLowerCase()
  return (
    <div>
      <h3 className="font-medium text-gray-800 mb-1">Dirección neutra</h3>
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
