import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { getKept } from '../utils/offlineData.js'
import { setAddedMunicipalities } from '../utils/municipalities.js'

// Para escoger la ciudad de una persona: el municipio de la campaña
// (Configuración › «Municipio que ven los líderes», sale de primero) y las
// ciudades que agregó el Super Admin (cuentan como de la lista; ver
// utils/municipalities.js). Se pide una vez por sesión; el digitador lo guarda
// en el equipo para digitar sin internet (ver utils/offlineData.js). Sin
// acceso o sin red: sin municipio y solo la lista oficial.
const EMPTY = { campaign: null, added: [] }
let cache = null // { token, options }
let pending = null

const currentToken = () => {
  try {
    return localStorage.getItem('token') ?? ''
  } catch {
    return ''
  }
}

// El Super Admin no es de ninguna campaña: sus ciudades agregadas llegan con
// su pantalla (ver PlatformCities)
const isSuperAdmin = () => {
  try {
    return JSON.parse(localStorage.getItem('user') ?? 'null')?.role === 'superadmin'
  } catch {
    return false
  }
}

export function loadCityOptions() {
  const token = currentToken()
  if (cache?.token === token) return Promise.resolve(cache.options)
  if (isSuperAdmin()) return Promise.resolve(EMPTY)
  pending ??= getKept(() => api.get('/system/cities'), 'ciudades')
    .then((data) => {
      const options = { campaign: data?.campaign ?? null, added: Array.isArray(data?.added) ? data.added : [] }
      setAddedMunicipalities(options.added)
      cache = { token, options }
      return options
    })
    .catch(() => EMPTY)
    .finally(() => {
      pending = null
    })
  return pending
}

export default function useCityOptions() {
  const [options, setOptions] = useState(() => (cache?.token === currentToken() ? cache.options : EMPTY))
  useEffect(() => {
    let alive = true
    loadCityOptions().then((o) => alive && setOptions(o))
    return () => {
      alive = false
    }
  }, [])
  return options
}
