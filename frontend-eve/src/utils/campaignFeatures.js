// Qué módulos tiene cada tipo de campaña (lo mismo que el servidor permite,
// ver backend tenancy/campaign-features.ts — aquí solo se esconde lo que de
// todas formas el servidor rechazaría).
// Concejal: todo. Edil: cargar su información y ver lo relacionado con el
// censo — sin la foto del volante ('photos': Revisión de fotos), credenciales,
// pedagogía, llamadas, transporte, censo (lo maneja el Super Admin), comparar
// bases, los interruptores de Configuración ni las Actividades con los líderes
// (punto 64). La foto de la persona ('personPhotos': ficha, Manual, Cargas ›
// Fotos de personas) sí la tiene.
const EDIL_WITHOUT = new Set([
  'photos',
  'credentials',
  'pedagogy',
  'calls',
  'transport',
  'census',
  'externalCross',
  'settingsToggles',
  'mapColorModes',
  'activities',
  // El líder que digita su propia gente (punto 91): en la Edil tampoco digita el coordinador
  'leaderDigit',
])

export function campaignHas(campaignType, feature) {
  if (!feature) return true
  return campaignType !== 'edil' || !EDIL_WITHOUT.has(feature)
}
