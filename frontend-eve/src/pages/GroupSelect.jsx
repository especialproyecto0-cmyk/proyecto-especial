import { useState, useEffect } from 'react'
import api from '../api/axios.js'

// Selector de Grupo compartido por los informes — trae la lista de grupos
// él mismo, así cada informe solo guarda el código elegido y se lo pasa a
// scopeByGroup() (utils/groupScope.js). onGroupsLoaded es opcional, para el
// informe que necesite el nombre del grupo (ej. en el título del PDF).
function GroupSelect({ value, onChange, onGroupsLoaded, label, className = '' }) {
  const [groups, setGroups] = useState([])

  useEffect(() => {
    api
      .get('/groups')
      .then((res) => {
        setGroups(res.data)
        onGroupsLoaded?.(res.data)
      })
      .catch(() => setGroups([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo una vez al montar
  }, [])

  if (groups.length === 0) return null

  const select = (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400 ${className}`}
    >
      <option value="">Todos los grupos</option>
      {groups.map((g) => (
        <option key={g.code} value={g.code}>
          {g.name}
        </option>
      ))}
    </select>
  )

  if (!label) return select
  return (
    <div>
      <label className="block text-xs text-gray-500 mb-1">{label}</label>
      {select}
    </div>
  )
}

export default GroupSelect
