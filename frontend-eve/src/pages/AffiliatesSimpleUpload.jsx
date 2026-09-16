import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import ExcelUploadCard from './ExcelUploadCard.jsx'

// Carga de Afiliados en modo simple: el Excel solo trae los datos de la persona
// (sin jerarquía), y el Admin elige Coordinador -> Líder desde desplegables encadenados.
function AffiliatesSimpleUpload() {
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [selectedCoordinator, setSelectedCoordinator] = useState('')
  const [selectedLeader, setSelectedLeader] = useState('')

  useEffect(() => {
    api.get('/coordinators').then((res) => setCoordinators(res.data))
    api.get('/leaders').then((res) => setLeaders(res.data))
  }, [])

  // Solo mostramos los líderes que pertenecen al coordinador elegido
  const filteredLeaders = useMemo(() => {
    if (!selectedCoordinator) return []
    return leaders.filter((l) => l.coordinatorCedula === selectedCoordinator)
  }, [leaders, selectedCoordinator])

  function handleCoordinatorChange(cedula) {
    setSelectedCoordinator(cedula)
    setSelectedLeader('') // al cambiar de coordinador, reseteamos el líder elegido
  }

  return (
    <div className="bg-white rounded-lg shadow p-4 mb-4">
      <p className="font-medium text-gray-800 mb-1">Cargar Afiliados — eligiendo el Líder</p>
      <p className="text-xs text-gray-500 mb-3">
        Usa esto cuando el Excel solo trae los datos del afiliado, sin las columnas de jerarquía.
        Primero elige el Coordinador, luego el Líder — todos los afiliados del archivo quedarán asignados a él.
      </p>

      <div className="grid grid-cols-2 gap-2 mb-3">
        <div>
          <label className="text-xs text-gray-500 block mb-1">Coordinador</label>
          <select
            value={selectedCoordinator}
            onChange={(e) => handleCoordinatorChange(e.target.value)}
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

        <div>
          <label className="text-xs text-gray-500 block mb-1">Líder</label>
          <select
            value={selectedLeader}
            onChange={(e) => setSelectedLeader(e.target.value)}
            disabled={!selectedCoordinator}
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:bg-gray-50 disabled:text-gray-400"
          >
            <option value="">{selectedCoordinator ? 'Selecciona...' : 'Elige un coordinador primero'}</option>
            {filteredLeaders.map((l) => (
              <option key={l.personCedula} value={l.personCedula}>
                {l.person.firstName} {l.person.lastName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {selectedLeader ? (
        <ExcelUploadCard
          title=""
          endpoint="/affiliates/bulk-upload"
          requiredColumns={['CC AFILIADO', 'NOMBRES', 'APELLIDOS']}
          optionalColumns={['TELEFONO', 'DIRECCION', 'BARRIO', 'MUNICIPIO', 'EMAIL']}
          extraFields={{ leaderCedula: selectedLeader }}
        />
      ) : (
        <p className="text-sm text-gray-400 italic">Elige Coordinador y Líder para poder subir el archivo.</p>
      )}
    </div>
  )
}

export default AffiliatesSimpleUpload