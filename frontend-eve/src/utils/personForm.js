import { cellphoneProblem, cleanPhone } from './addressFormat.js'
import { municipalityProblem } from './municipalities.js'

// Lo común de los formularios de persona (Cargas › Manual y la pantalla del
// Digitador): mismos formatos, mismas reglas — ver PersonFormFields.jsx.

// Convierte campos opcionales vacíos ("") en undefined, para que el backend
// no intente buscar una relación (ej. un Grupo) con un código vacío
export function cleanPayload(data) {
  const cleaned = {}
  for (const key in data) {
    if (key.endsWith('Problem')) continue // avisos del formulario, no datos
    cleaned[key] = data[key] === '' ? undefined : data[key]
  }
  for (const key of ['phone', 'phone2']) if (cleaned[key]) cleaned[key] = cleanPhone(cleaned[key])
  return cleaned
}

// Lo que impide guardar a una persona: la dirección a medias, el celular mal
// escrito o una ciudad que no es de la lista.
export function personProblem(data) {
  return data.addressProblem || cellphoneProblem(data.phone) || municipalityProblem(data.municipality)
}
