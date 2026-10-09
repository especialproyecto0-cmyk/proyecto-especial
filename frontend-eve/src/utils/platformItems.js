// Textos y opciones del panel del Super Admin (ver pages/platformShared.jsx).

export const ROLE_LABEL = { coordinator: 'Coordinador', leader: 'Líder', affiliate: 'Afiliado' }

// "Edil Carlos · usuario carlos.ruiz" — para los <select>, donde no cabe una segunda línea.
export function campaignOptionLabel(c, extra) {
  const user = c.responsible?.username
  return [c.name, user && `usuario ${user}`, extra].filter(Boolean).join(' · ')
}

// Coordinadores y líderes de una estructura (GET /platform/campaigns/:id/structure)
// como opciones de SearchPick.
export function coordinatorItems(structure) {
  const groups = new Map((structure?.groups ?? []).map((g) => [g.code, g.name]))
  return (structure?.coordinators ?? []).map((c) => ({
    value: c.cedula,
    label: c.name ?? c.cedula,
    sub: `CC ${c.cedula}${c.groupCode ? ` · grupo ${groups.get(c.groupCode) ?? c.groupCode}` : ''}`,
  }))
}

export function leaderItems(structure) {
  return (structure?.leaders ?? []).map((l) => ({
    value: l.cedula,
    label: l.name ?? l.cedula,
    sub: `CC ${l.cedula}${l.coordinatorName ? ` · coord. ${l.coordinatorName}` : ''}`,
  }))
}

export function groupItems(structure) {
  return (structure?.groups ?? []).map((g) => ({ value: g.code, label: g.name, sub: `Código ${g.code}` }))
}

// Cédulas pegadas (una por línea, o separadas por comas/espacios), sin repetir.
export function parseCedulaList(text) {
  return [
    ...new Set(
      String(text ?? '')
        .split(/[\s,;]+/)
        .map((c) => c.trim())
        .filter(Boolean),
    ),
  ]
}

// Integrar específico (Llevar gente a otra campaña): textos de la revisión.

const ROLE_WORD = { coordinator: 'coordinador', leader: 'líder', affiliate: 'afiliado' }

// Por qué una persona marcada no puede entrar (lo dice el servidor en invalid[].reason).
export function invalidReasonText(item, sourceName) {
  switch (item.reason) {
    case 'notInSource':
      return `Ya no está en «${sourceName}»`
    case 'roleNotAllowed':
      return `En «${sourceName}» ya no es ${ROLE_WORD[item.role]}`
    case 'self':
      return 'No puede quedar como afiliado de sí mismo'
    case 'noTarget':
      return item.role === 'coordinator'
        ? 'Ese grupo ya no existe en el destino'
        : item.role === 'leader'
          ? 'Ese coordinador ya no existe en el destino'
          : 'Ese líder ya no existe en el destino'
    default:
      return item.reason
  }
}

// Quien ya está con otro en el destino: dónde iba, dónde está y las dos opciones.
export function conflictTexts(c) {
  if (c.role === 'coordinator')
    return {
      what: `Va al grupo ${c.toName} · hoy está en el grupo ${c.fromName}`,
      keep: `Dejarlo en ${c.fromName}`,
      bring: `Pasarlo a ${c.toName}`,
    }
  if (c.role === 'leader')
    return {
      what: `Va con el coordinador ${c.toName} · hoy es líder de ${c.fromName}`,
      keep: `Dejarlo con ${c.fromName}`,
      bring: `Pasarlo a ${c.toName}`,
    }
  return {
    what: `Va con ${c.toName} · hoy es afiliado de ${c.fromName}`,
    keep: `Dejarlo con ${c.fromName}`,
    bring: `Traerlo con ${c.toName}`,
  }
}

// Una persona del detalle, para el Excel del resultado.
export function outcomeLabel(outcome) {
  return (
    {
      new: 'Entró',
      already: 'Ya estaba ahí',
      moved: 'Se trajo de otro (el anterior queda en Cruces)',
      kept: 'Se quedó donde estaba',
    }[outcome] ?? outcome
  )
}

// Por qué "Cruzar" está apagado (null = se puede). side: { campaignId, kind, cedula }.
export function compareBlocker(sideA, sideB) {
  for (const [side, label] of [
    [sideA, 'A'],
    [sideB, 'B'],
  ]) {
    if (!side.campaignId) return `Elige la campaña del lado ${label}.`
    if (side.kind !== 'campaign' && !side.cedula)
      return `Elige el ${side.kind === 'coordinator' ? 'coordinador' : 'líder'} del lado ${label}.`
  }
  if (sideA.campaignId === sideB.campaignId) return 'Elige dos campañas distintas: dentro de una misma campaña nadie está con dos líderes.'
  return null
}
