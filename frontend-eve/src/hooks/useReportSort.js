import { useEffect, useState } from 'react'
import useHashRoute, { navigate } from './useHashRoute.js'
import { parseHash } from '../utils/hashRoute.js'
import { NONE, fieldOf } from '../utils/reportSort.js'

// El orden elegido en un informe (ver utils/reportSort.js):
// - vive en la URL (?orden=apellido&orden2=cedula&grupos=total-desc, y lugares/personas
//   en los informes que tienen más partes), así un
//   link compartido abre el informe con el mismo orden;
// - y se recuerda en este navegador por informe: la próxima vez sale como lo dejaste.
// levels: { orden: { fields, initial: 'total-desc' }, orden2: { fields, initial: '' }, grupos: {...} }
// Devuelve { values: { orden: 'total-desc', ... }, setLevel(level, spec), reset(), isDefault }.

// Parámetros de la URL que usa el orden — ReportsPanel los borra al cambiar de informe.
export const SORT_PARAMS = ['orden', 'orden2', 'grupos', 'lugares', 'personas']

const storageKey = (key) => `report_sort:${key}`

function loadStored(key) {
  try {
    return JSON.parse(localStorage.getItem(storageKey(key)) || '{}') ?? {}
  } catch {
    return {}
  }
}

function saveStored(key, values) {
  try {
    localStorage.setItem(storageKey(key), JSON.stringify(values))
  } catch {
    // sin almacenamiento (ventana privada): igual queda en la URL
  }
}

const isValid = (spec, fields) => spec === NONE || spec === '' || !!fieldOf(spec, fields)

export default function useReportSort(key, levels) {
  const route = useHashRoute()
  const [stored, setStored] = useState(() => loadStored(key))
  const [storedKey, setStoredKey] = useState(key)
  if (storedKey !== key) {
    // otro informe (ej. Directorio de líderes ↔ de coordinadores): su propio orden guardado
    setStoredKey(key)
    setStored(loadStored(key))
  }

  const values = {}
  for (const [level, { fields, initial }] of Object.entries(levels)) {
    const fromUrl = route.query[level]
    const fromStore = stored[level]
    if (fromUrl !== undefined && isValid(fromUrl, fields)) values[level] = fromUrl
    else if (fromStore !== undefined && isValid(fromStore, fields)) values[level] = fromStore
    else values[level] = initial
  }
  const isDefault = Object.entries(levels).every(([level, { initial }]) => (values[level] || NONE) === (initial || NONE))

  // Lo recordado de la vez pasada también va a la URL, para que el link que se
  // copie de la barra lleve el mismo orden que se está viendo.
  const signature = JSON.stringify(values)
  useEffect(() => {
    const current = parseHash(window.location.hash)
    const missing = Object.entries(levels).filter(
      ([level, { initial }]) => current.query[level] === undefined && (values[level] || NONE) !== (initial || NONE),
    )
    if (missing.length === 0) return
    const query = { ...current.query }
    for (const [level] of missing) query[level] = values[level] || NONE
    navigate({ path: current.path, query }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambia lo que se ve
  }, [signature])

  function write(next) {
    setStored(next)
    saveStored(key, next)
    const current = parseHash(window.location.hash)
    const query = { ...current.query }
    for (const [level, { initial }] of Object.entries(levels)) {
      query[level] = (next[level] || NONE) === (initial || NONE) ? null : next[level] || NONE
    }
    // replace: cambiar el orden no es "ir a otra pantalla" — Atrás no debe recorrer cada cambio
    navigate({ path: current.path, query }, { replace: true })
  }

  return {
    values,
    setLevel: (level, spec) => write({ ...values, [level]: spec || NONE }),
    reset: () => write(Object.fromEntries(Object.entries(levels).map(([level, { initial }]) => [level, initial]))),
    isDefault,
  }
}
