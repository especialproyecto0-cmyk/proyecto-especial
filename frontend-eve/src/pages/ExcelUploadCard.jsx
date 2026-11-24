import { useState, useRef, useMemo } from 'react'
import * as XLSX from 'xlsx'
import api from '../api/axios.js'
import { setUploadBlocker } from '../utils/uploadBlockerStore.js'
import UploadBlockingOverlay from './UploadBlockingOverlay.jsx'
import useNeighborhoods from '../hooks/useNeighborhoods.js'
import { excelNeighborhoods } from '../utils/neighborhoods.js'
import { cityChoicesFor, excelMunicipalities, undecidedCities } from '../utils/municipalities.js'
import useCityOptions from '../hooks/useCityOptions.js'
import ExcelCityChoices from './ExcelCityChoices.jsx'
import { fileTooBig } from '../utils/uploadLimit.js'

// Componente reutilizable de carga con vista previa y validación de columnas.
//
// requiredColumns: columnas que el Excel DEBE tener (si falta alguna, se bloquea la subida)
// optionalColumns: columnas que puede tener pero no son obligatorias
function ExcelUploadCard({ title, endpoint, requiredColumns, optionalColumns = [], extraFields }) {
  const [file, setFile] = useState(null)
  const [workbook, setWorkbook] = useState(null) // guardamos el workbook completo para poder cambiar de hoja sin releer el archivo
  const [sheetNames, setSheetNames] = useState([])
  const [selectedSheet, setSelectedSheet] = useState('')
  const [preview, setPreview] = useState(null) // { headers, rows, missingColumns, extraColumns }
  const [uploading, setUploading] = useState(false)
  const [results, setResults] = useState(null)
  // El archivo entero no sirve (no es un Excel que se pueda leer, o el servidor
  // lo rechazó con su motivo): se dice aquí, debajo del archivo
  const [fileError, setFileError] = useState('')
  const fileInputRef = useRef(null)
  // Lo decidido para las ciudades que no son de la lista (ver ExcelCityChoices)
  const [cityChoices, setCityChoices] = useState({})
  // Las ciudades que agregó el Super Admin también cuentan como de la lista
  const cityOptions = useCityOptions()

  // Arma la vista previa (columnas, filas de muestra, validación) para UNA hoja puntual del workbook
  function buildPreviewForSheet(wb, sheetName) {
    const sheet = wb.Sheets[sheetName]
    const rawRows = XLSX.utils.sheet_to_json(sheet)
    setCityChoices({})

    if (rawRows.length === 0) {
      setPreview({ headers: [], rows: [], totalRows: 0, missingColumns: requiredColumns, extraColumns: [] })
      return
    }

    // Igual que hace el backend: quitamos espacios extra de los NOMBRES de columna
    // Y reconstruimos cada fila con esas llaves ya limpias — si solo limpiábamos los
    // encabezados pero no las filas, buscar "BARRIO" en una fila que todavía tenía
    // la llave "BARRIO " (con espacio) no encontraba nada y salía vacío en la vista previa,
    // aunque el dato sí estuviera ahí.
    const rows = rawRows.map((row) => {
      const clean = {}
      for (const key in row) {
        clean[key.trim()] = row[key]
      }
      return clean
    })

    const headers = Object.keys(rows[0])
    const allExpected = [...requiredColumns, ...optionalColumns]

    const missingColumns = requiredColumns.filter((col) => !headers.includes(col))
    const extraColumns = headers.filter((h) => !allExpected.includes(h))

    setPreview({
      headers,
      rows: rows.slice(0, 5), // solo mostramos las primeras 5 filas como muestra
      totalRows: rows.length,
      missingColumns,
      extraColumns,
      // Para contar cuántos barrios son de la lista (ver ExcelNeighborhoods)
      barrios: headers.includes('BARRIO') ? rows.map((r) => ({ BARRIO: r.BARRIO })) : null,
      // Y las ciudades: las que no son de la lista se deciden antes de subir (ver ExcelCityChoices)
      ciudades: headers.includes('CIUDAD') || headers.includes('MUNICIPIO') ? rows.map((r) => ({ CIUDAD: r.CIUDAD, MUNICIPIO: r.MUNICIPIO })) : null,
    })
  }

  function handleFileSelect(e) {
    const selected = e.target.files[0]
    if (!selected) return
    // Más del tope: se avisa ya, sin leerlo ni mandarlo
    const tooBig = fileTooBig(selected)
    if (tooBig) {
      setFile(null)
      setResults(null)
      setFileError(tooBig)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    setFile(selected)
    setResults(null)
    setFileError('')

    // Leemos el archivo en el navegador, sin mandarlo todavía al servidor
    const reader = new FileReader()
    reader.onload = (event) => {
      let wb = null
      try {
        wb = XLSX.read(event.target.result, { type: 'array' })
      } catch {
        // ej. un PDF o una página web con nombre de Excel
      }
      if (!wb?.SheetNames?.length) {
        setFile(null)
        setFileError('No pudimos leer el archivo. Asegúrate de que sea un Excel (.xlsx).')
        if (fileInputRef.current) fileInputRef.current.value = ''
        return
      }
      const firstSheetName = wb.SheetNames[0]

      setWorkbook(wb)
      setSheetNames(wb.SheetNames)
      setSelectedSheet(firstSheetName)
      buildPreviewForSheet(wb, firstSheetName)
    }
    reader.readAsArrayBuffer(selected)
  }

  // Cuando el usuario cambia de hoja en el desplegable, recalculamos la vista previa
  // usando el workbook que ya tenemos en memoria — no hace falta releer el archivo
  function handleSheetChange(sheetName) {
    setSelectedSheet(sheetName)
    buildPreviewForSheet(workbook, sheetName)
  }

  async function handleUpload() {
    if (!file) return

    setUploading(true)
    setResults(null)
    setFileError('')

    // Prendemos el bloqueo global: tapa toda la app (incluido el sidebar) hasta
    // que la carga termine, para que no se pueda navegar a mitad del proceso.
    const totalRows = preview?.totalRows ?? 0
    setUploadBlocker(
      true,
      `Subiendo ${totalRows} registro${totalRows !== 1 ? 's' : ''}... esto puede tardar unos minutos si son muchos.`,
    )

    const formData = new FormData()
    formData.append('file', file)
    // Le decimos al backend cuál hoja usar (si el Excel tiene una sola, da igual, el backend usa esa)
    formData.append('sheetName', selectedSheet)
    // Lo que se decidió para cada ciudad que no es de la lista (el servidor lo aplica a sus filas)
    if (cityCheck?.unknown.length) formData.append('cityChoices', JSON.stringify(cityChoicesFor(cityCheck.unknown, cityChoices)))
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
      setWorkbook(null)
      setSheetNames([])
      setSelectedSheet('')
    } catch (err) {
      // Si el servidor dice por qué no sirve el archivo, se muestra tal cual
      const reason = [400, 413].includes(err.response?.status) ? err.response?.data?.message : null
      if (typeof reason === 'string' && reason) setFileError(reason)
      else setResults([{ success: false, message: 'Error al subir el archivo' }])
    } finally {
      setUploading(false)
      // Apagamos el bloqueo pase lo que pase (éxito o error) — nunca debe quedar
      // la pantalla trabada si algo falla.
      setUploadBlocker(false)
    }
  }

  function handleCancel() {
    setFileError('')
    setFile(null)
    setWorkbook(null)
    setSheetNames([])
    setSelectedSheet('')
    setPreview(null)
    setResults(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  // Las ciudades del Excel contra la lista (de nuevo si llegan las que agregó el Super Admin)
  const cityCheck = useMemo(
    () => (preview?.ciudades && preview.missingColumns.length === 0 ? excelMunicipalities(preview.ciudades) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cityOptions: al llegar las agregadas, se vuelve a revisar
    [preview, cityOptions],
  )
  const citiesPending = cityCheck ? undecidedCities(cityCheck.unknown, cityChoices) : 0
  const canUpload = file && preview && preview.missingColumns.length === 0 && citiesPending === 0

  // Con 40 mil filas, pintar una <tr> por cada una cuelga el navegador un buen
  // rato — nadie se pone a revisar 40 mil "✓ Nuevo" de todas formas. Los
  // errores SIEMPRE se ven completos (son los que hay que corregir); los que
  // sí se cargaron bien se muestran solo hasta el tope, como muestra.
  const RESULTS_DISPLAY_CAP = 200
  const failedResults = results?.filter((r) => !r.success) ?? []
  const succeededResults = results?.filter((r) => r.success) ?? []
  // Se habían eliminado y el Admin los vuelve a subir: «volvieron a entrar», sin alerta
  const returnedCount = succeededResults.filter((r) => r.returnedAfterRemoval).length
  const shownSucceeded = succeededResults.slice(0, RESULTS_DISPLAY_CAP)
  const hiddenSucceededCount = succeededResults.length - shownSucceeded.length
  const displayResults = [...failedResults, ...shownSucceeded]

  return (
    <div className="bg-white rounded-lg shadow p-4">
      {/* Vive aquí mismo: cuando el bloqueo se prende (desde handleUpload), se monta
          sobre TODA la página vía portal, sin importar dónde esté esta tarjeta */}
      <UploadBlockingOverlay />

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
        disabled={uploading}
        className="text-sm text-gray-600 mb-3"
      />

      {fileError && (
        <p role="alert" className="text-sm text-red-600 -mt-1 mb-3">
          {fileError}
        </p>
      )}

      {/* Solo aparece si el Excel tiene más de una hoja */}
      {sheetNames.length > 1 && (
        <div className="mb-3">
          <label className="text-xs text-gray-500 block mb-1">Hoja a usar</label>
          <select
            value={selectedSheet}
            onChange={(e) => handleSheetChange(e.target.value)}
            disabled={uploading}
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            {sheetNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}

      {preview && (
        <div className="mb-3">
          {preview.missingColumns.length > 0 ? (
            <div className="bg-red-50 border border-red-200 rounded p-3 mb-2">
              <p className="text-sm text-red-700 font-medium">
                ⚠ Faltan columnas obligatorias: {preview.missingColumns.join(', ')}
              </p>
              <p className="text-xs text-red-600 mt-1">
                {sheetNames.length > 1
                  ? 'Elige otra hoja o corrige el Excel.'
                  : 'Corrige el Excel y vuelve a seleccionarlo.'}
              </p>
            </div>
          ) : (
            <div className="bg-green-50 border border-green-200 rounded p-3 mb-2">
              <p className="text-sm text-green-700 font-medium">
                ✓ Formato correcto — {preview.totalRows} fila{preview.totalRows !== 1 ? 's' : ''} detectada{preview.totalRows !== 1 ? 's' : ''}
              </p>
            </div>
          )}

          {preview.barrios && preview.missingColumns.length === 0 && <ExcelNeighborhoods rows={preview.barrios} />}
          {cityCheck && <ExcelCityChoices check={cityCheck} choices={cityChoices} onChange={setCityChoices} />}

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
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm mb-2">
            <span className="text-gray-600">
              {results.filter((r) => r.success).length} de {results.length} cargados
            </span>
            <span className="text-green-600">
              {results.filter((r) => r.success && r.isNew).length} nuevos
            </span>
            <span className="text-blue-600">
              {results.filter((r) => r.success && !r.isNew).length} actualizados (ya existían)
            </span>
            {returnedCount > 0 && (
              <span data-testid="returned-after-removal" className="text-gray-700">
                {returnedCount} {returnedCount === 1 ? 'volvió' : 'volvieron'} a entrar (se {returnedCount === 1 ? 'había' : 'habían'} eliminado
                antes)
              </span>
            )}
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
                {displayResults.map((r, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="px-3 py-2 text-gray-700">{r.cedula}</td>
                    <td className="px-3 py-2 text-gray-700">{r.firstName} {r.lastName}</td>
                    <td className="px-3 py-2">
                      {r.success ? (
                        r.isNew ? (
                          <span className="text-green-600">✓ Nuevo{r.returnedAfterRemoval ? ' · volvió a entrar' : ''}</span>
                        ) : (
                          <span className="text-blue-600">↻ Actualizado</span>
                        )
                      ) : (
                        <span className="text-red-500" title={r.message}>✗ {r.message || 'Error'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {hiddenSucceededCount > 0 && (
              <p className="text-xs text-gray-400 px-3 py-2 border-t border-gray-100">
                ... y {hiddenSucceededCount} más se cargaron correctamente (no se muestran todos, para no trabar el navegador)
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// Los barrios del Excel contra la lista (Super Admin › Barrios): los que no
// están entran igual y quedan por revisar
function ExcelNeighborhoods({ rows }) {
  const { names, aliases } = useNeighborhoods()
  if (names.length === 0) return null
  const { listed, unknown, unknownRows } = excelNeighborhoods(rows, names, aliases)
  if (listed + unknownRows === 0) return null
  if (unknownRows === 0) {
    return <p className="text-xs text-green-700 mb-2">✓ Barrios: {listed === 1 ? 'el de la fila es' : `los ${listed.toLocaleString('es-CO')} son`} de la lista.</p>
  }
  const shown = unknown.slice(0, 4).map((u) => u.name)
  return (
    <div className="bg-amber-50 border border-amber-200 rounded p-3 mb-2 text-xs text-amber-900">
      <p>
        <b>Barrios:</b> {listed.toLocaleString('es-CO')} de la lista · {unknownRows.toLocaleString('es-CO')}{' '}
        {unknownRows === 1 ? 'fila trae un barrio' : 'filas traen un barrio'} que no está ({shown.join(', ')}
        {unknown.length > shown.length ? ` y ${unknown.length - shown.length} más` : ''}).
      </p>
      <p className="mt-1">Entran igual, y {unknown.length === 1 ? 'ese barrio queda' : 'esos barrios quedan'} por revisar en Super Admin › Barrios.</p>
    </div>
  )
}

export default ExcelUploadCard
