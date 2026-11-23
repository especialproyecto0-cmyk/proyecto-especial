// «Esta campaña no tiene el cruce con el censo» (docs/contexto.md, punto 67; ADR 0018): el Super Admin
// le quitó el censo, así que ningún afiliado tiene puesto, mesa ni localidad. Sale donde hace falta el
// puesto (Mapa, Transporte › Distancia al puesto y Puestos de votación, los informes por puesto, Inicio),
// en vez de una pantalla vacía que confunda. title: el de la pantalla, si el aviso va en su lugar.
// «Soporte» y no el nombre de la app: también sirve en modo discreto.
function NoCensusNotice({ title, because, compact = false }) {
  return (
    <div>
      {title && <h2 className="text-lg font-bold text-gray-800 mb-4">{title}</h2>}
      <div role="status" className={`bg-surface rounded-card shadow-card flex gap-3 items-start ${compact ? 'p-4' : 'p-5 sm:p-6'}`}>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="w-6 h-6 text-accent shrink-0 mt-0.5"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="11" x2="12" y2="16" />
          <line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
        <div className="min-w-0">
          <p className={`${compact ? 'text-[15px]' : 'text-[17px]'} font-semibold text-ink`}>Esta campaña no tiene el cruce con el censo</p>
          <p className="text-sm text-ink-2 mt-1">{because} Si lo necesitas, pídelo a soporte.</p>
        </div>
      </div>
    </div>
  )
}

export default NoCensusNotice
