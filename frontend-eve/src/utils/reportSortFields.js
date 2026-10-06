import { describeSort, personFields, personName } from './reportSort.js'

// Campos de orden que se repiten en varios informes (ver utils/reportSort.js),
// definidos una sola vez para que "Apellido" o "Puesto y mesa" ordenen igual
// en todos lados.

const CENSUS_RANK = { found: 0, not_found: 1, not_crossed: 2 }
const PHOTO_RANK = { approved: 0, uploaded: 1, rejected: 2, pending: 3 }

// Un afiliado tal como llega de getReportAffiliates (a.person, a.leader.person,
// a.leader.coordinator.person, a.crossStatus, a.voting*...).
// coordinator: incluye "Coordinador y líder" (sirve cuando la lista mezcla líderes).
// photos: incluye "Estado de foto" (una campaña Edil no tiene fotos).
export function affiliateSortFields({ coordinator = true, photos = true } = {}) {
  return [
    ...(coordinator
      ? [
          {
            id: 'lider',
            label: 'Coordinador y líder',
            type: 'text',
            get: (a) => [personName(a.leader?.coordinator?.person), personName(a.leader?.person)],
          },
        ]
      : []),
    ...personFields(
      (a) => a.person,
      (a) => a.personCedula,
    ),
    {
      id: 'censo',
      label: 'Estado en censo',
      type: 'number',
      get: (a) => CENSUS_RANK[a.crossStatus] ?? 3,
      dirLabels: { asc: 'encontrados primero', desc: 'no encontrados primero' },
    },
    ...(photos
      ? [
          {
            id: 'foto',
            label: 'Estado de foto',
            type: 'number',
            get: (a) => PHOTO_RANK[a.photoStatus] ?? 4,
            dirLabels: { asc: 'aprobadas primero', desc: 'sin foto primero' },
          },
        ]
      : []),
    { id: 'puesto', label: 'Puesto y mesa', type: 'text', get: (a) => [a.votingMunicipality, a.votingPlace, a.votingTable] },
    { id: 'localidad', label: 'Localidad', type: 'text', get: (a) => a.votingLocality },
    { id: 'barrio', label: 'Barrio', type: 'text', get: (a) => a.person?.neighborhood },
    {
      id: 'registro',
      label: 'Fecha de registro',
      type: 'number',
      get: (a) => (a.registeredAt ? Date.parse(a.registeredAt) : null),
      dir: 'desc',
      dirLabels: { asc: 'más antiguos primero', desc: 'más recientes primero' },
    },
  ]
}

// Un Coordinador o Líder como encabezado de su grupo (su hoja, su sección):
// { cedula, person, count, coordName? }.
// withCoordinator: para líderes de varios coordinadores, "Coordinador y líder".
export function groupSortFields({ withCoordinator = false, countLabel = 'Cantidad de afiliados' } = {}) {
  return [
    ...(withCoordinator
      ? [
          {
            id: 'coordinador',
            label: 'Coordinador y líder',
            type: 'text',
            get: (g) => [g.coordName, g.person?.firstName, g.person?.lastName],
          },
        ]
      : []),
    ...personFields(
      (g) => g.person,
      (g) => g.cedula,
    ),
    { id: 'cantidad', label: countLabel, type: 'number', get: (g) => g.count, dir: 'desc' },
  ]
}

// Una fila de conteo (puesto, localidad, municipio...): { name, municipality?, count }.
export function countSortFields(nameLabel, { municipality = false } = {}) {
  return [
    { id: 'cantidad', label: 'Cantidad', type: 'number', get: (r) => r.count, dir: 'desc' },
    { id: 'nombre', label: nameLabel, type: 'text', get: (r) => r.name },
    ...(municipality ? [{ id: 'municipio', label: 'Municipio', type: 'text', get: (r) => [r.municipality, r.name] }] : []),
  ]
}

// El renglón que va en el PDF: "Ordenado por: …" o, con varios niveles,
// "Orden: líderes por …, afiliados por …".
// parts: [{ who?: 'líderes', specs: [...], fields }]
export function orderLine(parts) {
  const described = parts.map((p) => ({ ...p, text: describeSort(p.specs, p.fields) })).filter((p) => p.text)
  if (described.length === 0) return ''
  if (described.length === 1 && !described[0].who) return `Ordenado por: ${described[0].text}`
  return `Orden: ${described.map((p) => (p.who ? `${p.who} por ${p.text}` : p.text)).join(' · ')}`
}
