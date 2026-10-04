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

// Integrar específico: qué le pasa a cada persona elegida, en palabras.
// item: { outcome, fromName }, as: 'affiliate' | 'leader' | 'coordinator'.
export function selectedOutcomeText(item, as, targetName, sourceName, done = false) {
  const enter = done ? 'Entró' : 'Entra'
  const from = item.fromName ?? '—'
  switch (item.outcome) {
    case 'new':
      return as === 'affiliate'
        ? `${enter} como afiliado de ${targetName}`
        : as === 'leader'
          ? `${enter} como líder del coordinador ${targetName}`
          : `${enter} como coordinador en el grupo ${targetName}`
    case 'already':
      return 'Ya estaba ahí: nada que hacer'
    case 'moved':
      return as === 'affiliate'
        ? `${done ? 'Se movió' : 'Se mueve'} a ${targetName}: era afiliado de ${from} (queda en Cruces)`
        : as === 'leader'
          ? `${done ? 'Se movió' : 'Se mueve'} al coordinador ${targetName} con sus afiliados: estaba con ${from}`
          : `${done ? 'Se movió' : 'Se mueve'} al grupo ${targetName}: estaba en ${from}`
    case 'kept':
      return as === 'affiliate'
        ? `Ya es afiliado de ${from}: no se mueve (queda en Cruces)`
        : as === 'leader'
          ? `Ya es líder del coordinador ${from}: se queda ahí`
          : `Ya es coordinador en el grupo ${from}: se queda ahí`
    case 'notInSource':
      return `No está en ${sourceName}`
    case 'self':
      return 'No puede quedar debajo de sí mismo'
    default:
      return item.outcome
  }
}

// "Con su gente: 2 líderes nuevos, 40 afiliados nuevos, 3 ya eran de otro líder (Cruces)".
export function followersText(f) {
  if (!f) return ''
  const parts = [
    f.newLeaders && `${f.newLeaders} ${f.newLeaders === 1 ? 'líder nuevo' : 'líderes nuevos'}`,
    f.keptLeaders && `${f.keptLeaders} ${f.keptLeaders === 1 ? 'líder ya estaba' : 'líderes ya estaban'} con otro coordinador (se quedan)`,
    f.newAffiliates && `${f.newAffiliates} ${f.newAffiliates === 1 ? 'afiliado nuevo' : 'afiliados nuevos'}`,
    f.conflicts && `${f.conflicts} ya ${f.conflicts === 1 ? 'era' : 'eran'} de otro líder (Cruces)`,
    f.already && `${f.already} ya ${f.already === 1 ? 'estaba' : 'estaban'}`,
  ].filter(Boolean)
  return parts.length ? `Con su gente: ${parts.join(', ')}` : 'Con su gente: no trae a nadie más'
}
