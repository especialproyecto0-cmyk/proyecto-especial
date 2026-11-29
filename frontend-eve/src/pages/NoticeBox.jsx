// El aviso: una sola caja para todo (plazos, «Sin señal», lo que salió mal o bien). tone: info, warn,
// bad u ok. action: un botón a la derecha (ej. «Cerrar aviso»).
const NOTICE_TONES = {
  info: 'bg-field border-hairline text-ink',
  warn: 'bg-warn/10 border-warn/40 text-ink',
  bad: 'bg-bad/10 border-bad/40 text-ink',
  ok: 'bg-ok/10 border-ok/40 text-ink',
}
export function NoticeBox({ tone = 'info', icon, title, action, role = 'status', children }) {
  return (
    <div role={role} className={`flex gap-2.5 rounded-card-sm border px-3.5 py-2.5 text-[14px] ${NOTICE_TONES[tone] ?? NOTICE_TONES.info}`}>
      {icon && (
        <span aria-hidden="true" className="shrink-0">
          {icon}
        </span>
      )}
      <div className="flex-1 min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}
      </div>
      {action}
    </div>
  )
}
