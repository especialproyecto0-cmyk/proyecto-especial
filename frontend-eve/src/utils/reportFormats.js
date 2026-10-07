import { navigate } from '../hooks/useHashRoute.js'
import { parseHash } from './hashRoute.js'
import { optionsKey } from './exportOptions.js'

// Formatos de Informes: "cómo sale" un informe (orden, agrupación, columnas,
// papel) con un nombre, para abrirlo con un clic. No guardan filtros (grupo,
// coordinador…): esos se eligen cada vez. Hay dos clases:
// - sugeridos: vienen con EVE (los de Elector que más se usan);
// - del equipo: los guarda Admin o Supervisor y los ve todo el que entra a Informes.

// Lo que va en la URL de un informe y define cómo sale
export const FORMAT_PARAMS = ['orden', 'orden2', 'grupos', 'lugares', 'personas', 'agrupar', 'tipo', 'vista', 'quienes', 'mes']

// Columnas que se pueden elegir en las Planillas (las mismas de rosterPdf.js —
// hay una prueba que lo revisa); aquí sin importar el PDF para no cargarlo antes de tiempo.
export const ROSTER_COLUMN_NAMES = [
  'Cédula',
  'Nombre',
  'Teléfono',
  'Dirección',
  'Barrio',
  'Departamento',
  'Municipio',
  'Zona',
  'Localidad',
  'Puesto',
  'Dirección del puesto',
  'Mesa',
]

export const SUGGESTED_FORMATS = [
  { name: 'Personal por líder, puesto y mesa', reportSlug: 'consolidado', params: { agrupar: 'lider,puesto,mesa', orden: 'nombre' } },
  {
    name: 'Puestos y mesas por coordinador (Día D)',
    reportSlug: 'consolidado',
    params: { agrupar: 'coordinador,puesto,mesa', orden: 'nombre' },
  },
  { name: 'Zona, puesto y mesa', reportSlug: 'consolidado', params: { agrupar: 'zona,puesto,mesa', orden: 'nombre' } },
  {
    name: 'Localidad, coordinador y líder',
    reportSlug: 'consolidado',
    params: { agrupar: 'localidad,coordinador,lider', orden: 'nombre' },
  },
  { name: 'Coordinadores de la A a la Z', reportSlug: 'directorio', params: { orden: 'apellido', orden2: 'ninguno' } },
  {
    name: 'Líderes por cantidad de afiliados',
    reportSlug: 'directorio',
    params: { tipo: 'lideres', orden: 'afiliados-desc', orden2: 'apellido' },
  },
  {
    name: 'Planilla por líder, por puesto y mesa',
    reportSlug: 'planillas',
    params: { grupos: 'coordinador', orden: 'puesto', orden2: 'apellido' },
  },
  {
    name: 'Planilla Día D (cédula, nombre, puesto y mesa)',
    reportSlug: 'planillas',
    params: { grupos: 'coordinador', orden: 'puesto', orden2: 'apellido' },
    output: {
      key: optionsKey(ROSTER_COLUMN_NAMES),
      options: {
        page: { paper: 'carta', orientation: 'portrait', size: 'normal' },
        columns: { hidden: ['Teléfono', 'Dirección', 'Barrio', 'Departamento', 'Zona', 'Localidad'], order: [] },
      },
    },
  },
  {
    name: 'Totales por coordinador, de mayor a menor',
    reportSlug: 'totales-por-coordinador',
    params: { orden: 'total-desc', orden2: 'ninguno' },
  },
  { name: 'Cumpleaños del mes — coordinadores y líderes', reportSlug: 'cumpleanos-y-edades', params: { quienes: 'equipo' } },
  { name: 'Edades por rango', reportSlug: 'cumpleanos-y-edades', params: { vista: 'edades' } },
  {
    name: 'Totales de la campaña por coordinador',
    reportSlug: 'totales-campana',
    params: { tipo: 'coordinadores', orden: 'ingresados-desc', orden2: 'nombre' },
  },
  { name: 'No encontrados por líder', reportSlug: 'no-encontrados', params: { orden: 'lider', orden2: 'apellido' } },
  { name: 'Cruces más recientes', reportSlug: 'cruces', params: { orden: 'fecha-desc', orden2: 'ninguno' } },
]

// La última salida (papel, letra, columnas) que se usó en cada informe — la
// anota la vista previa, y entra al formato al guardarlo.
const lastKey = (slug) => `export_options:last:${slug || 'inicio'}`

export function rememberLastOutput(slug, output) {
  try {
    localStorage.setItem(lastKey(slug), JSON.stringify(output))
  } catch {
    // sin almacenamiento: el formato se guarda sin salida
  }
}

function lastOutput(slug) {
  try {
    return JSON.parse(localStorage.getItem(lastKey(slug)) || 'null')
  } catch {
    return null
  }
}

// Lo que se guarda del informe abierto: sus parámetros de la URL y su última salida
export function captureFormat(name, reportSlug) {
  const { query } = parseHash(window.location.hash)
  const params = Object.fromEntries(FORMAT_PARAMS.filter((p) => query[p]).map((p) => [p, query[p]]))
  return { name, reportSlug, params, output: lastOutput(query.informe ?? reportSlug) }
}

// Abrir un formato: deja lista su salida para la vista previa y abre el
// informe con su orden/agrupación en la URL
export function applyFormat(format) {
  if (format.output?.key) {
    try {
      localStorage.setItem(format.output.key, JSON.stringify(format.output.options))
    } catch {
      // sin almacenamiento: sale con papel y columnas por defecto
    }
    rememberLastOutput(format.reportSlug, format.output)
  }
  const { path } = parseHash(window.location.hash)
  navigate({ path, query: { informe: format.reportSlug, ...format.params } })
}

// Quién está usando la app (para saber si puede guardar o borrar formatos; el servidor igual lo revisa)
export function currentUser() {
  try {
    return JSON.parse(localStorage.getItem('user') || 'null')
  } catch {
    return null
  }
}

export function canSaveFormats() {
  return ['admin', 'supervisor'].includes(currentUser()?.role)
}
