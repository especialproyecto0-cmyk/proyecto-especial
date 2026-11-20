// Arriba de Configuración del Admin, con el modo discreto de toda la app prendido (ver
// docs/adr/0015): qué ve la gente y qué dirección repartir. Lo maneja el Super Admin: aquí no
// hay interruptor.
export default function DiscreetNotice({ campaign }) {
  if (campaign?.discreet !== true) return null
  return (
    <section aria-label="Modo discreto" className="mb-4 flex items-start gap-3 rounded-lg border-2 border-slate-600 bg-white p-4">
      <img src="/neutral/favicon.svg" alt="" className="h-10 w-10 shrink-0" />
      <div className="min-w-0 space-y-1.5 text-sm text-gray-700">
        <p className="font-medium text-gray-800">Toda la app está en modo discreto</p>
        <p>
          Tú, tu equipo y toda la gente de la campaña ven «{campaign.discreetName}» en vez del nombre de siempre, en la entrada, en la
          pestaña del navegador y en la app instalada.
        </p>
        {campaign.neutralHost ? (
          <p>
            Dirección para repartir: <b className="break-all">{campaign.neutralHost}</b>. Los mensajes para ayudantes y auxiliares y las
            credenciales de los digitadores ya salen con ella.
          </p>
        ) : (
          <p className="text-amber-900">Todavía no hay dirección neutra: lo que se reparte lleva la de siempre. Pídesela al Super Admin.</p>
        )}
        <p className="text-xs text-gray-500">Lo prende o lo apaga el Super Admin. Si necesitas cambiar el nombre, pídeselo.</p>
      </div>
    </section>
  )
}
