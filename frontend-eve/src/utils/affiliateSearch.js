import { fullName } from './pedagogyUtils.js'
import { bogotaDateInput, timeText } from './accessDeadline.js'
import { foldText, matchesWords, searchWords } from './search.js'

// Buscador de afiliados del Pedagogo de Afiliados (ver AffiliatePedagogyFieldPanel): por nombre,
// apellido o cédula, como todos los buscadores (utils/search.js).

export { foldText }

// Todas las palabras están en el nombre o la cédula, en cualquier orden y sin tildes
export function matchesAffiliate(affiliate, query) {
  return matchesWords(query, fullName(affiliate.person), affiliate.personCedula)
}

// El texto partido en pedazos, marcando lo que coincide con la búsqueda:
// [{ text, hit }]. Respeta las tildes del original ("GÓMEZ" queda igual).
export function highlightParts(text, query) {
  const original = String(text ?? '')
  const terms = searchWords(query)
  if (!original || terms.length === 0) return [{ text: original, hit: false }]

  // Versión sin tildes, letra por letra, sabiendo de qué letra del original sale cada una
  let folded = ''
  const from = []
  for (let i = 0; i < original.length; i++) {
    for (const ch of foldText(original[i])) {
      folded += ch
      from.push(i)
    }
  }

  const hit = new Array(original.length).fill(false)
  for (const term of terms) {
    let at = folded.indexOf(term)
    while (at !== -1) {
      for (let k = at; k < at + term.length; k++) hit[from[k]] = true
      at = folded.indexOf(term, at + 1)
    }
  }

  const parts = []
  for (let i = 0; i < original.length; i++) {
    const last = parts[parts.length - 1]
    if (last && last.hit === hit[i]) last.text += original[i]
    else parts.push({ text: original[i], hit: hit[i] })
  }
  return parts
}

// Cuánto lleva el pedagogo con este líder: los marcados para eliminar no cuentan
// (a esos no se les toma foto).
export function photoProgress(affiliates) {
  const flagged = affiliates.filter((a) => a.flagReason).length
  const target = affiliates.length - flagged
  const done = affiliates.filter((a) => a.hasPhoto && !a.flagReason).length
  return { done, target, flagged, percent: target > 0 ? Math.round((done / target) * 100) : 0 }
}

// "hoy a las 10:42 a. m." · "ayer a las 6:15 p. m." · "el 12/10 a las 9:00 a. m." (hora de Colombia)
export function takenText(date, now = new Date()) {
  const day = bogotaDateInput(date)
  const time = timeText(date)
  if (day === bogotaDateInput(now)) return `hoy a las ${time}`
  if (day === bogotaDateInput(new Date(new Date(now).getTime() - 24 * 60 * 60 * 1000))) return `ayer a las ${time}`
  const [, m, d] = day.split('-')
  return `el ${d}/${m} a las ${time}`
}

// Dónde encontrarlo: la dirección con el barrio, y el celular para llamarlo antes
// de ir. Un celular se ve en grupos ("300 111 2233"); si trae dos números
// ("300… / 301…"), se ve como viene y se llama al primero.
export function affiliateContact(person) {
  const place = [person?.address, person?.neighborhood]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)
    .join(' · ')
  const raw = String(person?.phone ?? '').trim()
  const digits = (raw.split(/[/,;]| y /)[0] ?? '').replace(/\D/g, '')
  const local = digits.length === 12 && digits.startsWith('57') ? digits.slice(2) : digits
  const alone = raw.replace(/\D/g, '').length === digits.length
  const phone = alone && /^3\d{9}$/.test(local) ? `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}` : raw
  return { place, phone, tel: local.length >= 7 ? `tel:${local}` : null }
}
