import { useState } from 'react'
import api from '../api/axios.js'

// Mismas columnas que espera cada carga masiva (ver *.controller.ts de cada uno) —
// así el Excel que sale de aquí se puede volver a subir tal cual si hace falta.
function coordinatorRow(c) {
  return {
    CEDULA: c.personCedula,
    NOMBRES: c.person?.firstName ?? '',
    APELLIDOS: c.person?.lastName ?? '',
    DIRECCION: c.person?.address ?? '',
    BARRIO: c.person?.neighborhood ?? '',
    CIUDAD: c.person?.municipality ?? '',
    TELCELU: c.person?.phone ?? '',
    TELFIJO: c.person?.phone2 ?? '',
    EMAIL: c.person?.email ?? '',
    SEXO: c.person?.sex ?? '',
    GRUPO: c.groupCode ?? '',
    FECNAC: c.person?.birthDate ?? '',
  }
}

function leaderRow(l) {
  return {
    COORDINA: l.coordinatorCedula ?? '',
    CEDULA: l.personCedula,
    NOMBRES: l.person?.firstName ?? '',
    APELLIDOS: l.person?.lastName ?? '',
    DIRECCION: l.person?.address ?? '',
    BARRIO: l.person?.neighborhood ?? '',
    CIUDAD: l.person?.municipality ?? '',
    TELCELU: l.person?.phone ?? '',
    TELFIJO: l.person?.phone2 ?? '',
    EMAIL: l.person?.email ?? '',
    SEXO: l.person?.sex ?? '',
    FECNAC: l.person?.birthDate ?? '',
  }
}

function affiliateRow(a) {
  return {
    COORDINA: a.leader?.coordinatorCedula ?? '',
    LIDER: a.leaderCedula,
    CEDULA: a.personCedula,
    NOMBRES: a.person?.firstName ?? '',
    APELLIDOS: a.person?.lastName ?? '',
    DIRECCION: a.person?.address ?? '',
    BARRIO: a.person?.neighborhood ?? '',
    CIUDAD: a.person?.municipality ?? '',
    TELCELU: a.person?.phone ?? '',
    TELFIJO: a.person?.phone2 ?? '',
    EMAIL: a.person?.email ?? '',
  }
}

const EXPORTS = [
  { id: 'coordinators', label: 'Coordinadores', endpoint: '/coordinators', sheet: 'Coordinadores', toRow: coordinatorRow },
  { id: 'leaders', label: 'Líderes', endpoint: '/leaders', sheet: 'Lideres', toRow: leaderRow },
  { id: 'affiliates', label: 'Afiliados', endpoint: '/affiliates', sheet: 'Afiliados', toRow: affiliateRow },
]

function ExportPanel() {
  const [downloading, setDownloading] = useState(null) // id del que está descargando, o null

  async function handleExport(spec) {
    setDownloading(spec.id)
    try {
      const response = await api.get(spec.endpoint)
      if (response.data.length === 0) {
        alert(`No hay ${spec.label.toLowerCase()} para exportar todavía`)
        return
      }
      const rows = response.data.map(spec.toRow)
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
      const responses = await Promise.all(EXPORTS.map((spec) => api.get(spec.endpoint)))
      if (responses.every((r) => r.data.length === 0)) {
        alert('No hay nada cargado todavía para exportar')
        return
      }
      const groups = EXPORTS.map((spec, i) => ({ sheetName: spec.sheet, rows: responses[i].data.map(spec.toRow) }))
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
          {downloading === 'all' ? 'Descargando...' : 'Descargar todo (3 hojas)'}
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
              {downloading === spec.id ? 'Descargando...' : 'Descargar Excel'}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

export default ExportPanel
