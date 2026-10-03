import { createContext, useContext } from 'react'

// Ficha de consulta en cascada (ver PersonDetailProvider) — cualquier pantalla
// dentro del proveedor puede abrir la ficha de una cédula con openPerson().
// Fuera de un proveedor devuelve null, y PersonLink se pinta como texto plano.
export const PersonDetailContext = createContext(null)

export function usePersonDetail() {
  return useContext(PersonDetailContext)
}
