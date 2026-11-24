import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { setUploadBlocker } from '../utils/uploadBlockerStore.js'
import UploadBlockingOverlay from './UploadBlockingOverlay.jsx'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { showError, showInfo } from '../utils/notice.js'
import CensusSwitchDialog from './CensusSwitchDialog.jsx'
import { fileTooBig } from '../utils/uploadLimit.js'

const formatCount = (n) => (n ?? 0).toLocaleString('es-CO')
const formatDay = (at) => new Date(at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' })

// Punto de partida: 'not_crossed' es el valor por defecto de TODO afiliado nuevo,
// venga de Excel o de "Manual" — nadie lo pone a mano, así que contar cuántos
// siguen así es exactamente "cuántos le faltan al último cruce".
function CrossStatusChip({ stats }) {
    if (!stats) return null
    if (stats.total === 0) {
        return <span className="text-xs px-2.5 py-1 rounded-full bg-gray-100 text-gray-500 font-medium">Sin afiliados todavía</span>
    }
    if (stats.pending === 0) {
        return <span className="text-xs px-2.5 py-1 rounded-full bg-green-100 text-green-700 font-medium">✓ Todo cruzado</span>
    }
    return <span className="text-xs px-2.5 py-1 rounded-full bg-amber-100 text-amber-700 font-medium">⚠ {stats.pending} sin cruzar</span>
}

// El censo es UNO para todas las campañas. platform=true: el panel del Super
// Admin — sube los archivos, reimporta, registros a mano, y cruza TODAS las
// campañas. platform=false: una campaña Concejal — ve el estado y cruza SUS
// afiliados (subir el censo se lo cambiaría a todas, por eso no).
function CensusPanel({ onCountChange, platform = false }) {
    const [status, setStatus] = useState(null)
    const [statusLoading, setStatusLoading] = useState(true)
    const [censoFile, setCensoFile] = useState(null)
    const [divipolFile, setDivipolFile] = useState(null)
    const [uploading, setUploading] = useState(false)
    const [crossing, setCrossing] = useState(false)
    const [crossResult, setCrossResult] = useState(null)
    const [crossStats, setCrossStats] = useState(null) // { total, pending }
    const [campaignStats, setCampaignStats] = useState([]) // solo Super Admin: una fila por campaña
    const [crossAllResults, setCrossAllResults] = useState(null)
    const [crossingCampaign, setCrossingCampaign] = useState(null) // id de la campaña que se está cruzando sola
    // Solo Super Admin: la ventana de quitarle o devolverle el censo a una campaña (punto 67)
    const [switching, setSwitching] = useState(null) // { mode: 'off' | 'on', campaign }
    const [uploadNotice, setUploadNotice] = useState('')

    const [reimporting, setReimporting] = useState(false)

    const [extraCount, setExtraCount] = useState(null)
    const [extraFile, setExtraFile] = useState(null)
    const [uploadingExtra, setUploadingExtra] = useState(false)
    const [extraResult, setExtraResult] = useState(null)

    useEffect(() => {
        loadStatus()
        loadCrossStats()
        loadExtraCount()
        resumeCensoImportIfRunning()
    }, [])

    // Refresco silencioso: si agregas afiliados desde otra pestaña del navegador
    // (o alguien más lo hace), el indicador se pone al día solo.
    useVisibleInterval(loadCrossStats, 30_000)

    // Mientras a una campaña se le está quitando el censo, la lista dice cómo va (cada 2 s)
    const removing = campaignStats.some((c) => c.removing)
    useEffect(() => {
        if (!removing) return undefined
        const t = setTimeout(loadCrossStats, 2000)
        return () => clearTimeout(t)
    }, [removing, campaignStats]) // eslint-disable-line react-hooks/exhaustive-deps

    // Si recargaste la página (o la abriste en otra pestaña) mientras la
    // importación seguía corriendo en el servidor, esto retoma la pantalla de
    // progreso en vez de dejarte creyendo que no está pasando nada.
    async function resumeCensoImportIfRunning() {
        try {
            const { data } = await api.get('/census/censo-import-status')
            if (data.running) pollCensoImport()
        } catch {
            // silencioso — se puede revisar de nuevo con la próxima recarga
        }
    }

    // Censo.DBF llega al servidor por diskStorage (streamed, no revienta la
    // RAM), pero la importación a census_records corre en segundo plano ahí
    // mismo (backend/CensusService.startCensoImport) — este ciclo consulta el
    // progreso cada 2s y mantiene la pantalla de bloqueo hasta que termine.
    async function pollCensoImport() {
        setUploadBlocker(true, 'Importando el censo a la base de datos...')
        for (;;) {
            let data
            try {
                const response = await api.get('/census/censo-import-status')
                data = response.data
            } catch {
                break // si falla la consulta no nos quedamos pegados bloqueando la pantalla
            }
            if (!data.running) {
                loadStatus() // refresca "Censo en la base de datos" con el conteo final
                // El archivo traía la misma cédula más de una vez: se tomó la última (ver census.service.ts)
                if (data.duplicates > 0) {
                    const n = data.duplicates.toLocaleString('es-CO')
                    showInfo(
                        'Censo importado',
                        data.duplicates === 1
                            ? 'El archivo traía 1 cédula repetida: se tomó la última vez que aparece.'
                            : `El archivo traía ${n} cédulas repetidas: de cada una se tomó la última vez que aparece.`,
                    )
                }
                break
            }
            const importedLabel = data.imported.toLocaleString('es-CO')
            const totalLabel = data.total ? ` de ${data.total.toLocaleString('es-CO')}` : ''
            setUploadBlocker(true, `Importando el censo a la base de datos... ${importedLabel}${totalLabel} registros.`)
            await new Promise((resolve) => setTimeout(resolve, 2000))
        }
        setUploadBlocker(false)
    }

    // La importación solo guarda cédulas que YA son afiliados en ese momento
    // (ver census.service.ts) — un afiliado agregado después de la última
    // importación no queda en census_records hasta reimportar. Esto repite
    // la importación con el censo.dbf que ya está en el servidor, sin tener
    // que volver a seleccionarlo y subirlo.
    async function handleReimportCenso() {
        setReimporting(true)
        try {
            const { data } = await api.post('/census/censo-reimport')
            if (data.started) await pollCensoImport()
        } catch (err) {
            showError('No se pudo reimportar el censo', err)
        } finally {
            setReimporting(false)
        }
    }

    async function loadStatus() {
        try {
            const response = await api.get('/census/status')
            setStatus(response.data)
        } finally {
            setStatusLoading(false)
        }
    }

    async function loadCrossStats() {
        try {
            // Antes pedía TODOS los afiliados solo para contar — con miles de
            // afiliados eso tardaba y el contador se sentía "atrasado" justo
            // después de cruzar. cross-stats solo manda los dos números.
            if (platform) {
                const { data } = await api.get('/platform/census/cross-stats')
                setCampaignStats(data)
                // Las que están sin censo (punto 67) no cuentan como «sin cruzar»: no se cruzan
                const withCensus = data.filter((c) => c.censusEnabled !== false)
                setCrossStats({ total: data.reduce((n, c) => n + c.total, 0), pending: withCensus.reduce((n, c) => n + c.notCrossed, 0) })
                return
            }
            const { data } = await api.get('/census/cross-stats')
            setCrossStats(data)
            onCountChange && onCountChange(data.pending)
        } catch {
            // silencioso — si falla un refresco puntual, el siguiente intervalo lo reintenta
        }
    }

    async function loadExtraCount() {
        try {
            const { data } = await api.get('/census/extra-records/count')
            setExtraCount(data.count)
        } catch {
            // silencioso — no es crítico para el resto del panel
        }
    }

    async function handleUploadExtra() {
        if (!extraFile) return

        setUploadingExtra(true)
        setExtraResult(null)
        const formData = new FormData()
        formData.append('file', extraFile)

        try {
            const response = await api.post('/census/extra-records/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            })
            setExtraResult(response.data)
            setExtraFile(null)
            loadExtraCount()
        } catch (err) {
            showError('No se pudieron subir los registros', err)
        } finally {
            setUploadingExtra(false)
        }
    }

    async function handleUpload() {
        if (!censoFile && !divipolFile) return

        const includesCenso = !!censoFile
        let pollingStarted = false
        setUploading(true)
        setUploadBlocker(true, 'Subiendo archivo(s) del censo... son archivos grandes, puede tardar un poco.')

        const formData = new FormData()
        if (censoFile) formData.append('censoFile', censoFile)
        if (divipolFile) formData.append('divipolFile', divipolFile)

        setUploadNotice('')
        try {
            const { data } = await api.post('/census/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            })
            if (data.cloudError) {
                setUploadNotice(
                    `Se subió, pero no quedó guardado en Amazon (${data.cloudError}). Sirve igual hasta la próxima actualización de la app; después habrá que subirlo otra vez.`,
                )
            }
            setCensoFile(null)
            setDivipolFile(null)
            loadStatus()

            // Subir censo.dbf arranca su importación a la base de datos en el
            // servidor (ver census.controller.ts) — nos quedamos mostrando el
            // progreso hasta que termine, en vez de soltar la pantalla ya.
            if (includesCenso) {
                pollingStarted = true
                await pollCensoImport()
            }
        } catch (err) {
            showError('No se pudieron subir los archivos', err)
        } finally {
            setUploading(false)
            if (!pollingStarted) setUploadBlocker(false)
        }
    }

    async function handleCross() {
        setCrossing(true)
        setCrossResult(null)
        setCrossAllResults(null)
        setUploadBlocker(
            true,
            platform
                ? 'Cruzando el censo con todas las campañas... no cierres esta pantalla hasta que termine.'
                : 'Cruzando el censo contra tus afiliados... no cierres esta pantalla hasta que termine.',
        )

        try {
            if (platform) {
                const response = await api.post('/platform/census/cross-all')
                setCrossAllResults(response.data)
                loadCrossStats()
                return
            }
            const response = await api.post('/census/cross')
            setCrossResult(response.data)
            loadCrossStats() // no esperar los 30s del refresco silencioso — el chip debe cambiar de una vez
        } catch (err) {
            showError('No se pudo cruzar el censo', err)
        } finally {
            setCrossing(false)
            setUploadBlocker(false)
        }
    }

    // Solo una campaña (ej. la que acaba de cargar afiliados), sin tocar las demás
    async function handleCrossCampaign(campaign) {
        setCrossingCampaign(campaign.id)
        setCrossAllResults(null)
        setUploadBlocker(true, `Cruzando el censo con «${campaign.name}»... no cierres esta pantalla hasta que termine.`)
        try {
            const { data } = await api.post(`/platform/census/cross/${campaign.id}`)
            setCrossAllResults([data])
            loadCrossStats()
        } catch (err) {
            setCrossAllResults([{ id: campaign.id, name: campaign.name, ok: false, error: err.response?.data?.message || 'Error al cruzar' }])
        } finally {
            setCrossingCampaign(null)
            setUploadBlocker(false)
        }
    }

    function formatFileInfo(info) {
        if (!info || !info.exists) return 'No cargado'
        const sizeMb = (info.size / 1024 / 1024).toFixed(1)
        return `${sizeMb} MB — actualizado ${new Date(info.updatedAt).toLocaleString('es-CO')}`
    }

    // "Cruzar Censo" ya no lee censo.dbf directamente — necesita que ya esté
    // importado en census_records (ver census.service.ts), no solo subido.
    const canCross = (status?.censoRecordsInDb ?? 0) > 0 && status?.divipol?.exists

    return (
        <div>
            <UploadBlockingOverlay />
            {switching && (
                <CensusSwitchDialog
                    mode={switching.mode}
                    campaign={switching.campaign}
                    onChanged={loadCrossStats}
                    onClose={() => setSwitching(null)}
                />
            )}

            <div className="flex items-center gap-3 mb-1">
                <h2 className="text-lg font-bold text-gray-800">Censo Electoral</h2>
                <CrossStatusChip stats={crossStats} />
            </div>
            <p className="text-sm text-gray-600 mb-4">
                {platform
                    ? 'Uno solo para todas las campañas: sube el censo (.DBF) y el directorio de puestos (.DBF), y cruza todas las campañas o solo una. Quedan guardados en Amazon: no se pierden al actualizar la app.'
                    : 'Cruza a todos tus afiliados contra el censo con un botón. El censo es uno solo para todas las campañas y lo actualiza el Super Admin.'}
            </p>

            <div className="bg-white rounded-lg shadow p-4 mb-4">
                <p className="font-medium text-gray-800 mb-3">Archivos actuales</p>

                <div className="space-y-2 mb-4">
                    <div className="flex justify-between gap-3 text-sm">
                        <span className="text-gray-600">Censo.DBF</span>
                        <span className={`text-right ${status?.censo?.exists ? 'text-green-600' : 'text-gray-400'}`}>
                            {statusLoading ? 'Verificando...' : formatFileInfo(status?.censo)}
                        </span>
                    </div>
                    <div className="flex justify-between gap-3 text-sm">
                        <span className="text-gray-600">divipol.DBF</span>
                        <span className={`text-right ${status?.divipol?.exists ? 'text-green-600' : 'text-gray-400'}`}>
                            {statusLoading ? 'Verificando...' : formatFileInfo(status?.divipol)}
                        </span>
                    </div>
                    <div className="flex justify-between gap-3 text-sm">
                        <span className="text-gray-600">Censo en la base de datos</span>
                        <span className={status?.censoRecordsInDb > 0 ? 'text-green-600' : 'text-gray-400'}>
                            {statusLoading
                                ? 'Verificando...'
                                : status?.censoRecordsInDb > 0
                                  ? `${status.censoRecordsInDb.toLocaleString('es-CO')} registros`
                                  : 'Sin importar'}
                        </span>
                    </div>
                </div>

                {platform && (
                    <>
                        <div className="space-y-2 mb-3">
                            <div>
                                <label className="text-xs text-gray-500 block mb-1">Censo.DBF (cédulas + puesto/mesa)</label>
                                <input
                                    type="file"
                                    accept=".dbf"
                                    onChange={(e) => setCensoFile(e.target.files[0])}
                                    disabled={uploading}
                                    className="text-sm text-gray-600"
                                />
                            </div>
                            <div>
                                <label className="text-xs text-gray-500 block mb-1">divipol.DBF (directorio de puestos)</label>
                                <input
                                    type="file"
                                    accept=".dbf"
                                    onChange={(e) => setDivipolFile(e.target.files[0])}
                                    disabled={uploading}
                                    className="text-sm text-gray-600"
                                />
                            </div>
                        </div>

                        <button
                            onClick={handleUpload}
                            disabled={(!censoFile && !divipolFile) || uploading}
                            className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
                        >
                            {uploading ? 'Subiendo...' : 'Subir archivo(s)'}
                        </button>
                        {uploadNotice && <p className="text-xs text-amber-700 mt-2">{uploadNotice}</p>}
                    </>
                )}
            </div>

            <div className="bg-white rounded-lg shadow p-4">
                <p className="font-medium text-gray-800 mb-1">{platform ? 'Cruzar campañas' : 'Cruzar Censo'}</p>
                <p className="text-xs text-gray-500 mb-3">
                    Busca a cada Afiliado en el censo y llena su puesto de votación, dirección y mesa. Puedes repetirlo cada vez que
                    actualices los archivos{platform ? ', con todas las campañas o solo con una.' : '.'}
                    {platform &&
                        ' Si a una campaña no le corresponde el censo, quítaselo: sus afiliados quedan sin puesto ni mesa y ella no puede volver a cruzar hasta que se lo devuelvas.'}
                </p>

                {platform && campaignStats.length > 0 && (
                    <div className="mb-3 divide-y divide-gray-100 border border-gray-100 rounded">
                        {campaignStats.map((c) => {
                            // Sin censo (punto 67): ya no cruza; se le devuelve desde aquí
                            const off = c.censusEnabled === false
                            const left = c.found + c.notFound
                            return (
                                <div key={c.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-sm ${off ? 'bg-gray-50' : ''}`}>
                                    <span className="text-gray-800 flex-1 min-w-0">
                                        {c.name}
                                        {off && (
                                            <span className="ml-2 inline-block text-xs px-2 py-0.5 rounded-full bg-gray-200 text-gray-700 font-medium">Sin censo</span>
                                        )}
                                    </span>
                                    {off ? (
                                        <span className="text-xs text-gray-600">
                                            {c.removing
                                                ? `Quitando… van ${formatCount(c.removing.done)} de ${formatCount(c.removing.total)}`
                                                : left > 0
                                                  ? `Faltan ${formatCount(left)} por quitar`
                                                  : `${formatCount(c.total)} afiliados, todos sin cruzar${c.censusOffAt ? ` · se lo quitaste el ${formatDay(c.censusOffAt)}` : ''}`}
                                        </span>
                                    ) : (
                                        <span className="text-xs text-gray-500">
                                            <span className="text-green-700">{c.found.toLocaleString('es-CO')} en censo</span> ·{' '}
                                            <span className="text-red-600">{c.notFound.toLocaleString('es-CO')} no encontrados</span>
                                            {c.notCrossed > 0 && (
                                                <span className="text-amber-600"> · {c.notCrossed.toLocaleString('es-CO')} sin cruzar</span>
                                            )}
                                        </span>
                                    )}
                                    <span className="flex flex-wrap gap-2">
                                        {off ? (
                                            <>
                                                {!c.removing && left > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setSwitching({ mode: 'off', campaign: c })}
                                                        className="min-h-9 px-3 rounded-full border border-gray-300 text-red-700 text-xs font-medium hover:bg-red-50"
                                                    >
                                                        Terminar de quitar
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => setSwitching({ mode: 'on', campaign: c })}
                                                    disabled={!!c.removing || crossing || crossingCampaign !== null}
                                                    className="min-h-9 px-3 rounded-full bg-purple-600 text-white text-xs font-medium hover:bg-purple-700 disabled:opacity-40"
                                                    aria-label={`Devolverle el censo a ${c.name}`}
                                                >
                                                    Devolverle el censo
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCrossCampaign(c)}
                                                    disabled={!canCross || crossing || crossingCampaign !== null}
                                                    className="min-h-9 px-3 rounded-full border border-green-600 text-green-700 text-xs font-medium hover:bg-green-50 disabled:opacity-40"
                                                    aria-label={`Cruzar solo ${c.name}`}
                                                >
                                                    {crossingCampaign === c.id ? 'Cruzando...' : 'Cruzar solo esta'}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSwitching({ mode: 'off', campaign: c })}
                                                    disabled={crossing || crossingCampaign !== null}
                                                    className="min-h-9 px-3 rounded-full border border-gray-300 text-red-700 text-xs font-medium hover:bg-red-50 disabled:opacity-40"
                                                    aria-label={`Quitarle el censo a ${c.name}`}
                                                >
                                                    Quitarle el censo
                                                </button>
                                            </>
                                        )}
                                    </span>
                                </div>
                            )
                        })}
                    </div>
                )}

                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        onClick={handleCross}
                        disabled={!canCross || crossing || crossingCampaign !== null}
                        className="bg-green-600 text-white text-sm px-4 py-2 rounded hover:bg-green-700 disabled:opacity-50"
                    >
                        {crossing ? 'Cruzando...' : platform ? 'Cruzar todas las campañas' : 'Cruzar Censo'}
                    </button>
                    {platform && (
                        <button
                            onClick={handleReimportCenso}
                            disabled={!status?.censo?.exists || reimporting}
                            className="border border-purple-600 text-purple-600 text-sm px-4 py-2 rounded hover:bg-purple-50 disabled:opacity-50 disabled:border-gray-300 disabled:text-gray-400"
                            title="Repite la importación del censo a la base de datos, para traer afiliados agregados después de la última importación"
                        >
                            {reimporting ? 'Reimportando...' : 'Reimportar censo'}
                        </button>
                    )}
                </div>

                {!canCross && !statusLoading && (
                    <p className="text-xs text-red-500 mt-2">
                        {!platform
                            ? 'Todavía no hay censo cargado: el Super Admin tiene que subirlo antes de cruzar.'
                            : !status?.divipol?.exists
                              ? 'Falta divipol.DBF: súbelo arriba para poder cruzar.'
                              : 'Falta el censo: sube Censo.DBF arriba para poder cruzar.'}
                    </p>
                )}

                {canCross && crossStats && crossStats.pending > 0 && (
                    <p className="text-xs text-amber-600 mt-2">
                        {platform
                            ? `Hay ${crossStats.pending} afiliado(s) nuevo(s) sin cruzar. Si los agregaron DESPUÉS de la última vez que subiste o importaste el censo, dale primero a "Reimportar censo" (así entran a la base de datos) y luego a "Cruzar todas las campañas".`
                            : `Hay ${crossStats.pending} afiliado(s) nuevo(s) sin cruzar. Dale a "Cruzar Censo"; si los agregaste después de la última actualización del censo y salen como no encontrados, pídele al Super Admin que lo reimporte.`}
                    </p>
                )}

                {crossAllResults && (
                    <div className="mt-3 bg-gray-50 rounded p-3 text-sm space-y-1">
                        {crossAllResults.map((c) => (
                            <p key={c.id} className={c.ok ? 'text-gray-700' : 'text-red-600'}>
                                <strong>{c.name}:</strong>{' '}
                                {c.skipped
                                    ? 'se saltó, está sin censo'
                                    : c.ok
                                      ? `${c.found} encontrados, ${c.notFound} no encontrados (de ${c.total})`
                                      : `no se pudo cruzar — ${c.error}`}
                            </p>
                        ))}
                    </div>
                )}

                {crossResult && (
                    <div className="mt-3 bg-gray-50 rounded p-3 text-sm">
                        <p className="text-gray-700">
                            Total procesados: <strong>{crossResult.total}</strong>
                        </p>
                        <p className="text-green-600">
                            Encontrados en el censo: <strong>{crossResult.found}</strong>
                        </p>
                        <p className="text-red-500">
                            No encontrados: <strong>{crossResult.notFound}</strong>
                        </p>
                        {crossResult.extraApplied > 0 && (
                            <p className="text-purple-600">
                                Registros a mano aplicados encima: <strong>{crossResult.extraApplied}</strong>
                            </p>
                        )}
                    </div>
                )}
            </div>

            {platform && (
                <div className="bg-white rounded-lg shadow p-4 mt-4">
                    <p className="font-medium text-gray-800 mb-1">Alimentar el censo con registros a mano</p>
                    <p className="text-xs text-gray-500 mb-3">
                        Para cédulas que el censo.DBF no trae (o trae con un puesto viejo): sube un Excel con las columnas{' '}
                        <strong>CEDULA, DEPARTAMENTO, MUNICIPIO, PUESTO, DIRECCION, MESA</strong>. Se guardan aparte y el próximo "Cruzar todas las
                        campañas" los aplica — si la cédula no estaba en el censo oficial queda encontrada con ese puesto; si ya estaba, se lo
                        reemplaza con el de este Excel. La localidad se intenta resolver sola contra tu divipol.DBF (por municipio + nombre
                        del puesto); si no hay coincidencia, queda sin localidad.
                    </p>

                    {extraCount !== null && extraCount > 0 && (
                        <p className="text-xs text-gray-500 mb-2">
                            Ahora mismo hay <strong>{extraCount}</strong> registro{extraCount !== 1 ? 's' : ''} a mano guardado
                            {extraCount !== 1 ? 's' : ''}.
                        </p>
                    )}

                    <input
                        type="file"
                        accept=".xlsx,.xls"
                        onChange={(e) => {
                            const selected = e.target.files[0]
                            const tooBig = fileTooBig(selected)
                            if (tooBig) {
                                e.target.value = ''
                                setExtraFile(null)
                                showError('No se puede subir ese archivo', undefined, tooBig)
                                return
                            }
                            setExtraFile(selected)
                        }}
                        disabled={uploadingExtra}
                        className="text-sm text-gray-600 mb-3 block"
                    />

                    <button
                        onClick={handleUploadExtra}
                        disabled={!extraFile || uploadingExtra}
                        className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
                    >
                        {uploadingExtra ? 'Subiendo...' : 'Subir registros'}
                    </button>

                    {extraResult && (
                        <div className="mt-3 bg-gray-50 rounded p-3 text-sm">
                            <p className="text-gray-700">
                                Guardados: <strong>{extraResult.saved}</strong>
                            </p>
                            <p className="text-green-600">
                                Con localidad resuelta: <strong>{extraResult.resolvedLocalities}</strong>
                            </p>
                            {extraResult.results.some((r) => !r.success) && (
                                <p className="text-red-500">
                                    Con datos incompletos (no se guardaron):{' '}
                                    <strong>{extraResult.results.filter((r) => !r.success).length}</strong>
                                </p>
                            )}
                            <p className="text-xs text-gray-500 mt-1">Dale a "Cruzar todas las campañas" arriba para aplicarlos.</p>
                        </div>
                    )}
                </div>
            )}

            {!platform && extraCount > 0 && (
                <p className="text-xs text-gray-500 mt-3">
                    El censo incluye {extraCount} registro{extraCount !== 1 ? 's' : ''} a mano cargado{extraCount !== 1 ? 's' : ''} por el
                    Super Admin.
                </p>
            )}
        </div>
    )
}

export default CensusPanel
