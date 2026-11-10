import { useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import NotebookPersonSearch from './NotebookPersonSearch.jsx'
import { contactName, sendResultText } from '../utils/contacts.js'
import { titleCaseName } from '../utils/homeSummary.js'

const PART = 500

// «Pasar a afiliado»: uno o varios contactos al admin, con UN líder para todos (el admin lo puede cambiar
// a cualquiera al agregarlo). Los que no se pueden (sin cédula, ya en EVE…) no se van, y el resultado dice por qué.
export default function ContactSendSheet({ contacts, onClose, onSent }) {
  const [leader, setLeader] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const many = contacts.length > 1
  const count = contacts.length.toLocaleString('es-CO')

  async function send() {
    setBusy(true)
    setError('')
    try {
      const total = { sent: 0, skipped: [] }
      const ids = contacts.map((c) => c.id)
      for (let i = 0; i < ids.length; i += PART) {
        const { data } = await api.post('/notebook/contacts/send', { ids: ids.slice(i, i + PART), leaderCedula: leader.cedula })
        total.sent += data.sent
        total.skipped.push(...data.skipped)
      }
      onSent(sendResultText(total))
    } catch (err) {
      setError(
        err.response?.data?.message ||
          (navigator.onLine === false ? 'Sin señal: para mandarlos hace falta conexión.' : 'No se pudo mandar. Intenta de nuevo.'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={many ? `Pasar ${count} a afiliados` : `Pasar a ${contactName(contacts[0])} a afiliado`}
      subtitle={many ? 'Se van todos con el mismo líder.' : null}
      onClose={onClose}
    >
      {leader ? (
        <div className="rounded-card-sm border border-hairline px-3 py-2.5 flex items-center gap-3">
          <span className="flex-1 min-w-0">
            <span className="block text-[13px] text-ink-2">{many ? 'Quedan con el líder' : 'Queda con el líder'}</span>
            <span className="block text-[15px] font-semibold text-ink">{titleCaseName(leader.name)}</span>
          </span>
          <button type="button" onClick={() => setLeader(null)} className="shrink-0 text-[14px] font-semibold text-accent hover:underline">
            Cambiar
          </button>
        </div>
      ) : (
        <NotebookPersonSearch
          kind="leader"
          label={many ? '¿Con qué líder quedan?' : '¿Con qué líder queda?'}
          placeholder="Buscar líder por nombre o cédula"
          actionLabel="Escoger"
          onPick={setLeader}
          autoFocus
        />
      )}

      <p className="mt-3 text-[13px] text-ink-2">
        El admin {many ? 'los' : 'lo'} revisa con las reglas de siempre (censo, que no esté repetido) y {many ? 'los' : 'lo'} agrega. Aquí
        ves cómo quedó cada uno.
      </p>
      {error && <p className="mt-2 text-[14px] text-bad">{error}</p>}

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 h-12 rounded-full border border-hairline text-[15px] font-medium text-ink"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={send}
          disabled={!leader || busy}
          className="flex-1 h-12 rounded-full bg-accent text-white text-[15px] font-semibold disabled:opacity-50"
        >
          {busy ? 'Mandando…' : many ? `Mandar ${count} al admin` : 'Mandar al admin'}
        </button>
      </div>
    </Sheet>
  )
}
