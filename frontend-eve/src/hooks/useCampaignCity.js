import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { getKept } from '../utils/offlineData.js'

// El municipio de la campaña (Configuración › «Municipio que ven los
// líderes»), para ponerlo de primero al escoger la ciudad de una persona. Se
// pide una vez por sesión; el digitador lo guarda en el equipo para digitar
// sin internet (ver utils/offlineData.js). Sin acceso o sin red: ninguno.
let cache = null // { token, city }
let pending = null

const currentToken = () => {
  try {
    return localStorage.getItem('token') ?? ''
  } catch {
    return ''
  }
}

export function loadCampaignCity() {
  const token = currentToken()
  if (cache?.token === token) return Promise.resolve(cache.city)
  pending ??= getKept(() => api.get('/system/campaign-city'), 'ciudadCampana')
    .then((data) => {
      cache = { token, city: data?.city ?? null }
      return cache.city
    })
    .catch(() => null)
    .finally(() => {
      pending = null
    })
  return pending
}

export default function useCampaignCity() {
  const [city, setCity] = useState(() => (cache?.token === currentToken() ? cache.city : null))
  useEffect(() => {
    let alive = true
    loadCampaignCity().then((c) => alive && setCity(c))
    return () => {
      alive = false
    }
  }, [])
  return city
}
