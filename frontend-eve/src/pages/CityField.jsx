import { useId, useRef, useState } from 'react'
import useCityOptions from '../hooks/useCityOptions.js'
import { highlightParts } from '../utils/neighborhoods.js'
import {
  matchMunicipalities,
  municipalityProblem,
  officialMunicipality,
  recentMunicipalities,
  rememberMunicipality,
  suggestMunicipality,
} from '../utils/municipalities.js'
import { useWords } from '../utils/words.js'

// El campo Ciudad (Cargas › Manual, el digitador, Editar en Organización):
// busca en la lista de municipios mientras se escribe, sin importar tildes ni
// mayúsculas, y solo acepta uno de la lista (a diferencia del Barrio, que
// deja poner uno nuevo): solo el Super Admin agrega ciudades. Sin escribir
// nada salen la ciudad de la campaña y las últimas usadas en el equipo. Al
// salir del campo, lo escrito queda como en la lista («bogota» → BOGOTÁ); si
// no es una ciudad, avisa y sugiere la más parecida. Funciona sin internet:
// la lista viene dentro de la app (y las agregadas quedan en el equipo).
// Teclado: flechas y Enter escogen; Tab completa. En el celular, al tocarlo
// sube a la parte de arriba, para que el teclado no tape la lista.
const LIMIT = 6

export default function CityField({
  value,
  onChange,
  label = 'Ciudad',
  placeholder = 'Escribe para buscar…',
  labelClassName = 'text-xs text-gray-500 block mb-1',
  inputClassName = 'mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400',
  className = 'mb-3',
}) {
  const id = useId()
  const w = useWords()
  const { campaign: campaignCity } = useCityOptions()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [touched, setTouched] = useState(false)
  // Con Tab se escoge y enseguida se sale del campo: al salir, lo escogido ya está bien
  const justChose = useRef(false)
  const box = useRef(null)
  const text = value || ''

  const options = matchMunicipalities(text, [campaignCity, ...recentMunicipalities()].filter(Boolean), LIMIT)
  const shown = open && (options.length > 0 || !!text.trim())
  const current = Math.min(active, Math.max(options.length - 1, 0))
  const problem = touched && !open ? municipalityProblem(text) : null
  const suggestion = problem ? suggestMunicipality(text) : null

  function choose(name) {
    justChose.current = true
    onChange(name)
    rememberMunicipality(name)
    setTouched(false)
    setOpen(false)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!options.length) return
      e.preventDefault()
      setOpen(true)
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + options.length) % options.length)
    } else if (e.key === 'Enter' && shown && options.length) {
      e.preventDefault() // escoge; no guarda el formulario
      choose(options[current])
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'Tab' && shown && options.length && text.trim()) {
      if (options[current] !== text) choose(options[current])
      else setOpen(false)
    }
  }

  function onBlur() {
    setOpen(false)
    if (justChose.current) {
      justChose.current = false
      return
    }
    setTouched(true)
    const official = officialMunicipality(text)
    if (official && official !== text) onChange(official)
    if (official) rememberMunicipality(official)
  }

  return (
    <div ref={box} className={`relative ${className} scroll-mt-20`}>
      <label className={labelClassName}>
        {label}
        <input
          type="text"
          role="combobox"
          aria-expanded={shown}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={shown && options.length ? `${id}-${current}` : undefined}
          aria-invalid={!!problem}
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          onChange={(e) => {
            justChose.current = false
            onChange(e.target.value.toUpperCase())
            setActive(0)
            setOpen(true)
          }}
          onFocus={() => {
            setOpen(true)
            if (window.matchMedia?.('(max-width: 767px)').matches)
              setTimeout(() => box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 250)
          }}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          className={`${inputClassName} ${problem ? 'border-warn' : ''}`}
        />
      </label>
      {shown && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Ciudades"
          // Flota sobre lo de abajo: al cerrarse (al tocar «Guardar») no mueve el botón y el clic no se pierde
          className="absolute inset-x-0 top-full z-30 mt-1 rounded-card-sm border border-hairline bg-surface shadow-card overflow-hidden divide-y divide-hairline"
        >
          {options.length === 0 && (
            <li role="presentation" className="px-3 py-2 text-xs text-ink-2">
              No es una ciudad de la lista
            </li>
          )}
          {options.map((name, i) => (
            <li
              key={name}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === current}
              onMouseDown={(e) => e.preventDefault()} // que el campo no pierda el foco antes del clic
              onClick={() => choose(name)}
              className={`px-3 py-2.5 text-sm cursor-pointer text-ink ${i === current ? 'bg-accent/10' : 'hover:bg-field'}`}
            >
              {highlightParts(name, text).map((part, j) =>
                part.hit ? (
                  <b key={j} className="font-semibold">
                    {part.text}
                  </b>
                ) : (
                  <span key={j}>{part.text}</span>
                ),
              )}
              {!text.trim() && name === campaignCity && <span className="ml-2 text-xs text-ink-2">la {w.campaign.ofThe}</span>}
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p role="alert" className="mt-1 text-[13px] text-warn">
          ⚠ «{text}» no es una ciudad de la lista.{' '}
          {suggestion ? (
            <button type="button" onClick={() => choose(suggestion)} className="font-semibold text-accent underline underline-offset-2">
              ¿Quisiste decir {suggestion}?
            </button>
          ) : (
            'Escríbela de nuevo y escógela de la lista, o déjala vacía.'
          )}
        </p>
      )}
    </div>
  )
}
