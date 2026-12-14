import { useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import NotebookPersonSearch from './NotebookPersonSearch.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { ROLE_LABEL, colombiaToday, addDays, longDay, notifyNotebookChanged, remindChoices } from '../utils/notebook.js'
import { titleCaseName } from '../utils/homeSummary.js'

// «Anotar»: una nota privada sobre alguien (desde su ficha) o suelta (desde
// Mi libreta, con «¿Sobre quién?» opcional), con «¿Te lo recuerdo?». Con
// note, la misma ventana para cambiarla o borrarla.
// person: { cedula, name, role } si ya se sabe sobre quién es.
export default function NoteSheet({ person = null, note = null, onClose, onSaved, onDeleted, overFicha = false }) {
  const editing = !!note
  const [about, setAbout] = useState(
    person ?? (note?.personCedula ? { cedula: note.personCedula, name: note.personName, role: note.role } : null),
  )
  const [text, setText] = useState(note?.text ?? '')
  const choices = remindChoices()
  const initialChoice = !note?.remindOn || note.remindDone ? 'no' : (choices.find((c) => c.day === note.remindOn)?.id ?? 'date')
  const [choice, setChoice] = useState(initialChoice)
  const [date, setDate] = useState(initialChoice === 'date' ? note.remindOn : addDays(colombiaToday(), 3))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, confirmDialog] = useConfirm()

  const today = colombiaToday()
  const remindOn = choice === 'no' ? null : choice === 'date' ? date : choices.find((c) => c.id === choice)?.day
  const fixedPerson = !!person || editing

  async function save(e) {
    e.preventDefault()
    if (!text.trim()) return setError('Escribe la nota.')
    if (choice === 'date' && (!date || date < today)) return setError('Escoge un día de hoy en adelante para recordarte.')
    setBusy(true)
    setError('')
    try {
      const body = { text, remindOn }
      const res = editing
        ? await api.patch(`/notebook/notes/${note.id}`, body)
        : await api.post('/notebook/notes', { ...body, personCedula: about?.cedula ?? null })
      onSaved?.(res.data)
      notifyNotebookChanged()
      onClose()
    } catch (err) {
      setBusy(false)
      setError(
        navigator.onLine === false
          ? 'Sin señal: la nota no se guardó. Inténtalo cuando vuelva la conexión.'
          : err.response?.data?.message || 'No se pudo guardar la nota. Intenta de nuevo.',
      )
    }
  }

  async function remove() {
    const ok = await confirm({
      title: '¿Borrar esta nota?',
      message: 'Se borra de tu libreta. No se puede deshacer.',
      confirmLabel: 'Borrar nota',
      danger: true,
      overFicha,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.delete(`/notebook/notes/${note.id}`)
      onDeleted?.(note)
      notifyNotebookChanged()
      onClose()
    } catch (err) {
      setBusy(false)
      setError(err.response?.data?.message || 'No se pudo borrar la nota. Intenta de nuevo.')
    }
  }

  const title = editing ? 'Tu nota' : about ? `Anotar sobre ${titleCaseName(about.name)}` : 'Nueva nota'
  const subtitle = [about && ROLE_LABEL[about.role], 'solo la ves tú'].filter(Boolean).join(' · ')

  return (
    <Sheet title={title} subtitle={subtitle} onClose={onClose} overFicha={overFicha}>
      <form onSubmit={save} className="space-y-4">
        {!fixedPerson &&
          (about ? (
            <div className="flex items-center gap-2 rounded-card-sm bg-field px-3 py-2">
              <span className="flex-1 min-w-0 text-[15px] text-ink truncate">
                Sobre <strong className="font-semibold">{titleCaseName(about.name)}</strong>
                {about.role && <span className="text-ink-2"> · {ROLE_LABEL[about.role]}</span>}
              </span>
              <button type="button" onClick={() => setAbout(null)} className="text-[14px] font-medium text-accent px-2 min-h-10">
                Quitar
              </button>
            </div>
          ) : (
            <NotebookPersonSearch
              label="¿Sobre quién? (opcional)"
              placeholder="Buscar por nombre o cédula"
              onPick={(p) => setAbout({ cedula: p.cedula, name: p.name, role: p.role })}
            />
          ))}

        <label className="block">
          <span className="block text-[14px] font-medium text-ink mb-1.5">
            {about ? '¿Qué te dijo o qué quieres recordar?' : '¿Qué quieres recordar?'}
          </span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            maxLength={2000}
            autoFocus={fixedPerson}
            className="w-full rounded-card-sm border border-hairline bg-surface px-3 py-2.5 text-[16px] leading-relaxed text-ink resize-y"
          />
        </label>

        <fieldset>
          <legend className="text-[14px] font-medium text-ink mb-2">¿Te lo recuerdo?</legend>
          <div className="flex flex-wrap gap-2">
            {[...choices, { id: 'date', label: 'Escoger fecha' }].map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={choice === c.id}
                onClick={() => setChoice(c.id)}
                className={`min-h-10 px-3.5 rounded-full border text-[14px] ${choice === c.id ? 'border-accent bg-accent text-white font-semibold' : 'border-hairline bg-surface text-ink'}`}
              >
                {c.label}
              </button>
            ))}
          </div>
          {choice === 'date' && (
            <label className="block mt-3">
              <span className="block text-[13px] text-ink-2 mb-1">Día</span>
              <input
                type="date"
                value={date}
                min={today}
                onChange={(e) => setDate(e.target.value)}
                className="h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px] text-ink"
              />
            </label>
          )}
          {remindOn && remindOn >= today && (
            <p className="text-[13px] text-ink-2 mt-2">Te sale en «Para hoy» {remindOn === today ? 'hoy mismo' : longDay(remindOn)}.</p>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="text-[14px] text-bad">
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-12 rounded-full border border-hairline bg-surface text-[15px] font-medium text-ink"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy}
            className="h-12 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-60"
          >
            {busy ? 'Guardando…' : 'Guardar nota'}
          </button>
        </div>
        {editing && (
          <button type="button" onClick={remove} disabled={busy} className="w-full min-h-11 text-[14px] font-medium text-bad">
            Borrar nota
          </button>
        )}
      </form>
      {confirmDialog}
    </Sheet>
  )
}
