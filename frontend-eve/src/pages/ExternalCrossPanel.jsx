import { useState, useRef } from 'react'
import api from '../api/axios.js'

// Comparar con otra Base de Datos: subes una lista de cédulas de un tercero
// (normalmente una sola columna, con o sin encabezado) y se cruza contra TUS
// propios afiliados — para ver con qué líderes coincide más esa información.
// No se guarda nada: es un cálculo de un solo uso sobre lo que ya hay en EVE.
function ExternalCrossPanel() {
  const [file, setFile] = useState(null)
  const [comparing, setComparing] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const fileInputRef = useRef(null)

  function handleFileSelect(e) {
    setFile(e.target.files[0] ?? null)
    setResult(null)
    setError('')
  }

  async function handleCompare() {
    if (!file) return
    setComparing(true)
    setResult(null)
    setError('')

    const formData = new FormData()
    formData.append('file', file)

    try {
      const response = await api.post('/external-cross', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setResult(response.data)
    } catch (err) {
      setError(err.response?.data?.message || 'Error al comparar el archivo')
    } finally {
      setComparing(false)
    }
  }

  function handleReset() {
    setFile(null)
    setResult(null)
    setError('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function buildGroups() {
    const coincidenciasRows = result.coincidencias.map((m, index) => ({
      '#': index + 1,
      Cédula: m.cedula,
      Nombre: m.nombre,
      'CC Líder': m.leaderCedula,
      'Nombre Líder': m.leaderNombre,
      'CC Coordinador': m.coordinatorCedula,
      'Nombre Coordinador': m.coordinatorNombre,
    }))

    const rankingRows = result.ranking.map((r, index) => ({
      '#': index + 1,
      'Nombre Líder': r.leaderNombre,
      'CC Líder': r.leaderCedula,
      'Nombre Coordinador': r.coordinatorNombre,
      Coincidencias: r.coincidencias,
      'Total de sus afiliados': r.totalAfiliados,
      '% de coincidencia': `${r.porcentaje}%`,
    }))

    const noCoincidenciasRows = result.noCoincidencias.map((cedula, index) => ({
      '#': index + 1,
      Cédula: cedula,
    }))

    return [
      { sheetName: 'Coincidencias', sectionTitle: `Coincidencias — ${result.totalCoincidencias} de ${result.totalExterno} cédulas`, rows: coincidenciasRows },
      { sheetName: 'Por Líder', sectionTitle: 'Ranking de coincidencias por Líder', rows: rankingRows },
      { sheetName: 'No encontrados', sectionTitle: `Cédulas de la lista que no coinciden con ningún afiliado — ${result.totalNoCoincidencias}`, rows: noCoincidenciasRows },
    ]
  }

  async function handleDownloadExcel() {
    const { exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportGroupedToExcel(buildGroups(), `comparar_base_externa_${todayStamp()}.xlsx`)
  }

  async function handleDownloadPdf() {
    const { exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportGroupedToPdf('Comparar con otra Base de Datos', buildGroups(), `comparar_base_externa_${todayStamp()}.pdf`)
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Comparar con otra Base de Datos</p>
      <p className="text-xs text-gray-500 mb-3">
        Sube un Excel con una lista de cédulas de un tercero (normalmente una sola columna, con o sin encabezado —
        no importa) y se cruza contra tus propios afiliados, para ver con qué Líderes coincide más esa información.
      </p>

      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleFileSelect}
        disabled={comparing}
        className="text-sm text-gray-600 mb-3"
      />

      <div className="flex gap-2 mb-3">
        <button
          onClick={handleCompare}
          disabled={!file || comparing}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {comparing ? 'Comparando...' : 'Comparar'}
        </button>
        {(file || result) && (
          <button
            onClick={handleReset}
            disabled={comparing}
            className="text-gray-500 text-sm px-4 py-2 rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-50"
          >
            Limpiar
          </button>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded p-3 mb-3 text-sm text-red-700">{error}</div>
      )}

      {result && (
        <div className="mt-2">
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="bg-gray-50 rounded p-3 text-center">
              <p className="text-2xl font-bold text-gray-800">{result.totalExterno}</p>
              <p className="text-xs text-gray-500">Cédulas en la lista</p>
            </div>
            <div className="bg-green-50 rounded p-3 text-center">
              <p className="text-2xl font-bold text-green-700">{result.totalCoincidencias}</p>
              <p className="text-xs text-gray-500">Coinciden con un afiliado</p>
            </div>
            <div className="bg-gray-50 rounded p-3 text-center">
              <p className="text-2xl font-bold text-gray-600">{result.totalNoCoincidencias}</p>
              <p className="text-xs text-gray-500">No coinciden</p>
            </div>
          </div>

          <p className="font-medium text-gray-800 mb-2">Líderes con más coincidencias</p>
          <div className="max-h-72 overflow-y-auto border border-gray-200 rounded mb-4">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Líder</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Coordinador</th>
                  <th className="text-right px-3 py-2 font-medium text-gray-600">Coincidencias</th>
                  <th className="text-right px-3 py-2 font-medium text-gray-600">De sus afiliados</th>
                  <th className="text-right px-3 py-2 font-medium text-gray-600">%</th>
                </tr>
              </thead>
              <tbody>
                {result.ranking.map((r) => (
                  <tr key={r.leaderCedula} className="border-t border-gray-100">
                    <td className="px-3 py-2 text-gray-700">{r.leaderNombre}</td>
                    <td className="px-3 py-2 text-gray-500">{r.coordinatorNombre}</td>
                    <td className="px-3 py-2 text-right font-medium text-gray-800">{r.coincidencias}</td>
                    <td className="px-3 py-2 text-right text-gray-500">{r.totalAfiliados}</td>
                    <td className="px-3 py-2 text-right text-gray-500">{r.porcentaje}%</td>
                  </tr>
                ))}
                {result.ranking.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-gray-400">
                      Ningún líder tiene afiliados en esa lista
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleDownloadExcel}
              className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700"
            >
              Descargar Excel
            </button>
            <button
              onClick={handleDownloadPdf}
              className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800"
            >
              Descargar PDF
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default ExternalCrossPanel
