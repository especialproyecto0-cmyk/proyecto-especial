import { createContext, useContext } from 'react'
import { campaignHas } from '../utils/campaignFeatures.js'

// Tipo de campaña de quien usa la app ('concejal' | 'edil'), para que cada
// pantalla esconda lo que su campaña no tiene (ver utils/campaignFeatures.js).
// Fuera de un proveedor (Líder, Coordinador...) es 'concejal': todo como siempre.
export const CampaignContext = createContext('concejal')

export function useCampaignHas(feature) {
  return campaignHas(useContext(CampaignContext), feature)
}

// Si la campaña tiene el cruce con el censo (docs/contexto.md, punto 66): el Super Admin se lo puede
// quitar. Sin él, lo que usa el puesto de cada afiliado dice que no lo hay (ver NoCensusNotice).
// Fuera de un proveedor: sí, como siempre.
export const CensusContext = createContext(true)

export function useCensusOn() {
  return useContext(CensusContext)
}
