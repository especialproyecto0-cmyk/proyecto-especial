import { useId, useMemo, useState } from 'react'
import { localityOf, searchPlaces } from '../utils/mapPlaces.js'

// Mapa de planeación: buscar un colegio (punto 55). Sin importar tildes ni mayúsculas, con
// la lista mientras se escribe; al escoger uno, el mapa va al puesto y abre su ficha.
// Salen también los colegios de la ciudad sin afiliados (en gris). Lo escrito también
// filtra la lista de puestos, como antes.
export default function MapPlaceSearch({ places, value, onChange, onPick, id }) {
  const autoId = useId()
  const inputId = id ?? `${autoId}-search`
  const listId = `${autoId}-list`
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const found = useMemo(() => searchPlaces(places, value), [places, value])
  const showList = open && found.length > 0

  function pick(place) {
    setOpen(false)
    onPick(place)
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      setOpen(false)
      return
    }
    if (!found.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i + 1) % found.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (i - 1 + found.length) % found.length)
    } else if (e.key === 'Enter' && showList) {
      e.preventDefault()
      pick(found[Math.min(active, found.length - 1)])
    }
  }

  return (
    <div className="relative">
      <input
        id={inputId}
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? `${listId}-${Math.min(active, found.length - 1)}` : undefined}
        aria-label="Buscar colegio, puesto o dirección"
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        // Deja tocar una opción antes de cerrar la lista
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        placeholder="Buscar colegio, puesto o dirección"
        className="w-full min-w-0 text-base md:text-sm border border-gray-300 rounded-md px-3 py-2"
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Colegios encontrados"
          className="absolute z-[900] mt-1 left-0 right-0 max-h-80 overflow-y-auto bg-white rounded-lg shadow-lg border border-gray-200 py-1"
        >
          {found.map((p, i) => (
            <li
              key={p.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(p)}
              className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer ${i === active ? 'bg-blue-50' : 'hover:bg-gray-50'}`}
            >
              <span
                aria-hidden="true"
                className={`w-3 h-3 rounded-full shrink-0 ${p.empty ? 'bg-gray-200 border border-dashed border-gray-500' : 'bg-purple-500'}`}
              />
              <span className="min-w-0 flex-1">
                <span className={`block text-sm truncate ${p.empty ? 'text-gray-600' : 'text-gray-900'}`}>{p.name}</span>
                <span className="block text-xs text-gray-500 truncate">{[p.address, localityOf(p)].filter(Boolean).join(' · ')}</span>
              </span>
              <span className={`text-xs whitespace-nowrap ${p.empty ? 'text-gray-500' : 'font-semibold text-purple-700'}`}>
                {p.empty ? 'Sin afiliados' : `${p.count} afiliado${p.count === 1 ? '' : 's'}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
