// Piezas pequeñas de Contactos (Visor y «Del Visor» del Admin)

const TONE = {
  ok: 'bg-ok/10 text-ok',
  warn: 'bg-warn/15 text-warn',
  bad: 'bg-bad/10 text-bad',
  accent: 'bg-accent/10 text-accent',
  muted: 'bg-field text-ink-2',
}

export function ContactBadge({ badge }) {
  if (!badge) return null
  return (
    <span className={`inline-block rounded-badge px-2 py-0.5 text-[12px] font-semibold ${TONE[badge.tone] ?? TONE.muted}`}>
      {badge.text}
    </span>
  )
}

// La foto con la persona, o sus iniciales
export function ContactFace({ url, initials, label, size = 'w-11 h-11' }) {
  if (url) return <img src={url} alt={label} loading="lazy" className={`${size} rounded-full object-cover shrink-0`} />
  return (
    <span
      aria-hidden="true"
      className={`${size} rounded-full shrink-0 bg-accent/10 text-accent flex items-center justify-center text-[14px] font-bold`}
    >
      {initials}
    </span>
  )
}
