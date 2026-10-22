import { useState } from 'react'
import api from '../api/axios.js'
import { coordinatorRow, leaderRow, affiliateRow } from '../utils/exportRows.js'

const EXPORTS = [
  { id: 'coordinators', label: 'Coordinadores', endpoint: '/coordinators', sheet: 'Coordinadores', toRow: coordinatorRow },
  { id: 'leaders', label: 'Líderes', endpoint: '/leaders', sheet: 'Lideres', toRow: leaderRow },
  { id: 'affiliates', label: 'Afiliados', endpoint: '/affiliates', sheet: 'Afiliados', toRow: affiliateRow },
]

// Los nombres de los grupos (código → nombre), para la columna NOMBRE GRUPO.
// Si no se pueden traer, esa columna sale vacía y lo demás igual.
async function loadGroupNames() {
  try {
    const res = await api.get('/groups')
    return new Map(res.data.map((g) => [g.code, g.name]))
  } catch {
    return new Map()
  }
}

function ExportPanel() {
  const [downloading, setDownloading] = useState(null) // id del que está descargando, o null

  async function handleExport(spec) {
    setDownloading(spec.id)
    try {
      const [response, groupNames] = await Promise.all([api.get(spec.endpoint), loadGroupNames()])
      if (response.data.length === 0) {
        alert(`No hay ${spec.label.toLowerCase()} para exportar todavía`)
        return
      }
      const rows = response.data.map((item) => spec.toRow(item, groupNames))
      const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
      exportToExcel(rows, spec.sheet, `${spec.id}_${todayStamp()}.xlsx`)
    } catch {
      alert(`Error al exportar ${spec.label.toLowerCase()}`)
    } finally {
      setDownloading(null)
    }
  }

  // Los 3 de una sola vez, cada uno en su propia hoja del MISMO Excel — para no
  // tener que descargar y volver a abrir 3 archivos sueltos cuando se quiere
  // todo junto. Si algún grupo viene vacío, esa hoja sale con "Sin datos" en
  // vez de bloquear la descarga de los otros dos (mismo comportamiento que ya
  // usan los reportes "por coordinador, hoja aparte").
  async function handleExportAll() {
    setDownloading('all')
    try {
      const [groupNames, ...responses] = await Promise.all([loadGroupNames(), ...EXPORTS.map((spec) => api.get(spec.endpoint))])
      if (responses.every((r) => r.data.length === 0)) {
        alert('No hay nada cargado todavía para exportar')
        return
      }
      const groups = EXPORTS.map((spec, i) => ({ sheetName: spec.sheet, rows: responses[i].data.map((item) => spec.toRow(item, groupNames)) }))
      const { exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
      exportGroupedToExcel(groups, `todo_completo_${todayStamp()}.xlsx`)
    } catch {
      alert('Error al exportar todo')
    } finally {
      setDownloading(null)
    }
  }

  return (
    <div>
      <p className="text-sm text-gray-600 mb-4">
        Descarga lo que ya está cargado en el sistema, en el mismo formato con el que se sube por Excel — sirve
        de respaldo, o para juntar en un solo archivo lo subido por Excel más lo que agregaste a mano en "Manual".
        Junto a cada cédula sale el nombre de su coordinador, líder y grupo; en la vista previa, con «Columnas»,
        quitas o cambias de orden las que quieras. Al volver a subir el archivo, esos nombres se ignoran.
      </p>

      <div className="bg-white rounded-lg shadow p-4 mb-4 border-2 border-purple-200">
        <p className="text-sm font-medium text-gray-700 mb-1">Todo junto</p>
        <p className="text-xs text-gray-500 mb-3">
          Coordinadores, Líderes y Afiliados de una sola vez, cada uno en su propia hoja del mismo Excel.
        </p>
        <button
          onClick={handleExportAll}
          disabled={downloading === 'all'}
          className="w-full sm:w-auto bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {downloading === 'all' ? 'Preparando...' : 'Ver todo (3 hojas)'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {EXPORTS.map((spec) => (
          <div key={spec.id} className="bg-white rounded-lg shadow p-4">
            <p className="text-sm font-medium text-gray-700 mb-3">{spec.label}</p>
            <button
              onClick={() => handleExport(spec)}
              disabled={downloading === spec.id}
              className="w-full bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              {downloading === spec.id ? 'Preparando...' : 'Ver Excel'}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

export default ExportPanel
