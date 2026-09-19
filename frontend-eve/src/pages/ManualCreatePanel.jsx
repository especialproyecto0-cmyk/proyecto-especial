import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { allColombianCities } from '../utils/colombiaCities.js'

function ManualCreatePanel() {
  const [activeType, setActiveType] = useState('group')

  const types = [
    { id: 'group', label: 'Grupo' },
    { id: 'coordinator', label: 'Coordinador' },
    { id: 'leader', label: 'Líder' },
    { id: 'affiliate', label: 'Afiliado' },
  ]

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Crear registro manual</h2>
      <p className="text-sm text-gray-600 mb-4">Para agregar una sola persona o grupo, sin tener que subir un Excel.</p>

      <div className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit flex-wrap">
        {types.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveType(t.id)}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
              activeType === t.id ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeType === 'group' && <GroupForm />}
      {activeType === 'coordinator' && <CoordinatorForm />}
      {activeType === 'leader' && <LeaderForm />}
      {activeType === 'affiliate' && <AffiliateForm />}
    </div>
  )
}

// ---- Campos comunes de persona, reutilizados en Coordinador/Líder/Afiliado ----
// Mismo set de campos para los 3 (antes Afiliado no pedía teléfono fijo, sexo
// ni fecha de nacimiento) — para que sea igual sin importar qué se esté creando.
function PersonFields({ data, onChange }) {
  return (
    <>
      <Field label="Cédula *" value={data.cedula} onChange={(v) => onChange('cedula', v)} />
      <Field label="Nombres *" value={data.firstName} onChange={(v) => onChange('firstName', v)} />
      <Field label="Apellidos *" value={data.lastName} onChange={(v) => onChange('lastName', v)} />
      <Field label="Dirección" value={data.address} onChange={(v) => onChange('address', v)} />
      <Field label="Barrio" value={data.neighborhood} onChange={(v) => onChange('neighborhood', v)} />
      <CiudadField value={data.municipality} onChange={(v) => onChange('municipality', v)} />
      <Field label="Teléfono celular" value={data.phone} onChange={(v) => onChange('phone', v)} />
      <Field label="Teléfono fijo" value={data.phone2} onChange={(v) => onChange('phone2', v)} />
      <Field label="Email" value={data.email} onChange={(v) => onChange('email', v)} type="email" />
      <Field label="Sexo" value={data.sex} onChange={(v) => onChange('sex', v)} />
      <Field label="Fecha de Nacimiento" value={data.birthDate} onChange={(v) => onChange('birthDate', v)} type="date" />
    </>
  )
}

// Campo con buscador (datalist) de las 1000+ ciudades de Colombia — evita
// errores de tipeo que romperían las estadísticas por ciudad más adelante
function CiudadField({ value, onChange }) {
  return (
    <div className="mb-3">
      <label className="text-xs text-gray-500 block mb-1">Ciudad</label>
      <input
        type="text"
        list="municipios-colombia"
        value={value || ''}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        placeholder="Escribe para buscar..."
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
      />
      <datalist id="municipios-colombia">
        {allColombianCities.map((city) => (
          <option key={city} value={city} />
        ))}
      </datalist>
    </div>
  )
}

function Field({ label, value, onChange, type = 'text' }) {
  return (
    <div className="mb-3">
      <label className="text-xs text-gray-500 block mb-1">{label}</label>
      <input
        type={type}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
      />
    </div>
  )
}

function SuccessMessage({ message }) {
  if (!message) return null
  return <p className="text-sm text-green-600 mt-2">✓ {message}</p>
}

function ErrorMessage({ message }) {
  if (!message) return null
  return <p className="text-sm text-red-500 mt-2">✗ {message}</p>
}

// Para "esto se guardó bien, pero probablemente no era lo que querías" — como
// cuando la cédula que se escribió ya pertenecía a otra persona en el sistema.
function WarningMessage({ message }) {
  if (!message) return null
  return <p className="text-sm text-amber-600 mt-2">⚠ {message}</p>
}

// coordinators/leaders/affiliates hacen upsert por cédula (para poder mover a
// alguien de grupo/coordinador/líder sin duplicar), así que un "creado" genérico
// puede en realidad ser: alguien nuevo, o una cédula que YA era otra persona en
// el sistema y se le acaba de sobrescribir el nombre — eso último hay que
// decirlo fuerte, porque casi siempre es un error de digitación.
function describeUpsertResult({ isNew, personExisted }, roleLabel, name, cedula) {
  if (isNew && !personExisted) {
    return { kind: 'success', text: `${roleLabel} nuevo creado: ${name}` }
  }
  if (isNew && personExisted) {
    return {
      kind: 'warning',
      text: `La cédula ${cedula} ya existía en el sistema con otro rol — se actualizaron sus datos y ahora también es ${roleLabel}: ${name}. Verifica que no sea un error de digitación.`,
    }
  }
  return { kind: 'success', text: `Ya existía como ${roleLabel} — se actualizó su información: ${name}` }
}

