// Ayudas de las listas de Asignaciones (Pedagogía de Líderes y de Afiliados).

// ¿Algún texto contiene la búsqueda? (q ya viene en minúsculas)
export const matches = (q, ...texts) => texts.some((t) => (t ?? '').toLowerCase().includes(q))

// Orden por nombre en español, sin importar mayúsculas ni tildes.
export const byName = (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })
