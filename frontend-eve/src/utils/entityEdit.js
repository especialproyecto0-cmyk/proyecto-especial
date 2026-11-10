// Qué se puede editar de un Coordinador, Líder o Afiliado, y a quién se
// puede transferir — una sola definición para las tablas de Organización y
// para el botón "Editar" de la ficha (antes cada tabla tenía su copia).

const BASIC_FIELDS = [
  { key: 'firstName', label: 'Nombres' },
  { key: 'lastName', label: 'Apellidos' },
  { key: 'phone', label: 'Teléfono celular', type: 'cellphone' },
  { key: 'phone2', label: 'Teléfono fijo', type: 'tel' },
  { key: 'email', label: 'Email' },
  { key: 'address', label: 'Dirección', type: 'address' },
  { key: 'neighborhood', label: 'Barrio' },
  { key: 'municipality', label: 'Ciudad', type: 'city' },
]

const FULL_FIELDS = [...BASIC_FIELDS, { key: 'sex', label: 'Sexo' }, { key: 'birthDate', label: 'Fecha de nacimiento', type: 'date' }]

const personLabel = (p) => `${p?.firstName ?? ''} ${p?.lastName ?? ''}`.trim()

export const ENTITY_EDIT = {
  coordinator: {
    title: 'Coordinador',
    endpoint: '/coordinators',
    fields: FULL_FIELDS,
    parent: {
      label: 'Grupo',
      field: 'groupCode',
      optionsEndpoint: '/groups',
      toOption: (g) => ({ value: g.code, label: g.name }),
      moveHint: '— con todos sus líderes y afiliados',
    },
  },
  leader: {
    title: 'Líder',
    endpoint: '/leaders',
    fields: FULL_FIELDS,
    parent: {
      label: 'Coordinador',
      field: 'coordinatorCedula',
      optionsEndpoint: '/coordinators',
      toOption: (c) => ({ value: c.personCedula, label: personLabel(c.person) }),
      moveHint: '— con todos sus afiliados',
    },
  },
  affiliate: {
    title: 'Afiliado',
    endpoint: '/affiliates',
    fields: BASIC_FIELDS,
    // Al eliminar, el motivo (opcional) queda en el rastro de eliminados
    askDeleteReason: true,
    parent: {
      label: 'Líder',
      field: 'leaderCedula',
      optionsEndpoint: '/leaders',
      toOption: (l) => ({ value: l.personCedula, label: personLabel(l.person) }),
    },
  },
}

// Valores iniciales del formulario: solo los campos editables de ese rol.
export function initialValues(kind, person) {
  return Object.fromEntries(ENTITY_EDIT[kind].fields.map((f) => [f.key, person?.[f.key] ?? null]))
}

// Props de "transferir a" para EntityDetailModal, con las opciones ya cargadas.
export function parentProps(kind, currentValue, rawOptions) {
  const { label, field, toOption, moveHint } = ENTITY_EDIT[kind].parent
  return { label, field, value: currentValue, options: rawOptions.map(toOption), moveHint }
}

// Desde la ficha (GET /lookup/person/:cedula): qué roles se pueden editar y a
// quién pertenece hoy en cada uno.
export function editableRolesOf(detail) {
  const roles = []
  if (detail?.coordinator) roles.push({ kind: 'coordinator', parentValue: detail.coordinator.group?.code ?? null })
  if (detail?.leader) roles.push({ kind: 'leader', parentValue: detail.leader.coordinator?.cedula ?? null })
  if (detail?.affiliate) roles.push({ kind: 'affiliate', parentValue: detail.affiliate.leader?.cedula ?? null })
  return roles
}

// Avisa a las pantallas abiertas (tablas de Organización) que algo cambió
// desde otro lado (ej. se editó desde la ficha), para que recarguen.
export const DATA_CHANGED_EVENT = 'eve:data-changed'
export function notifyDataChanged() {
  window.dispatchEvent(new Event(DATA_CHANGED_EVENT))
}