// Convierte campos opcionales vacíos ("") en undefined, para que el backend
// no intente buscar una relación (ej. un Grupo) con un código vacío
function cleanPayload(data) {
  const cleaned = {}
  for (const key in data) {
    cleaned[key] = data[key] === '' ? undefined : data[key]
  }
  return cleaned
}

// ---- GRUPO ----
function GroupForm() {
  const [data, setData] = useState({ code: '', name: '' })
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')

  async function handleSubmit() {
    setSaving(true)
    setSuccess('')
    setError('')
    try {
      await api.post('/groups', data)
      setSuccess(`Grupo "${data.name}" creado`)
      setData({ code: '', name: '' })
    } catch (err) {
      setError(err.response?.data?.message || 'Error al crear el grupo')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-white rounded-lg shadow p-4 max-w-md">
      <Field label="Código *" value={data.code} onChange={(v) => setData({ ...data, code: v })} />
      <Field label="Nombre *" value={data.name} onChange={(v) => setData({ ...data, name: v })} />
      <button
        onClick={handleSubmit}
        disabled={!data.code || !data.name || saving}
        className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
      >
        {saving ? 'Creando...' : 'Crear Grupo'}
      </button>
      <SuccessMessage message={success} />
      <ErrorMessage message={error} />
    </div>
  )
}

// ---- COORDINADOR ----
function CoordinatorForm() {
  const [groups, setGroups] = useState([])
  const [data, setData] = useState({
    cedula: '',
    firstName: '',
    lastName: '',
    phone: '',
    phone2: '',
    birthDate: '',
    email: '',
    address: '',
    sex: '',
    groupCode: '',
  })
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.get('/groups').then((res) => setGroups(res.data))
  }, [])

  function updateField(key, value) {
    setData((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit() {
    setSaving(true)
    setSuccess('')
    setWarning('')
    setError('')
    try {
      const response = await api.post('/coordinators', cleanPayload(data))
      const result = describeUpsertResult(response.data, 'Coordinador', `${data.firstName} ${data.lastName}`, data.cedula)
      if (result.kind === 'warning') setWarning(result.text)
      else setSuccess(result.text)
      setData({
        cedula: '',
        firstName: '',
        lastName: '',
        phone: '',
        phone2: '',
        birthDate: '',
        email: '',
        address: '',
        sex: '',
        groupCode: data.groupCode,
      })
    } catch (err) {
      setError(err.response?.data?.message || 'Error al crear el coordinador')
    } finally {
      setSaving(false)
    }
  }

  const canSubmit = data.cedula && data.firstName && data.lastName

  return (
    <div className="bg-white rounded-lg shadow p-4 max-w-md">
      <PersonFields data={data} onChange={updateField} />

      <div className="mb-3">
        <label className="text-xs text-gray-500 block mb-1">Grupo</label>
        <select
          value={data.groupCode}
          onChange={(e) => updateField('groupCode', e.target.value)}
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="">Sin grupo</option>
          {groups.map((g) => (
            <option key={g.code} value={g.code}>
              {g.name}
            </option>
          ))}
        </select>
      </div>

      <button
        onClick={handleSubmit}
        disabled={!canSubmit || saving}
        className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
      >
        {saving ? 'Creando...' : 'Crear Coordinador'}
      </button>
      <SuccessMessage message={success} />
      <WarningMessage message={warning} />
      <ErrorMessage message={error} />
    </div>
  )
}

// ---- LÍDER ----
function LeaderForm() {
  const [coordinators, setCoordinators] = useState([])
  const [data, setData] = useState({
    cedula: '',
    firstName: '',
    lastName: '',
    phone: '',
    phone2: '',
    birthDate: '',
    email: '',
    address: '',
    sex: '',
    coordinatorCedula: '',
  })
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.get('/coordinators').then((res) => setCoordinators(res.data))
  }, [])

  function updateField(key, value) {
    setData((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit() {
    setSaving(true)
    setSuccess('')
    setWarning('')
    setError('')
    try {
      const response = await api.post('/leaders', cleanPayload(data))
      const result = describeUpsertResult(response.data, 'Líder', `${data.firstName} ${data.lastName}`, data.cedula)
      if (result.kind === 'warning') setWarning(result.text)
      else setSuccess(result.text)
      setData({
        cedula: '',
        firstName: '',
        lastName: '',
        phone: '',
        phone2: '',
        birthDate: '',
        email: '',
        address: '',
        sex: '',
        coordinatorCedula: data.coordinatorCedula,
      })
    } catch (err) {
      setError(err.response?.data?.message || 'Error al crear el líder')
    } finally {
      setSaving(false)
    }
  }

  const canSubmit = data.cedula && data.firstName && data.lastName && data.coordinatorCedula

  return (
    <div className="bg-white rounded-lg shadow p-4 max-w-md">
      <div className="mb-3">
        <label className="text-xs text-gray-500 block mb-1">Coordinador *</label>
        <select
          value={data.coordinatorCedula}
          onChange={(e) => updateField('coordinatorCedula', e.target.value)}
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

      <PersonFields data={data} onChange={updateField} />

      <button
        onClick={handleSubmit}
        disabled={!canSubmit || saving}
        className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
      >
        {saving ? 'Creando...' : 'Crear Líder'}
      </button>
      <SuccessMessage message={success} />
      <WarningMessage message={warning} />
      <ErrorMessage message={error} />
    </div>
  )
}

// ---- AFILIADO ---- (sin Teléfono 2 ni Fecha de Nacimiento — no aplica)
function AffiliateForm() {
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [coordinatorFilter, setCoordinatorFilter] = useState('')
  const [data, setData] = useState({
    cedula: '',
    firstName: '',
    lastName: '',
    phone: '',
    phone2: '',
    birthDate: '',
    email: '',
    address: '',
    neighborhood: '',
    municipality: '',
    sex: '',
    leaderCedula: '',
  })
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.get('/coordinators').then((res) => setCoordinators(res.data))
    api.get('/leaders').then((res) => setLeaders(res.data))
  }, [])

  function updateField(key, value) {
    setData((prev) => ({ ...prev, [key]: value }))
  }

  const filteredLeaders = coordinatorFilter
    ? leaders.filter((l) => l.coordinatorCedula === coordinatorFilter)
    : leaders

  async function handleSubmit() {
    setSaving(true)
    setSuccess('')
    setWarning('')
    setError('')
    try {
      const response = await api.post('/affiliates', cleanPayload(data))
      const result = describeUpsertResult(response.data, 'Afiliado', `${data.firstName} ${data.lastName}`, data.cedula)
      if (result.kind === 'warning') setWarning(result.text)
      else setSuccess(result.text)
      setData({
        cedula: '',
        firstName: '',
        lastName: '',
        phone: '',
        phone2: '',
        birthDate: '',
        email: '',
        address: '',
        neighborhood: '',
        municipality: '',
        sex: '',
        leaderCedula: data.leaderCedula,
      })
    } catch (err) {
      // El backend ya explica claramente el caso más común (cédula que ya es
      // afiliado de OTRO líder) — ese mensaje se muestra tal cual.
      setError(err.response?.data?.message || 'Error al crear el afiliado')
    } finally {
      setSaving(false)
    }
  }

  const canSubmit = data.cedula && data.firstName && data.lastName && data.leaderCedula

  return (
    <div className="bg-white rounded-lg shadow p-4 max-w-md">
      <div className="mb-3">
        <label className="text-xs text-gray-500 block mb-1">Filtrar por Coordinador (opcional)</label>
        <select
          value={coordinatorFilter}
          onChange={(e) => {
            setCoordinatorFilter(e.target.value)
            updateField('leaderCedula', '')
          }}
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="">Todos los coordinadores</option>
          {coordinators.map((c) => (
            <option key={c.personCedula} value={c.personCedula}>
              {c.person.firstName} {c.person.lastName}
            </option>
          ))}
        </select>
      </div>

      <div className="mb-3">
        <label className="text-xs text-gray-500 block mb-1">Líder *</label>
        <select
          value={data.leaderCedula}
          onChange={(e) => updateField('leaderCedula', e.target.value)}
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="">Selecciona...</option>
          {filteredLeaders.map((l) => (
            <option key={l.personCedula} value={l.personCedula}>
              {l.person.firstName} {l.person.lastName}
            </option>
          ))}
        </select>
      </div>

      <PersonFields data={data} onChange={updateField} />

      <button
        onClick={handleSubmit}
        disabled={!canSubmit || saving}
        className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
      >
        {saving ? 'Creando...' : 'Crear Afiliado'}
      </button>
      <SuccessMessage message={success} />
      <WarningMessage message={warning} />
      <ErrorMessage message={error} />
    </div>
  )
}

export default ManualCreatePanel