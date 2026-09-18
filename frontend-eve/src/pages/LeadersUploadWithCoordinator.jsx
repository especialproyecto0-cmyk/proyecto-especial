import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import ExcelUploadCard from './ExcelUploadCard.jsx'

// Dos formas de cargar Líderes, ambas respetando la jerarquía:
// - "fixed": eliges UN Coordinador y todo el archivo va para él (Excel más simple, sin esa columna)
// - "excel": el propio Excel trae la columna CC COORDINADOR fila por fila, así puedes
//   subir Líderes de VARIOS Coordinadores distintos en un solo archivo
function LeadersUploadWithCoordinator() {
    const [coordinators, setCoordinators] = useState([])
    const [mode, setMode] = useState('fixed')
    const [selectedCoordinator, setSelectedCoordinator] = useState('')

    useEffect(() => {
        api.get('/coordinators').then((res) => setCoordinators(res.data))
    }, [])

    return (
        <div className="bg-white rounded-lg shadow p-4">
            <p className="font-medium text-gray-800 mb-1">Cargar Líderes</p>
            <p className="text-xs text-gray-500 mb-3">
                Todo Líder necesita un Coordinador. Elige cómo se lo vas a asignar.
            </p>

            <div className="flex gap-4 mb-3 text-sm">
                <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                        type="radio"
                        name="leadersMode"
                        checked={mode === 'fixed'}
                        onChange={() => setMode('fixed')}
                        className="accent-purple-600"
                    />
                    <span className="text-gray-700">Todos para UN Coordinador</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                        type="radio"
                        name="leadersMode"
                        checked={mode === 'excel'}
                        onChange={() => setMode('excel')}
                        className="accent-purple-600"
                    />
                    <span className="text-gray-700">El Excel trae el Coordinador de cada uno (varios en el mismo archivo)</span>
                </label>
            </div>

            {mode === 'fixed' ? (
                <>
                    <div className="mb-3 max-w-xs">
                        <label className="text-xs text-gray-500 block mb-1">Coordinador *</label>
                        <select
                            value={selectedCoordinator}
                            onChange={(e) => setSelectedCoordinator(e.target.value)}
                            className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                        >
                            <option value="">Selecciona...</option>
                            {coordinators.map((c) => (
                                <option key={c.personCedula} value={c.personCedula}>
                                    {c.person.firstName} {c.person.lastName}
                                </option>
                            ))}
                        </select>
                    </div>

                    {selectedCoordinator ? (
                        <ExcelUploadCard
                            title=""
                            endpoint="/leaders/bulk-upload"
                            requiredColumns={['CC LIDER', 'NOMBRES', 'APELLIDOS']}
                            optionalColumns={['TELEFONO', 'TELEFONO2', 'FECHA DE NACIMIENTO', 'DIRECCION', 'BARRIO', 'MUNICIPIO', 'EMAIL']}
                            extraFields={{ coordinatorCedula: selectedCoordinator }}
                        />
                    ) : (
                        <p className="text-sm text-gray-400 italic">Elige un Coordinador para poder subir el archivo.</p>
                    )}
                </>
            ) : (
                <ExcelUploadCard
                    title=""
                    endpoint="/leaders/bulk-upload"
                    requiredColumns={['CC COORDINADOR', 'CC LIDER', 'NOMBRES', 'APELLIDOS']}
                    optionalColumns={['TELEFONO', 'TELEFONO2', 'FECHA DE NACIMIENTO', 'DIRECCION', 'BARRIO', 'MUNICIPIO', 'EMAIL']}
                />
            )}
        </div>
    )
}

export default LeadersUploadWithCoordinator