import { plural } from '../utils/plural.js'

// La franja de los listados que traen solo lo marcado (punto 68): qué falta, qué está llegando o qué ya llegó.
// what: de quién se habla («coordinador» / «coordinadores»).
function ScopeStatus({ count, loading, error, onRetry, total, one = 'coordinador', many = 'coordinadores', className = '' }) {
  if (count === 0) {
    return (
      <p className={`rounded-lg border border-dashed border-gray-300 px-3 py-2.5 text-sm text-gray-600 ${className}`}>
        Marca al menos un {one} para armar el listado.
      </p>
    )
  }
  if (error) {
    return (
      <div
        role="alert"
        className={`rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}
      >
        <span>{error}</span>
        <button type="button" onClick={onRetry} className="font-medium text-red-900 underline py-1">
          Intentar de nuevo
        </button>
      </div>
    )
  }
  if (loading) {
    return (
      <p aria-live="polite" className={`rounded-lg border border-purple-200 bg-purple-50 px-3 py-2.5 text-sm text-purple-900 ${className}`}>
        Trayendo los afiliados de {plural(count, one, many)}…
      </p>
    )
  }
  return (
    <p aria-live="polite" className={`rounded-lg border border-green-200 bg-green-50 px-3 py-2.5 text-sm text-green-900 ${className}`}>
      <span className="font-semibold">{plural(total, 'afiliado', 'afiliados')}</span> de {plural(count, one, many)}, listos.
    </p>
  )
}

export default ScopeStatus
