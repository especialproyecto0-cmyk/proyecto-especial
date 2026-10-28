import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { getKept } from '../utils/offlineData.js'

// La lista de barrios para escoger (ver utils/neighborhoods.js): se pide al
// abrir un formulario y otra vez si ya pasaron 2 minutos, para que salga lo
// nuevo que escribieron otros. { names, aliases }. El digitador la guarda en
// el equipo para digitar sin internet (ver utils/offlineData.js).
const FRESH_MS = 2 * 60_000
const EMPTY = { names: [], aliases: {} }
let cache = null // { at, data }
let pending = null

export function loadNeighborhoods() {
  if (cache && Date.now() - cache.at < FRESH_MS) return Promise.resolve(cache.data)
  pending ??= getKept(() => api.get('/neighborhoods'), 'barrios')
    .then((data) => {
      cache = { at: Date.now(), data }
      return data
    })
    .finally(() => {
      pending = null
    })
  return pending
}

// Uno nuevo que se acaba de escoger: ya sale para el siguiente, sin esperar
export function addLocalNeighborhood(name) {
  if (cache && !cache.data.names.includes(name)) cache = { ...cache, data: { ...cache.data, names: [...cache.data.names, name] } }
}

export default function useNeighborhoods() {
  const [data, setData] = useState(() => cache?.data ?? EMPTY)
  useEffect(() => {
    let alive = true
    loadNeighborhoods()
      .then((d) => alive && setData(d))
      .catch(() => {}) // sin la lista, el campo sigue sirviendo para escribir
    return () => {
      alive = false
    }
  }, [])
  return data
}
