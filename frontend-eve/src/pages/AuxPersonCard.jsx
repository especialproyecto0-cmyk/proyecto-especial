import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import NoteSheet from './NoteSheet.jsx'
import { titleCaseName } from '../utils/homeSummary.js'
import { ROLE_LABEL, meetingWhen, notifyNotebookChanged } from '../utils/notebook.js'

// La ficha corta del Auxiliar del Visor (docs/contexto.md, punto 60): en vez de la ficha completa de la
// campaña, lo justo para anotar o invitar a alguien: quién es, de quién, su celular, sus reuniones de la
// libreta y cuántas notas suyas tiene. Sin dirección, puesto de votación, afiliados ni historial.
export default function AuxPersonCard({ cedula, onClose }) {
  const [card, setCard] = useState(null)
  const [error, setError] = useState('')
  const [noting, setNoting] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    api
      .get(`/notebook/person/${encodeURIComponent(cedula)}/card`)
      .then((res) => setCard(res.data))
      .catch((err) =>
        setError(
          navigator.onLine === false
            ? 'Sin señal: la ficha se ve cuando vuelva la conexión.'
            : (err.serverMessage ?? 'No se pudo abrir la ficha.'),
        ),
      )
  }, [cedula])

  const name = card ? titleCaseName(card.name) : ''
  return (
    <>
      <Sheet
        title={card ? name : 'Ficha'}
        subtitle={card ? [ROLE_LABEL[card.role], card.detail].filter(Boolean).join(' · ') : null}
        onClose={onClose}
      >
        {error && <p className="text-[14px] text-bad">{error}</p>}
        {!card && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
        {card && (
          <div className="space-y-4">
            <dl className="bg-field rounded-card-sm px-4 divide-y divide-hairline text-[14px]">
              <div className="flex justify-between gap-3 py-2.5">
                <dt className="text-ink-2">Celular</dt>
                <dd className="font-semibold text-ink">{card.phone ?? 'No tiene'}</dd>
              </div>
              <div className="flex justify-between gap-3 py-2.5">
                <dt className="text-ink-2">Reuniones de la libreta</dt>
                <dd className="font-semibold text-ink">
                  {card.meetings.invited ? `fue a ${card.meetings.went} de ${card.meetings.invited}` : 'Ninguna todavía'}
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-2.5">
                <dt className="text-ink-2">Tus notas de esta persona</dt>
                <dd className="font-semibold text-ink">{card.notes}</dd>
              </div>
            </dl>
            {notice && (
              <p role="status" className="rounded-card-sm bg-ok/10 px-4 py-2.5 text-[14px] text-ink">
                {notice}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setNoting(true)}
                className="min-h-12 rounded-card-sm bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover"
              >
                Anotar
              </button>
              <button
                type="button"
                onClick={() => setInviting(true)}
                className="min-h-12 rounded-card-sm border border-accent text-accent text-[15px] font-semibold"
              >
                A una reunión
              </button>
            </div>
            {card.phone && (
              <a
                href={`tel:${card.phone.replace(/\s/g, '')}`}
                className="block text-center min-h-11 leading-[44px] text-[15px] font-semibold text-accent"
              >
                Llamar
              </a>
            )}
            <p className="text-[12px] text-ink-2">
              Ficha corta: lo justo para anotar o invitar. Sin dirección, puesto de votación, afiliados ni historial.
            </p>
          </div>
        )}
      </Sheet>
      {noting && card && (
        <NoteSheet
          person={{ cedula: card.cedula, name: card.name, role: card.role }}
          overFicha
          onClose={() => setNoting(false)}
          onSaved={() => {
            setNoting(false)
            setCard((c) => ({ ...c, notes: c.notes + 1 }))
            notifyNotebookChanged()
          }}
        />
      )}
      {inviting && card && (
        <InviteSheet
          person={card}
          onClose={() => setInviting(false)}
          onDone={(text) => {
            setInviting(false)
            setNotice(text)
            notifyNotebookChanged()
          }}
        />
      )}
    </>
  )
}

// «A una reunión»: las próximas de la libreta; al escoger una, la persona queda en su lista
function InviteSheet({ person, onClose, onDone }) {
  const [meetings, setMeetings] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    api
      .get('/notebook/meetings', { params: { when: 'upcoming', limit: 20 } })
      .then((res) => setMeetings(res.data.rows))
      .catch(() => setError('No se pudieron traer las reuniones. Intenta de nuevo.'))
  }, [])

  async function invite(m) {
    setBusy(m.id)
    setError('')
    try {
      await api.post(`/notebook/meetings/${m.id}/attendees`, { cedula: person.cedula })
      onDone(`${titleCaseName(person.name)} quedó en la lista de «${m.name}».`)
    } catch (err) {
      setError(err.serverMessage ?? 'No se pudo agregar. Intenta de nuevo.')
      setBusy(null)
    }
  }

  return (
    <Sheet title="¿A cuál reunión?" subtitle={`Queda en la lista de la reunión que escojas`} onClose={onClose} overFicha>
      {error && <p className="text-[14px] text-bad mb-2">{error}</p>}
      {!meetings && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {meetings && meetings.length === 0 && (
        <p className="text-[14px] text-ink-2">No hay reuniones próximas en la libreta. Crea una con «+ Reunión».</p>
      )}
      {meetings && meetings.length > 0 && (
        <ul className="divide-y divide-hairline">
          {meetings.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2.5">
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold text-ink">{m.name}</span>
                <span className="block text-[13px] text-ink-2">{[m.place, meetingWhen(m.startsAt)].filter(Boolean).join(' · ')}</span>
              </span>
              <button
                type="button"
                onClick={() => invite(m)}
                disabled={busy !== null}
                className="shrink-0 min-h-10 px-4 rounded-full bg-accent text-white text-[14px] font-semibold disabled:opacity-50"
              >
                {busy === m.id ? 'Agregando…' : 'Agregar'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
