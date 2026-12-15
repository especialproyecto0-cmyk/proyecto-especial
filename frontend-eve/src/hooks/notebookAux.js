import { createContext, useContext } from 'react'
import { titleCaseName } from '../utils/homeSummary.js'

// ¿Quien usa la libreta es el Auxiliar del Visor? (docs/contexto.md, punto 60). La libreta es la de
// su Visor: no baja Excel ni PDF, ve solo sus notas y cambia o borra solo lo que creó (eso lo dice el
// servidor en cada cosa: canChange). Fuera de la libreta vale false.
export const NotebookAuxContext = createContext(false)

export function useNotebookAux() {
  return useContext(NotebookAuxContext)
}

// «Creada por ti» · «Creada por Ana Rojas» (by viene del servidor: null si no hace falta decirlo)
export function createdBy(by, word = 'Creada') {
  if (!by) return null
  return by === 'tú' ? `${word} por ti` : `${word} por ${titleCaseName(by)}`
}

// El auxiliar sin su Visor (el Visor ya no está, está suspendido o se le venció el plazo): el servidor
// responde 403 con el motivo, ya escrito para él. Ese motivo, o '' si el error es otro (hallazgo n.º 105).
export function auxBlockedReason(aux, err) {
  const message = err?.response?.data?.message
  return aux && err?.response?.status === 403 && typeof message === 'string' ? message : ''
}
