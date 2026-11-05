import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useVisibleInterval from './useVisibleInterval.js'

// Super Admin › Integrar: la integración que corre en el servidor (ver pages/IntegrationProgress.jsx). Al cerrar el
// resultado se anota como visto (solo en este navegador) para no mostrarlo otra vez al volver.

const SEEN_KEY = 'eve:integrar:visto'

// Lo que ya se vio (cerró el resultado): para no mostrarlo otra vez al volver
function seenKey(job) {
  return `${job.destination.id}:${job.startedAt ?? ''}`
}
function wasSeen(job) {
  try {
    return (localStorage.getItem(SEEN_KEY) ?? '').split(',').includes(seenKey(job))
  } catch {
    return false
  }
}
function markSeen(job) {
  try {
    const list = (localStorage.getItem(SEEN_KEY) ?? '').split(',').filter(Boolean).slice(-20)
    localStorage.setItem(SEEN_KEY, [...list, seenKey(job)].join(','))
  } catch {
    // sin almacenamiento: al volver se vuelve a ver el resultado
  }
}

// La integración de esa campaña destino (en curso o de las últimas 24 horas, sin ver todavía). watch: mirar seguido.
export default function useIntegrationJob(destinationId, watch) {
  const [job, setJob] = useState(null)
  const load = useCallback(
    () =>
      api
        .get('/platform/integrate/jobs')
        .then((res) => {
          const found = (res.data.jobs ?? []).find((j) => j.destination.id === destinationId) ?? null
          setJob(found && (found.state === 'running' || !wasSeen(found)) ? found : null)
          return found
        })
        .catch(() => null),
    [destinationId],
  )
  useEffect(() => {
    load()
  }, [load])
  useVisibleInterval(() => {
    if (watch || job?.state === 'running') load()
  }, 1500)
  return { job, reload: load, dismiss: () => job && (markSeen(job), setJob(null)) }
}
