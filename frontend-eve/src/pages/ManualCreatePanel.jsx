import { useState, useEffect, useRef } from 'react'
import api from '../api/axios.js'
import { PersonFields, Field, PersonProblem } from './PersonFormFields.jsx'
import { cleanPayload, personProblem } from '../utils/personForm.js'
import { addPersonPhotoIfEmpty } from '../utils/photoUpload.js'
import DigitizerTeamCard from './DigitizerTeamCard.jsx'
import OptionalPhotoField, { PhotoResult } from './OptionalPhotoField.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

// onOpenDigitizers: lleva a Cargas › Digitadores (desde la tarjeta de arriba)
function ManualCreatePanel({ onOpenDigitizers }) {
  const [activeType, setActiveType] = useState('group')

  const types = [
    { id: 'group', label: 'Grupo' },
    { id: 'coordinator', label: 'Coordinador' },
    { id: 'leader', label: 'Líder' },
    { id: 'affiliate', label: 'Afiliado' },
  ]

  return (
    <div>
      <DigitizerTeamCard onOpenTeam={onOpenDigitizers} />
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

// Nombre de una fila de coordinators/leaders (que traen su Person anidado)
function personDisplayName(entity) {
  return entity ? `${entity.person.firstName} ${entity.person.lastName}` : ''
}

// Lista acumulada de lo que ya se agregó en esta sesión (no lo que se está
// digitando ahora) — para poder ver de un vistazo, ej. "llevo 3 líderes de
// este Coordinador", sin tener que llevar la cuenta de memoria. Se agrega
// una fila cada vez que se guarda algo con éxito (nuevo o actualizado).
function CreatedList({ title, columns, rows }) {
  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden">
      <p className="text-xs font-semibold text-purple-700 uppercase tracking-wide px-3 pt-3 pb-2">
        {title} {rows.length > 0 && `(${rows.length})`}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-gray-400 px-3 pb-3">Todavía no has agregado nada en esta sesión.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-t border-gray-100">
              <th className="text-left px-3 py-1.5 text-xs text-gray-400 font-medium">#</th>
              {columns.map((c) => (
                <th key={c} className="text-left px-3 py-1.5 text-xs text-gray-400 font-medium">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="border-t border-gray-100">
                <td className="px-3 py-1.5 text-gray-400">{i + 1}</td>
                {row.map((cell, j) => (
                  <td key={j} className="px-3 py-1.5 text-gray-700">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

// Formulario a la izquierda, lista de lo agregado a la derecha (se queda a
// la vista aunque se baje por el formulario) — en vez de todo apilado
// angosto en el medio, dejando vacío el resto de la pantalla.
function FormWithSidebar({ sidebar, children }) {
  return (
    <div className="max-w-4xl">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,28rem)_1fr] gap-6 items-start">
        <div className="bg-white rounded-lg shadow p-4">{children}</div>
        <div className="lg:sticky lg:top-4">{sidebar}</div>
      </div>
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

// La foto (opcional) de quien se agrega (ver OptionalPhotoField): se sube
// después de guardarlo, sin hacer esperar para seguir con el siguiente. Si ya
// tenía foto, se deja la suya (para cambiarla está su ficha).
function useManualPhoto() {
  const [file, setFile] = useState(null)
  const [status, setStatus] = useState(null)
  const last = useRef(0)
  function upload(cedula) {
    const chosen = file
    const turn = ++last.current
    setFile(null)
    if (!chosen) return setStatus(null)
    setStatus('uploading')
    addPersonPhotoIfEmpty(cedula, chosen)
      .then((result) => turn === last.current && setStatus(result))
      .catch(() => turn === last.current && setStatus('failed'))
  }
  function clear() {
    last.current += 1
    setStatus(null)
  }
  return { file, setFile, status, upload, clear }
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

// ---- GRUPO ----
function GroupForm() {
  const [data, setData] = useState({ code: '', name: '' })
  const [created, setCreated] = useState([])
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
      setCreated((prev) => [...prev, [data.code, data.name]])
      setData({ code: '', name: '' })
    } catch (err) {
      setError(err.response?.data?.message || 'Error al crear el grupo')
    } finally {
      setSaving(false)
    }
  }

  return (
    <FormWithSidebar sidebar={<CreatedList title="Grupos agregados" columns={['Código', 'Nombre']} rows={created} />}>
      <Field label="Código *" value={data.code} maxLength={30} onChange={(v) => setData({ ...data, code: v })} />
      <Field label="Nombre *" value={data.name} maxLength={120} onChange={(v) => setData({ ...data, name: v })} />
      <button
        onClick={handleSubmit}
        disabled={!data.code || !data.name || saving}
        className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
      >
        {saving ? 'Creando...' : 'Crear Grupo'}
      </button>
      <SuccessMessage message={success} />
      <ErrorMessage message={error} />
    </FormWithSidebar>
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
  const [created, setCreated] = useState([])
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')
  const photo = useManualPhoto()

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
    photo.clear()
    try {
      const response = await api.post('/coordinators', cleanPayload(data))
      photo.upload(String(data.cedula).trim())
      const result = describeUpsertResult(response.data, 'Coordinador', `${data.firstName} ${data.lastName}`, data.cedula)
      if (result.kind === 'warning') setWarning(result.text)
      else setSuccess(result.text)
      setCreated((prev) => [...prev, [`${data.firstName} ${data.lastName}`, groupName || 'Sin grupo']])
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

  const canSubmit = data.cedula && data.firstName && data.lastName && !personProblem(data)
  const groupName = groups.find((g) => g.code === data.groupCode)?.name || ''

  return (
    <FormWithSidebar sidebar={<CreatedList title="Coordinadores agregados" columns={['Nombre', 'Grupo']} rows={created} />}>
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

      <OptionalPhotoField file={photo.file} onChange={photo.setFile} who="este coordinador" disabled={saving} />
      <PersonProblem data={data} />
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
      <div className="text-sm">
        <PhotoResult status={photo.status} />
      </div>
    </FormWithSidebar>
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
  const [created, setCreated] = useState([])
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')
  const photo = useManualPhoto()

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
    photo.clear()
    try {
      const response = await api.post('/leaders', cleanPayload(data))
      photo.upload(String(data.cedula).trim())
      const result = describeUpsertResult(response.data, 'Líder', `${data.firstName} ${data.lastName}`, data.cedula)
      if (result.kind === 'warning') setWarning(result.text)
      else setSuccess(result.text)
      setCreated((prev) => [...prev, [`${data.firstName} ${data.lastName}`, coordinatorName]])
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

  const canSubmit = data.cedula && data.firstName && data.lastName && data.coordinatorCedula && !personProblem(data)
  const coordinatorName = personDisplayName(coordinators.find((c) => c.personCedula === data.coordinatorCedula))

  return (
    <FormWithSidebar sidebar={<CreatedList title="Líderes agregados" columns={['Nombre', 'Coordinador']} rows={created} />}>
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
              {titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`)}
            </option>
          ))}
        </select>
      </div>

      <PersonFields data={data} onChange={updateField} />

      <OptionalPhotoField file={photo.file} onChange={photo.setFile} who="este líder" disabled={saving} />
      <PersonProblem data={data} />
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
      <div className="text-sm">
        <PhotoResult status={photo.status} />
      </div>
    </FormWithSidebar>
  )
}

// ---- AFILIADO ---- (sin Teléfono fijo, Email, Sexo ni Fecha de Nacimiento — no aplica)
function AffiliateForm() {
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [coordinatorFilter, setCoordinatorFilter] = useState('')
  const [data, setData] = useState({
    cedula: '',
    firstName: '',
    lastName: '',
    phone: '',
    address: '',
    neighborhood: '',
    municipality: '',
    leaderCedula: '',
  })
  const [created, setCreated] = useState([])
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')
  const photo = useManualPhoto()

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

  // El Coordinador real es el del Líder elegido (no el filtro, que solo
  // acota la lista de Líderes) — eso es lo que hace falta ver, para saber
  // bajo qué rama de la jerarquía va a quedar el afiliado.
  const selectedLeader = leaders.find((l) => l.personCedula === data.leaderCedula)
  const leaderCoordinatorName = personDisplayName(coordinators.find((c) => c.personCedula === selectedLeader?.coordinatorCedula))

  async function handleSubmit() {
    setSaving(true)
    setSuccess('')
    setWarning('')
    setError('')
    photo.clear()
    try {
      const response = await api.post('/affiliates', cleanPayload(data))
      photo.upload(String(data.cedula).trim())
      const result = describeUpsertResult(response.data, 'Afiliado', `${data.firstName} ${data.lastName}`, data.cedula)
      if (result.kind === 'warning') setWarning(result.text)
      else setSuccess(result.text)
      setCreated((prev) => [...prev, [leaderCoordinatorName, personDisplayName(selectedLeader), `${data.firstName} ${data.lastName}`]])
      setData({
        cedula: '',
        firstName: '',
        lastName: '',
        phone: '',
        address: '',
        neighborhood: '',
        municipality: '',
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

  const canSubmit = data.cedula && data.firstName && data.lastName && data.leaderCedula && !personProblem(data)

  return (
    <FormWithSidebar
      sidebar={<CreatedList title="Afiliados agregados" columns={['Coordinador', 'Líder', 'Afiliado']} rows={created} />}
    >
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
              {titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`)}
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
              {titleCaseName(`${l.person?.firstName ?? ''} ${l.person?.lastName ?? ''}`)}
            </option>
          ))}
        </select>
      </div>

      <PersonFields data={data} onChange={updateField} omit={['phone2', 'email', 'sex', 'birthDate']} />

      <OptionalPhotoField file={photo.file} onChange={photo.setFile} who="este afiliado" disabled={saving} />
      <PersonProblem data={data} />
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
      <div className="text-sm">
        <PhotoResult status={photo.status} />
      </div>
    </FormWithSidebar>
  )
}

export default ManualCreatePanel