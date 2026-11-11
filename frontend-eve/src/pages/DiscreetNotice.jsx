// Arriba de Configuración del Admin, si la campaña está en modo discreto (ver
// docs/adr/0011): qué ve su gente y qué dirección repartir. Lo maneja el Super
// Admin: aquí no hay interruptor.
export default function DiscreetNotice({ campaign }) {
  if (campaign?.discreet !== true) return null
  return (
    <section aria-label="Modo discreto" className="mb-4 flex items-start gap-3 rounded-lg border-2 border-slate-600 bg-white p-4">
      <img src="/neutral/favicon.svg" alt="" className="h-10 w-10 shrink-0" />
      <div className="min-w-0 space-y-1.5 text-sm text-gray-700">
        <p className="font-medium text-gray-800">Esta campaña está en modo discreto</p>
        <p>
          Los coordinadores, líderes, ayudantes, digitadores, pedagogos, llamadores, revisores de fotos, encargados de transporte, el
          Supervisor y el Visor no ven el nombre EVE: ven «{campaign.discreetName}». Tú sí lo ves.
        </p>
        {campaign.neutralHost ? (
          <p>
            Dirección para repartir: <b className="break-all">{campaign.neutralHost}</b>. Los mensajes para los ayudantes y las credenciales
            de los digitadores ya salen con ella.
          </p>
        ) : (
          <p className="text-amber-900">Todavía no hay dirección neutra: lo que se reparte lleva la de siempre. Pídesela al Super Admin.</p>
        )}
        <p className="text-xs text-gray-500">
          Lo prende o lo apaga el Super Admin. Si quieres cambiar el nombre o quitar el modo discreto, pídeselo.
        </p>
      </div>
    </section>
  )
}
