import { titleCaseName } from './homeSummary.js'

// El Auxiliar del Visor (docs/contexto.md, punto 60; ADR 0014): textos para pasarle su cuenta.

// «Hola Ana, para ayudarme con mi libreta en EVE: Entra a … Usuario: … Contraseña: …»
// fromAdmin: lo manda el Admin («para ayudarle a Carlos Pérez con su libreta»)
export function auxShareText(aux, appUrl, { discreet = false, visorName = null } = {}) {
  const name = titleCaseName(String(aux?.name ?? ''))
  const first = name && !/^Auxiliar/i.test(name) ? ` ${name.split(' ')[0]}` : ''
  const what = visorName ? `para ayudarle a ${titleCaseName(visorName)} con su libreta` : 'para ayudarme con mi libreta'
  return [
    `Hola${first}, ${what}${discreet ? '' : ' en EVE'}:`,
    `Entra a ${appUrl}`,
    `Usuario: ${aux?.username ?? ''}`,
    `Contraseña: ${aux?.password ?? ''}`,
  ].join('\n')
}

// «3 notas · 2 reuniones · 5 contactos» (o «Todavía no ha hecho nada»)
export function auxDidText(aux) {
  const part = (n, one, many) => (n ? `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}` : null)
  const parts = [
    part(aux?.notes, 'nota', 'notas'),
    part(aux?.meetings, 'reunión', 'reuniones'),
    part(aux?.contacts, 'contacto', 'contactos'),
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'Todavía no ha hecho nada'
}
