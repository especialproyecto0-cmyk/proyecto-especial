import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import ExcelUploadCard from './ExcelUploadCard.jsx'

// Antes de poder subir el Excel, hay que elegir el Grupo al que van a pertenecer
// estos Coordinadores — igual que en Elector, para que sea imposible subir
// Coordinadores sin Grupo desde esta pantalla (el backend también lo exige,
// esto es solo para que ni siquiera llegues a intentarlo sin darte cuenta).
function CoordinatorsUploadWithGroup() {
    const [groups, setGroups] = useState([])
    const [selectedGroup, setSelectedGroup] = useState('')

    useEffect(() => {
        api.get('/groups').then((res) => setGroups(res.data))
    }, [])

    return (
        <div className="bg-white rounded-lg shadow p-4">
            <p className="font-medium text-gray-800 mb-1">Cargar Coordinadores</p>
            <p className="text-xs text-gray-500 mb-3">
                Elige primero el Grupo al que van a pertenecer — todo Coordinador necesita uno.
            </p>

            <div className="mb-3 max-w-xs">
                <label className="text-xs text-gray-500 block mb-1">Grupo *</label>
                <select
                    value={selectedGroup}
                    onChange={(e) => setSelectedGroup(e.target.value)}
                    className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                >
                    <option value="">Selecciona...</option>
                    {groups.map((g) => (
                        <option key={g.code} value={g.code}>
                            {g.name}
                        </option>
                    ))}
                </select>
            </div>

            {selectedGroup ? (
                <ExcelUploadCard
                    title=""
                    endpoint="/coordinators/bulk-upload"
                    requiredColumns={['CC COORDINADOR', 'NOMBRES', 'APELLIDOS']}
                    optionalColumns={['TELEFONO', 'TELEFONO2', 'FECHA DE NACIMIENTO', 'DIRECCION', 'BARRIO', 'MUNICIPIO', 'EMAIL']}
                    extraFields={{ groupCode: selectedGroup }}
                />
            ) : (
                <p className="text-sm text-gray-400 italic">Elige un Grupo para poder subir el archivo.</p>
            )}
        </div>
    )
}

export default CoordinatorsUploadWithGroup