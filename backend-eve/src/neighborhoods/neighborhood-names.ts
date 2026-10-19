// Barrios: cómo se escribe y se compara un nombre (sin la base; ver
// neighborhoods.service.ts). Se guardan en mayúscula y sin tildes (la Ñ se
// queda); para compararlos, además, sin signos ni espacios de más y con la Ñ
// como N. La misma comparación existe en SQL (neighborhoodKeySql) y en la
// pantalla (frontend-eve/src/utils/neighborhoods.js): tienen que dar igual.

// Cada vocal con tilde (o diéresis) y la suya sin tilde, en el mismo orden
const ACCENTED = 'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛ';
const PLAIN = 'AAAAEEEEIIIIOOOOUUUU';

export const NEIGHBORHOOD_MAX = 80;

// "  el  Hipódromo " → "EL HIPODROMO"; vacío → undefined
export function neighborhoodName(
  text: string | number | null | undefined,
): string | undefined {
  if (text === null || text === undefined) return undefined;
  const name = String(text)
    .toUpperCase()
    .replace(/[ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛ]/g, (c) => PLAIN[ACCENTED.indexOf(c)])
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NEIGHBORHOOD_MAX)
    .trim();
  return name || undefined;
}

// Para comparar: "EL HIPÓDROMO." y "el  hipodromo" son el mismo barrio.
// Sin letras ni números (ej. "-", "...") no es un barrio: ''.
export function neighborhoodKey(
  text: string | number | null | undefined,
): string {
  const name = neighborhoodName(text);
  if (!name) return '';
  return name
    .replace(/Ñ/g, 'N')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

// La misma llave, en SQL, sobre una columna (ej. persons.neighborhood)
export const neighborhoodKeySql = (column: string) =>
  `btrim(regexp_replace(translate(upper(translate(${column}, 'áàäâéèëêíìïîóòöôúùüûñ', 'aaaaeeeeiiiioooouuuun')), 'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑ', 'AAAAEEEEIIIIOOOOUUUUN'), '[^A-Z0-9]+', ' ', 'g'))`;

// La lista con la que arranca la plataforma (Barranquilla y Soledad, la
// mayoría de la gente). Después la maneja el Super Admin (Super Admin › Barrios).
export const INITIAL_NEIGHBORHOODS = [
  'MIRAMAR',
  'ALTO PRADO',
  'EL POBLADO',
  'EL GOLF',
  'SAN VICENTE',
  'RIOMAR',
  'VILLA DEL ESTE',
  'VILLA SANTOS',
  'SOLAIRE NORTE',
  'ANDALUCIA',
  'BUENAVISTA',
  'ALTOS DE RIOMAR',
  'ALTOS DEL LIMON',
  'PARAISO',
  'VILLA CAROLINA',
  'LAS FLORES',
  'LOS OLIVOS II',
  'INDUSTRIAL VIA 40',
  'PALMAS DEL RIO',
  'EL CASTILLO',
  'LAS PALMERAS',
  'EL GOLFO',
  'LOS ANGELES I',
  'LOS ANGELES II',
  'LOS ANGELES III',
  'EL RUBI',
  'EL EDEN I',
  'EL EDEN 2000',
  'SAN MARINO',
  'LA CUMBRE',
  'UNIVERSAL',
  'JOSE ANTONIO GALAN',
  'PASADENA',
  'CORREGIMIENTO LA PLAYA',
  'CORREGIMIENTO JUAN MINA',
  'VILLA SEVILLA',
  'PASEO DE LA CASTELLANA',
  'CUCHILLA DE VILLATE',
  'VILLAS DE SAN PABLO',
  'LA FLORIDA',
  'LAS TERRAZAS',
  'LAS COLINAS',
  'LOS JOBOS',
  'CIUDAD JARDIN',
  'SIMON BOLIVAR',
  'BUENA ESPERANZA',
  'EL VALLE',
  'VILLATE',
  'LA CONCEPCION',
  'SAN FRANCISCO',
  'BELLAVISTA',
  'LOS GIRASOLES',
  'LAS CAYENAS',
  'CIUDADELA 20 DE JULIO',
  '13 DE MAYO',
  '16 DE JULIO',
  '20 DE JULIO',
  '7 DE AGOSTO',
  '12 DE OCTUBRE',
  'ALTOS DE SEVILLA',
  'BELLA MURILLO',
  'BONANZA',
  'CABRERA',
  'CENTENARIO',
  'CENTRO',
  'CIUDAD BOLIVAR',
  'CIUDAD CAMELOT',
  'CIUDAD PARAISO',
  'EL HIPODROMO',
  'EL PARQUE',
  'EL PASITO',
  'EL RIO',
  'EL TRIUNFO',
  'EL TUCAN',
  'FERROCARRIL',
  'JUAN DOMINGUEZ ROMERO',
  'LA ALIANZA',
  'LA ARBOLEDA',
  'LA CENTRAL',
  'LA ESPERANZA',
  'LA FARRUCA',
  'LAS GAVIOTAS',
  'LAS MARGARITAS',
  'LAS MORAS',
  'LAS NUBES',
  'LAS TRINITARIAS',
  'LOS ALMENDROS',
  'LOS ARRAYANES',
  'LOS BALCANES',
  'LOS CEDROS',
  'LOS CUSULES',
  'LOS LAURELES',
  'LOS LOTEROS',
  'NUEVO TRIUNFO',
  'ORIENTAL',
  'PORTAL DE LAS MORAS',
  'PORVENIR',
  'PRADO SOLEDAD',
  'PRIMERO DE MAYO',
  'PUERTA DE ORO',
  'PUMAREJO',
  'RENACER',
  'SAL SI PUEDES',
  'SALAMANCA',
  'SALCEDO',
  'SAN ANTONIO',
  'VILLA ANGELITA',
  'VILLA DEL CARMEN',
  'VILLA DEL REY',
  'VILLA ESTADIO',
  'VILLA ESTEFANNY',
  'VILLA EXITO',
  'VILLA GLADYS',
  'VILLA KARLA',
  'VILLA KATANGA',
  'VILLA MARIA',
  'VILLA MERLY',
  'VILLA MONACO',
  'VILLA SEVERA',
  'VILLA VALENTINA',
  'VILLA VIOLA',
];
