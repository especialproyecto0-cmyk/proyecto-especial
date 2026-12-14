import { useState } from 'react'
import { wordsFrom } from '../utils/words.js'

// Arriba de Configuración del Admin, con las palabras neutras prendidas (punto 94, docs/adr/0023): en una
// línea, como el aviso del modo discreto. «Ver más» dice qué palabras ve la gente de calle y quiénes, para
// hablar con ellos en sus palabras. Las prende el Super Admin: aquí no hay interruptor.
const ROLE_NAMES = {
  coordinator: 'los coordinadores',
  ayudante: 'los ayudantes',
  leader: 'los líderes',
  digitador: 'los digitadores',
  llamador: 'los llamadores',
  pedagogo: 'los pedagogos de líderes',
  pedagogo_afiliados: 'los pedagogos de afiliados',
  encargado_punto: 'los encargados de punto',
  reviewer: 'los revisores',
}
const ROWS = [
  ['campaign', 'campaña'],
  ['coordinator', 'coordinador'],
  ['leader', 'líder'],
  ['affiliate', 'afiliado'],
  ['pedagogo', 'pedagogo'],
  ['votingPlace', 'puesto'],
  ['table', 'mesa'],
  ['votes', 'votos'],
  ['electionDay', 'día de elecciones'],
]

const listText = (items) => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} y ${items.at(-1)}`)

export default function NeutralWordsNotice({ campaign }) {
  const [open, setOpen] = useState(false)
  const plan = campaign?.neutralWordsPlan
  if (campaign?.neutralWordsOn !== true || !plan) return null
  const w = wordsFrom(plan.words)
  const who = listText((plan.roles ?? []).map((role) => ROLE_NAMES[role]).filter(Boolean))
  return (
    <section aria-label="Palabras neutras" className="mb-4 rounded-lg border border-gray-200 bg-white px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-purple-100 text-sm font-semibold text-purple-700"
        >
          Aa
        </span>
        <p className="min-w-0 flex-1 text-sm text-gray-700">
          <span className="font-medium text-gray-800">Palabras neutras prendidas</span> · la gente de calle ve «{w.leader.many}» y «
          {w.affiliate.many}»
        </p>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="min-h-[44px] rounded border border-gray-300 px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          {open ? 'Ver menos ▴' : 'Ver más ▾'}
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 border-t border-gray-100 pt-2 text-sm text-gray-700">
          <p>
            {who ? `${who[0].toUpperCase()}${who.slice(1)}` : 'La gente de calle'} ven otras palabras en sus pantallas. Tú, el Supervisor y
            el Visor siguen viendo las de siempre. Si les explicas algo, usa las de ellos:
          </p>
          <ul className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
            {ROWS.map(([key, today]) => (
              <li key={key}>
                {today} → <b>{key === 'votingPlace' ? w.votingPlace.short : key === 'votes' ? w.votes.many : w[key].one}</b>
                {key === 'pedagogo' && ` (pedagogía → ${w.pedagogo.activity})`}
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500">Las prende o las apaga el Super Admin. Si necesitas cambiar alguna, pídeselo.</p>
        </div>
      )}
    </section>
  )
}
