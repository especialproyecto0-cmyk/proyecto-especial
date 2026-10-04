import { createContext, useContext } from 'react'
import { campaignHas } from '../utils/campaignFeatures.js'

// Tipo de campaña de quien usa la app ('concejal' | 'edil'), para que cada
// pantalla esconda lo que su campaña no tiene (ver utils/campaignFeatures.js).
// Fuera de un proveedor (Líder, Coordinador...) es 'concejal': todo como siempre.
export const CampaignContext = createContext('concejal')

export function useCampaignHas(feature) {
  return campaignHas(useContext(CampaignContext), feature)
}
