import { useState } from 'react'
import useLook from '../hooks/useLook.js'
import { logoFor } from '../utils/look.js'

// Arriba de Configuración del Admin, con el modo discreto de toda la app prendido (ver
// docs/adr/0015): en una línea, para que no estorbe (punto 62); «Ver más» dice qué ve la gente y
// qué dirección repartir. Lo maneja el Super Admin: aquí no hay interruptor.
export default function DiscreetNotice({ campaign }) {
  const look = useLook()
  const [open, setOpen] = useState(false)
  if (campaign?.discreet !== true) return null
  const logo = logoFor(look)
  const bare = campaign.discreetBare === true
  return (
    <section aria-label="Modo discreto" className="mb-4 rounded-lg border border-gray-200 bg-white px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {logo ? (
          <img src={logo} alt="" className="h-7 w-7 shrink-0 rounded-md" />
        ) : (
          <span aria-hidden="true" className="h-7 w-7 shrink-0 rounded-md border border-dashed border-gray-300" />
        )}
        <p className="min-w-0 flex-1 text-sm text-gray-700">
          <span className="font-medium text-gray-800">Toda la app está en modo discreto</span>
          {bare ? ' · la entrada sin nombre ni ícono' : ` · la gente ve «${campaign.discreetName}»`}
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
        <div className="mt-2 space-y-1.5 border-t border-gray-100 pt-2 text-sm text-gray-700">
          <p>
            {bare
              ? 'Tú, tu equipo y toda la gente de la campaña entran por un formulario sin nombre ni ícono, en vez del nombre de siempre. En la app instalada en el celular sale '
              : 'Tú, tu equipo y toda la gente de la campaña ven '}
            «{campaign.discreetName}»{bare ? '.' : ' en vez del nombre de siempre, en la entrada, en la pestaña del navegador y en la app instalada.'}
          </p>
          {campaign.neutralHost ? (
            <p>
              Dirección para repartir: <b className="break-all">{campaign.neutralHost}</b>. Los mensajes para ayudantes y auxiliares y las
              credenciales de los digitadores ya salen con ella.
            </p>
          ) : (
            <p className="text-amber-900">Todavía no hay dirección neutra: lo que se reparte lleva la de siempre. Pídesela al Super Admin.</p>
          )}
          <p className="text-xs text-gray-500">Lo prende o lo apaga el Super Admin. Si necesitas cambiar el nombre o el ícono, pídeselo.</p>
        </div>
      )}
    </section>
  )
}
