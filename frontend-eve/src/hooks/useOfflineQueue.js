import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useVisibleInterval from './useVisibleInterval.js'
import { NO_SIGNAL_EVENT } from '../utils/offlineData.js'
import {
  addPending,
  clearDone,
  dropResult,
  queueKey,
  readQueue,
  retryResult,
  settle,
  signedInAs,
  syncOutcome,
  writeQueue,
} from '../utils/offlineQueue.js'

const RETRY_MS = 30_000
const UPLOAD_TIMEOUT_MS = 20_000

// Entre pestañas del mismo navegador, una sola sube a la vez (si el navegador
// no lo permite, igual el servidor no deja repetir)
function oneAtATime(name, task) {
  if (navigator.locks?.request) return navigator.locks.request(name, { ifAvailable: true }, (lock) => (lock ? task() : null))
  return task()
}

// Lo digitado sin señal (ver utils/offlineQueue.js): se guarda en este equipo
// y se sube solo — al abrir, al volver la conexión, al volver a la pantalla y
// cada 30 s mientras quede algo. Uno a la vez y en el orden en que se digitó
// (si la misma cédula va en dos líderes, gana la primera, como en el Excel).
// owner: ownerOf(user). onUploaded: algo entró (para refrescar cifras y listas).
export default function useOfflineQueue(owner, { onUploaded } = {}) {
  const [state, setState] = useState(() => readQueue(owner))
  const [offline, setOffline] = useState(() => navigator.onLine === false)
  const [stopped, setStopped] = useState(null) // 'session' | 'storage': no se puede seguir subiendo
  const [progress, setProgress] = useState(null) // { done, total } mientras sube
  const [uploadedAt, setUploadedAt] = useState(0) // cuándo entró algo por última vez
  const busy = useRef(false)
  const uploaded = useRef(onUploaded)
  useEffect(() => {
    uploaded.current = onUploaded
  }, [onUploaded])

  const change = useCallback(
    (fn) => {
      const next = fn(readQueue(owner))
      if (!writeQueue(owner, next)) return false
      setState(next)
      return true
    },
    [owner],
  )

  const upload = useCallback(async () => {
    let done = 0
    let saved = 0
    try {
      for (;;) {
        // Salió y entró otra persona mientras subía: lo que falta espera a quien lo digitó (ver signedInAs)
        if (!signedInAs(owner)) break
        const queue = readQueue(owner)
        const next = queue.pending[0]
        if (!next) break
        setProgress({ done, total: done + queue.pending.length })
        let outcome
        try {
          const res = await api.post(next.post, next.data, { timeout: UPLOAD_TIMEOUT_MS })
          // El aviso del servidor (ej. ya estaba en la base) queda en «Ya se subieron»
          outcome = { status: 'saved', message: res.data?.message ?? '' }
        } catch (err) {
          outcome = syncOutcome(err)
        }
        if (outcome.stop === 'network') {
          setOffline(true)
          break
        }
        if (outcome.stop) {
          setStopped(outcome.stop)
          break
        }
        setOffline(false)
        if (!change((s) => settle(s, next, outcome))) {
          setStopped('storage')
          break
        }
        done += 1
        if (outcome.status === 'saved') saved += 1
      }
    } finally {
      setProgress(null)
      if (saved > 0) {
        setUploadedAt(Date.now())
        uploaded.current?.()
      }
    }
  }, [owner, change])

  const sync = useCallback(async () => {
    if (!owner || busy.current || readQueue(owner).pending.length === 0) return
    busy.current = true
    try {
      await oneAtATime(queueKey(owner), upload)
    } finally {
      busy.current = false
    }
  }, [owner, upload])

  useEffect(() => {
    sync()
    const goOnline = () => {
      setOffline(false)
      sync()
    }
    const goOffline = () => setOffline(true)
    // Otra pestaña guardó o subió
    const onStorage = (e) => {
      if (e.key === queueKey(owner)) setState(readQueue(owner))
    }
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    // Se usó lo guardado en el equipo porque el servidor no respondió (ver offlineData.js)
    window.addEventListener(NO_SIGNAL_EVENT, goOffline)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      window.removeEventListener(NO_SIGNAL_EVENT, goOffline)
      window.removeEventListener('storage', onStorage)
    }
  }, [owner, sync])

  useVisibleInterval(sync, RETRY_MS)

  // Guardar uno en el equipo: { ok } | { duplicate } | { full } (sin espacio)
  const save = useCallback(
    (entry) => {
      const added = addPending(readQueue(owner), entry)
      if (added.duplicate || added.full) return added
      if (!writeQueue(owner, added.state)) return { full: true }
      setState(added.state)
      return { ok: true }
    },
    [owner],
  )

  return {
    pending: state.pending,
    results: state.results,
    offline,
    stopped,
    progress,
    uploadedAt,
    save,
    sync,
    markOffline: useCallback(() => setOffline(true), []),
    retry: useCallback((id) => change((s) => retryResult(s, id).state) && sync(), [change, sync]),
    drop: useCallback((id) => change((s) => dropResult(s, id)), [change]),
    clearDone: useCallback(() => change(clearDone), [change]),
  }
}
