import { useId, useRef, useState } from 'react'
import useNeighborhoods, { addLocalNeighborhood } from '../hooks/useNeighborhoods.js'
import { highlightParts, listedNeighborhood, matchNeighborhoods, neighborhoodKey, neighborhoodName } from '../utils/neighborhoods.js'

// El campo Barrio (Cargas › Manual, el digitador, la visita del pedagogo):
// busca en la lista mientras se escribe, sin importar tildes ni mayúsculas, y
// deja poner uno que no está («＋ Usar … como barrio nuevo»): ese queda en la
// lista para todos y el Super Admin lo revisa (Super Admin › Barrios). Al
// salir del campo, si lo escrito es de la lista, queda como en la lista.
// Teclado: flechas y Enter escogen; Tab completa si se estaba escribiendo el
// comienzo de uno de la lista ("13 de m" → 13 DE MAYO). En el celular, al
// tocarlo sube a la parte de arriba, para que el teclado no tape la lista.
// labelClassName / inputClassName: para usarlo con otros estilos.
const LIMIT = 6

export default function NeighborhoodField({
  value,
  onChange,
  label = 'Barrio',
  placeholder = 'Escribe para buscar…',
  labelClassName = 'text-xs text-gray-500 block mb-1',
  inputClassName = 'mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400',
}) {
  const id = useId()
  const { names, aliases } = useNeighborhoods()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  // Con Tab se escoge y enseguida se sale del campo: al salir, lo escogido
  // ya está bien (el texto de antes todavía no se actualizó)
  const justChose = useRef(false)
  const box = useRef(null)
  const text = value || ''

  const typedKey = neighborhoodKey(text)
  const suggestions = matchNeighborhoods(text, names, aliases, LIMIT)
  const listed = listedNeighborhood(text, names, aliases)
  const options = [
    ...suggestions.map((name) => ({ name, isNew: false })),
    ...(typedKey && !listed ? [{ name: neighborhoodName(text), isNew: true }] : []),
  ]
  const shown = open && options.length > 0
  const current = Math.min(active, options.length - 1)

  function choose(option) {
    justChose.current = true
    onChange(option.name)
    if (option.isNew) addLocalNeighborhood(option.name)
    setOpen(false)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!options.length) return
      e.preventDefault()
      setOpen(true)
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + options.length) % options.length)
    } else if (e.key === 'Enter' && shown) {
      e.preventDefault() // escoge; no guarda el formulario
      choose(options[current])
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'Tab' && shown) {
      const option = options[current]
      if (!option.isNew && neighborhoodKey(option.name).startsWith(typedKey) && option.name !== text) choose(option)
      else setOpen(false)
    }
  }

  function onBlur() {
    setOpen(false)
    if (justChose.current) {
      justChose.current = false
      return
    }
    const clean = listed ?? neighborhoodName(text)
    if (clean !== text) onChange(clean)
  }

  return (
    <div ref={box} className="relative mb-3 scroll-mt-20">
      <label className={labelClassName}>
        {label}
        <input
          type="text"
          role="combobox"
          aria-expanded={shown}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={shown ? `${id}-${current}` : undefined}
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          onChange={(e) => {
            justChose.current = false
            onChange(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onFocus={() => {
            setOpen(true)
            // En el celular el teclado tapa la mitad de abajo: el campo sube
            // para que las sugerencias (que salen debajo) se vean
            if (window.matchMedia?.('(max-width: 767px)').matches)
              setTimeout(() => box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 250)
          }}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          className={inputClassName}
        />
      </label>
      {shown && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Sugerencias"
          // Flota sobre lo de abajo: al cerrarse (al tocar «Guardar») no mueve el botón y el clic no se pierde
          className="absolute inset-x-0 top-full z-30 mt-1 rounded-card-sm border border-hairline bg-surface shadow-card overflow-hidden divide-y divide-hairline"
        >
          {suggestions.length === 0 && (
            <li role="presentation" className="px-3 py-2 text-xs text-ink-2">
              No está en la lista
            </li>
          )}
          {options.map((option, i) => (
            <li
              key={`${option.isNew}-${option.name}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === current}
              onMouseDown={(e) => e.preventDefault()} // que el campo no pierda el foco antes del clic
              onClick={() => choose(option)}
              className={`px-3 py-2.5 text-sm cursor-pointer ${i === current ? 'bg-accent/10' : 'hover:bg-field'} ${option.isNew ? 'text-accent font-medium' : 'text-ink'}`}
            >
              {option.isNew ? (
                `＋ Usar «${option.name}» como barrio nuevo`
              ) : (
                <span>
                  {highlightParts(option.name, text).map((part, j) =>
                    part.hit ? (
                      <b key={j} className="font-semibold">
                        {part.text}
                      </b>
                    ) : (
                      <span key={j}>{part.text}</span>
                    ),
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
