// Catálogo de Informes: categorías y cada informe con su nombre, descripción
// y palabra en la URL (#/informes?informe=cruces). Sin componentes — los pinta
// ReportsPanel — para poder probar el asistente "¿Qué informe necesito?"
// (ver reportGuide.js) contra los informes que de verdad existen.
//
// Reorganizado con la misma lógica que usa Elector para sus 84 informes: agrupar
// por QUÉ TIPO de informe es (totales agregados, listado persona por persona,
// catálogo simple, o algo para corregir datos) en vez de por en qué pantalla
// vieja vivía. Cada informe trae una descripción de una línea — se busca por
// nombre Y por esa descripción, para encontrar el informe sin saber su nombre exacto.
export const REPORT_CATALOG = [
  {
    id: 'totals',
    label: 'Totales y Consolidados',
    hint: 'Cifras agregadas — cuántos, no quiénes',
    accent: 'purple',
    reports: [
      {
        id: 'campaignSummary',
        slug: 'totales-campana',
        label: 'Totales de la Campaña',
        description: 'Cifras puntuales de toda la operación: válidos en censo, cruces entre líderes, dentro/fuera de Atlántico, en Barranquilla y por localidad — de la campaña completa o con un renglón por coordinador o por líder. Filtrable por Grupo.',
      },
      {
        id: 'consolidated',
        slug: 'consolidado',
        label: 'Consolidado',
        description:
          'Totales agrupados como los necesites: por coordinador, líder, zona, localidad, puesto o mesa — hasta 3 niveles, con subtotales. Los consolidados de Elector en una sola pantalla.',
      },
      {
        id: 'summary',
        slug: 'resumen-general',
        label: 'Resumen General',
        description: 'Cada Coordinador con sus Líderes y afiliados, y cuántos coinciden en el censo.',
      },
      {
        id: 'coordinatorTotals',
        slug: 'totales-por-coordinador',
        label: 'Totales por Coordinador',
        description: 'Un Coordinador por fila con su total de afiliados — filtra primero y después exporta.',
      },
      {
        id: 'coordinators',
        slug: 'por-coordinador',
        label: 'Por Coordinador',
        description: 'Sus Líderes y cuántos afiliados tiene cada uno, con el desglose de verificación.',
      },
      {
        id: 'fullCoordinator',
        slug: 'general-por-coordinador',
        label: 'Informe General por Coordinador',
        description: 'Resumen, censo, localidad, puesto, no encontrados y cruces de uno o varios coordinadores en un solo archivo.',
      },
      {
        id: 'distribution',
        slug: 'distribucion-por-puesto',
        label: 'Distribución por Puesto',
        description: 'Cuántos afiliados hay en cada puesto de votación, municipio, zona o localidad.',
      },
      {
        id: 'locality',
        slug: 'coordinador-por-localidad',
        label: 'Coordinador por Localidad',
        description: 'Los afiliados de cada Coordinador, agrupados por localidad de votación.',
      },
      {
        id: 'byCoordinatorVoting',
        slug: 'donde-vota', // la palabra de la URL se deja igual, para que no se rompan enlaces guardados
        label: 'Puestos de votación por Coordinador',
        description: 'Cómo se distribuyen los afiliados de cada Coordinador por puesto de votación.',
      },
    ],
  },
  {
    id: 'detailed',
    label: 'Listados Detallados',
    hint: 'Persona por persona',
    accent: 'purple',
    reports: [
      {
        id: 'affiliates',
        slug: 'general-de-afiliados',
        label: 'General de Afiliados',
        description: 'La cadena completa Coordinador → Líder → Afiliado, con todos sus datos y estado de verificación.',
      },
      {
        id: 'leaders',
        slug: 'por-lider',
        label: 'Por Líder',
        description: 'Lista completa de afiliados de cada líder, con su estado de verificación.',
      },
      {
        id: 'detailedRoster',
        slug: 'planillas',
        label: 'Detallado de Planillas',
        description: 'Un afiliado por fila con todo su dato de censo (puesto, mesa, localidad). Filtra por Coordinador, Líder, Departamento y Municipio — sale una hoja por Líder, lista para imprimir.',
      },
      {
        id: 'personSheets',
        slug: 'fichas',
        label: 'Fichas para imprimir',
        description:
          'La ficha de cada persona, una por hoja, en un solo PDF: los coordinadores, los líderes de un coordinador o los afiliados de un líder. Escoges qué sale (foto, datos, dónde vota, sus listas).',
      },
    ],
  },
  {
    id: 'master',
    label: 'Listados Maestros',
    hint: 'Catálogos simples',
    accent: 'purple',
    reports: [
      {
        id: 'directory',
        slug: 'directorio',
        label: 'Directorio de Coordinadores y Líderes',
        description: 'La lista de coordinadores o de líderes con cédula, teléfono, grupo y cuánta gente tiene cada uno — ordénala de la A a la Z, por cédula o por cantidad.',
      },
      {
        id: 'birthdays',
        slug: 'cumpleanos-y-edades',
        label: 'Cumpleaños y Edades',
        description:
          'Quién cumple hoy, esta semana o en el mes que elijas, y cuántos hay de cada edad (con mujeres y hombres). Para coordinadores, líderes o afiliados.',
      },
      {
        id: 'credentials',
        slug: 'credenciales',
        label: 'Credenciales',
        description: 'Quién tiene acceso hoy al sistema y con qué rol (sin contraseñas).',
      },
    ],
  },
  {
    id: 'quality',
    label: 'Calidad de Datos',
    hint: 'Para corregir problemas, no para reportar avance',
    accent: 'red',
    reports: [
      {
        id: 'claims',
        slug: 'cruces',
        label: 'Cruces',
        description: 'Cédulas que más de un líder intentó subir: quién se la quedó y quién no.',
      },
      {
        id: 'notfound',
        slug: 'no-encontrados',
        label: 'No encontrados en censo',
        description: 'Afiliados cuya cédula no cruzó contra el censo — puede ser un error de digitación.',
      },
    ],
  },
]
