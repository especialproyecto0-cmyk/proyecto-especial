// El avance de lo que va de a partes (docs/contexto.md, punto 58): «Generando credenciales · Van
// 300 de 3.000». Queda abajo y encima de todo (también de una ventana abierta), para verse desde
// cualquier parte de la pantalla mientras termina.
export default function PartsProgress({ progress }) {
  if (!progress) return null
  const { what, done, total } = progress
  const percent = total > 0 ? Math.round((done / total) * 100) : 0
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-4 bottom-4 z-[60] rounded-lg border border-gray-200 bg-white p-4 shadow-lg md:left-auto md:right-6 md:w-96"
    >
      <p className="text-sm font-semibold text-gray-900">{what}…</p>
      <p className="mt-0.5 text-sm text-gray-700">
        Van {done.toLocaleString('es-CO')} de {total.toLocaleString('es-CO')}
      </p>
      <div
        role="progressbar"
        aria-label={what}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="mt-2 h-2 overflow-hidden rounded-full bg-gray-200"
      >
        <div className="h-full bg-purple-600 transition-[width] duration-300" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-2 text-xs text-gray-600">No cierres esta pantalla hasta que termine.</p>
    </div>
  )
}
