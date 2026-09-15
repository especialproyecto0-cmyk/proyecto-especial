import { useState, useRef } from 'react'
import * as XLSX from 'xlsx'
import api from '../api/axios.js'

// Componente reutilizable de carga con vista previa y validación de columnas.
//
// requiredColumns: columnas que el Excel DEBE tener (si falta alguna, se bloquea la subida)
// optionalColumns: columnas que puede tener pero no son obligatorias
function ExcelUploadCard({ title, endpoint, requiredColumns, optionalColumns = [], extraFields }) {
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null) // { headers, rows, missingColumns, extraColumns }
  const [uploading, setUploading] = useState(false)
  const [results, setResults] = useState(null)
  const fileInputRef = useRef(null)

  function handleFileSelect(e) {
    const selected = e.target.files[0]
    if (!selected) return

    setFile(selected)
    setResults(null)

    // Leemos el archivo en el navegador, sin mandarlo todavía al servidor
    const reader = new FileReader()
    reader.onload = (event) => {
      const workbook = XLSX.read(event.target.result, { type: 'array' })
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(firstSheet)

      if (rows.length === 0) {
        setPreview({ headers: [], rows: [], missingColumns: requiredColumns, extraColumns: [] })
        return
      }

      // Los "headers" son las llaves del primer objeto (limpiando espacios extra)
      const headers = Object.keys(rows[0]).map((h) => h.trim())
      const allExpected = [...requiredColumns, ...optionalColumns]

      const missingColumns = requiredColumns.filter((col) => !headers.includes(col))
      const extraColumns = headers.filter((h) => !allExpected.includes(h))

      setPreview({
        headers,
        rows: rows.slice(0, 5), // solo mostramos las primeras 5 filas como muestra
        totalRows: rows.length,
        missingColumns,
        extraColumns,
      })
    }
    reader.readAsArrayBuffer(selected)
  }

  async function handleUpload() {
    if (!file) return

    setUploading(true)
    setResults(null)

    const formData = new FormData()
    formData.append('file', file)
    // Campos extra opcionales (ej. leaderCedula cuando se elige manualmente)
    if (extraFields) {
      Object.entries(extraFields).forEach(([key, value]) => {
        if (value) formData.append(key, value)
      })
    }

    try {
      const response = await api.post(endpoint, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setResults(response.data)
      setPreview(null)
      setFile(null)
    } catch (err) {
      setResults([{ success: false, message: 'Error al subir el archivo' }])
    } finally {
      setUploading(false)
    }
  }

  function handleCancel() {
    setFile(null)
    setPreview(null)
    setResults(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const canUpload = file && preview && preview.missingColumns.length === 0

  return (
    <div className="bg-white rounded-lg shadow p-4">
      {title && <p className="font-medium text-gray-800 mb-1">{title}</p>}

      {!file && (
        <p className="text-xs text-gray-400 mb-2">
          Columnas esperadas: <span className="text-green-700">{requiredColumns.join(', ')}</span>
          {optionalColumns.length > 0 && (
            <> (opcionales: <span className="text-gray-500">{optionalColumns.join(', ')}</span>)</>
          )}
        </p>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls"
        onChange={handleFileSelect}
        className="text-sm text-gray-600 mb-3"
      />

      {preview && (
        <div className="mb-3">
          {preview.missingColumns.length > 0 ? (
            <div className="bg-red-50 border border-red-200 rounded p-3 mb-2">
              <p className="text-sm text-red-700 font-medium">
                ⚠ Faltan columnas obligatorias: {preview.missingColumns.join(', ')}
              </p>
              <p className="text-xs text-red-600 mt-1">Corrige el Excel y vuelve a seleccionarlo.</p>
            </div>
          ) : (
            <div className="bg-green-50 border border-green-200 rounded p-3 mb-2">
              <p className="text-sm text-green-700 font-medium">
                ✓ Formato correcto — {preview.totalRows} fila{preview.totalRows !== 1 ? 's' : ''} detectada{preview.totalRows !== 1 ? 's' : ''}
              </p>
            </div>
          )}

          {preview.extraColumns.length > 0 && (
            <p className="text-xs text-yellow-600 mb-2">
              ℹ Columnas que no se van a usar: {preview.extraColumns.join(', ')}
            </p>
          )}

          {preview.headers.length > 0 && (
            <div className="border border-gray-200 rounded overflow-x-auto">
              <table className="text-xs w-full">
                <thead className="bg-gray-50">
                  <tr>
                    {preview.headers.map((h) => (
                      <th
                        key={h}
                        className={`text-left px-2 py-1.5 font-medium whitespace-nowrap ${
                          preview.missingColumns.includes(h)
                            ? 'text-red-600'
                            : optionalColumns.includes(h) || requiredColumns.includes(h)
                              ? 'text-green-700'
                              : 'text-yellow-600'
                        }`}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row, i) => (
                    <tr key={i} className="border-t border-gray-100">
                      {preview.headers.map((h) => (
                        <td key={h} className="px-2 py-1.5 text-gray-600 whitespace-nowrap">
                          {String(row[h] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.totalRows > 5 && (
                <p className="text-xs text-gray-400 px-2 py-1">... y {preview.totalRows - 5} filas más</p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <button
          onClick={handleUpload}
          disabled={!canUpload || uploading}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {uploading ? 'Subiendo...' : 'Subir'}
        </button>

        {file && (
          <button
            onClick={handleCancel}
            disabled={uploading}
            className="text-gray-500 text-sm px-4 py-2 rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-50"
          >
            Cancelar
          </button>
        )}
      </div>

      {results && (
        <div className="mt-3">
          <div className="flex gap-4 text-sm mb-2">
            <span className="text-gray-600">
              {results.filter((r) => r.success).length} de {results.length} cargados
            </span>
            <span className="text-green-600">
              {results.filter((r) => r.success && r.isNew).length} nuevos
            </span>
            <span className="text-blue-600">
              {results.filter((r) => r.success && !r.isNew).length} actualizados (ya existían)
            </span>
          </div>
          <div className="max-h-48 overflow-y-auto border border-gray-200 rounded">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Cédula</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Nombre</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Estado</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="px-3 py-2 text-gray-700">{r.cedula}</td>
                    <td className="px-3 py-2 text-gray-700">{r.firstName} {r.lastName}</td>
                    <td className="px-3 py-2">
                      {r.success ? (
                        r.isNew ? (
                          <span className="text-green-600">✓ Nuevo</span>
                        ) : (
                          <span className="text-blue-600">↻ Actualizado</span>
                        )
                      ) : (
                        <span className="text-red-500" title={r.message}>✗ Error</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

export default ExcelUploadCard