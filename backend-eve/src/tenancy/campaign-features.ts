import type { CampaignType } from './campaign.entity.js';
import { trimTrailingSlashes } from '../shared/trailing-slash.js';

// Qué puede usar cada tipo de campaña, decidido EN EL SERVIDOR (esconder el
// menú no basta: alguien podría llamar la API directo).
//
// Concejal: todo, como EVE de siempre.
// Edil: una LISTA BLANCA — solo cargar su información (organización, cargas,
// exportes) y ver lo relacionado con el censo (informes, gráficas, mapa por
// prioridad, buscar y cumpleaños), más los borrados de Configuración, y la
// foto de cada persona (la ficha, Manual y Cargas › Fotos de personas; al
// integrar la campaña, pasa con la persona). Nada de la foto del volante
// (Revisión de fotos), credenciales, pedagogía, llamadas, transporte, censo
// (lo maneja el Super Admin) ni comparar bases. Cualquier ruta nueva que se agregue queda
// cerrada para el Edil hasta que se ponga aquí a propósito.
const SEG = '[^/]+';
const EDIL_ROUTES: Array<[string, RegExp]> = [
  ['GET', /^\/$/],

  // Organización (y lo que leen Informes, Gráficas, Exportes y la ficha)
  ['GET', new RegExp(`^/affiliates(/page|/counts-by-leader|/report-data|/claims(/by-(leader|coordinator)/${SEG})?|/by-leader/${SEG})?$`)],
  ['POST', /^\/affiliates(\/bulk-upload)?$/],
  ['PATCH', new RegExp(`^/affiliates/${SEG}$`)],
  ['DELETE', new RegExp(`^/affiliates/(?!photo-reviews$)${SEG}$`)],
  ['GET', new RegExp(`^/leaders(/by-coordinator/${SEG})?$`)],
  ['POST', /^\/leaders(\/bulk-upload)?$/],
  ['PATCH', new RegExp(`^/leaders/${SEG}$`)],
  ['DELETE', new RegExp(`^/leaders/${SEG}$`)],
  ['GET', /^\/coordinators$/],
  ['POST', /^\/coordinators(\/bulk-upload)?$/],
  ['PATCH', new RegExp(`^/coordinators/${SEG}$`)],
  ['DELETE', new RegExp(`^/coordinators/${SEG}$`)],
  ['GET', new RegExp(`^/groups(/${SEG})?$`)],
  ['POST', /^\/groups$/],
  ['PATCH', new RegExp(`^/groups/${SEG}$`)],
  ['DELETE', new RegExp(`^/groups/${SEG}$`)],

  // Buscar, cumpleaños, ficha e Inicio
  ['GET', new RegExp(`^/lookup/(search|summary|person/${SEG})$`)],

  // La foto de la persona (una por cédula): la ficha, Manual (uno por uno) y
  // Cargas › Fotos de personas. Cada ruta revisa el rol (PersonPhotoController).
  ['GET', new RegExp(`^/person-photos/(recent|leaders-of/${SEG}|${SEG}(/image|/ticket)?)$`)],
  ['POST', new RegExp(`^/person-photos/(bulk/(check|tickets|save)|batch/images|${SEG})$`)],
  ['DELETE', new RegExp(`^/person-photos/${SEG}$`)],

  // «Verificación»: lo que pasó con su gente mientras otra campaña la verifica
  // antes de integrarla (resumen, por corregir, no entraron, entraron, Excel;
  // ver campaign-verify/verify-origin.service.ts). Verificar otras campañas
  // (como destino) no: sus digitadores no tienen /campaign-verify.
  ['GET', /^\/verify-returns(\/(list|summary|rejected|integrated|export\.xlsx))?$/],
  ['POST', new RegExp(`^/verify-returns/${SEG}/(correct|remove|review)$`)],

  // Mapa de planeación (solo la vista de prioridad — los colores por fotos
  // salen de los mismos datos, pero el Edil no tiene fotos que mostrar)
  ['GET', new RegExp(`^/map/(voting-places(/empty|/${SEG}/affiliates)?|unlocated/${SEG}|export\\.xlsx)$`)],
  ['PATCH', new RegExp(`^/map/voting-places/${SEG}/covered$`)],
  // «Cubierto» de a varios y la nota del puesto (punto 55)
  ['POST', /^\/map\/voting-places\/covered$/],
  ['PUT', new RegExp(`^/map/voting-places/${SEG}/note$`)],

  // Configuración: solo leer los interruptores (los usa el panel) y borrar
  ['GET', /^\/system\/settings$/],
  ['GET', new RegExp(`^/system/wipe-(coordinator|leader)/${SEG}/preview$`)],
  ['POST', /^\/system\/wipe-(affiliates|leaders)-by-cedulas\/preview$/],
  ['DELETE', new RegExp(`^/system/(wipe-all|wipe-(coordinator|leader)/${SEG}|wipe-(affiliates|leaders)-by-cedulas)$`)],

  // Formatos guardados de Informes (el orden y el papel de un informe)
  ['GET', /^\/report-formats$/],
  ['POST', /^\/report-formats$/],
  ['DELETE', new RegExp(`^/report-formats/${SEG}$`)],

  // "En línea" del propio usuario
  ['PATCH', /^\/users\/heartbeat$/],

  // Cómo debe verse la app (modo discreto de toda la app, ADR 0015): la app lo pregunta cada vez
  // que abre, también con la sesión abierta. Solo lee; no tiene nada de la campaña.
  ['GET', /^\/look(\/manifest\.webmanifest|\/icon\/[a-z0-9]+\.png)?$/],

  // Dónde tiene abierta su sesión el admin (abajo en el menú) y «Cerrar
  // sesión», que la saca de esa lista (ver auth/login-sessions.service.ts)
  ['GET', /^\/auth\/sessions$/],
  ['POST', new RegExp(`^/auth/(logout|sessions/close-others|sessions/${SEG}/close)$`)],

  // «Seguridad de tu cuenta»: la verificación en dos pasos del Admin (punto 48), que también sirve en una Edil
  ['GET', /^\/auth\/two-factor$/],
  ['POST', /^\/auth\/two-factor\/(phone|phone\/confirm|recovery-codes)$/],

  // Digitadores: el Admin maneja su equipo (menú Digitadores) y el
  // Digitador digita lo suyo — cada ruta revisa el rol (DigitizersModule)
  ['GET', /^\/digitizers?(\/.*)?$/],
  ['POST', /^\/digitizers?(\/.*)?$/],
  ['PATCH', /^\/digitizers?(\/.*)?$/],
  ['DELETE', /^\/digitizers?(\/.*)?$/],

  // La lista de barrios, para escoger al digitar (la maneja el Super Admin)
  ['GET', /^\/neighborhoods$/],

  // Para escoger la ciudad: el municipio de la campaña y las que agregó el Super Admin
  ['GET', /^\/system\/cities$/],

  // El rastro de los afiliados eliminados (ADR 0008): una Edil también elimina afiliados (ficha, lista)
  // y tiene digitadores; Validación › Eliminados (punto 77: la lista, su Excel, eliminar otra vez a
  // varios) y la línea de la ficha
  ['GET', new RegExp(`^/affiliate-removals/(count|list|export\\.xlsx|person/${SEG})$`)],
  ['POST', new RegExp(`^/affiliate-removals/(returns/${SEG}/(keep|remove)|remove-again)$`)],

  // El historial de lo delicado (ADR 0012): una Edil también descarga y borra. La vista previa
  // avisa de cada descarga, y el Admin ve el historial y el aviso de descargas grandes.
  ['GET', /^\/history(\/(alerts|export\.xlsx))?$/],
  ['POST', /^\/history\/(exports|alerts\/seen)$/],
];

export function isRouteAllowedForCampaign(type: CampaignType, method: string, path: string): boolean {
  if (type !== 'edil') return true;
  let m = method.toUpperCase();
  if (m === 'OPTIONS') return true; // preflight de CORS: no ejecuta nada
  if (m === 'HEAD') m = 'GET'; // Express responde HEAD con la ruta GET
  // Express busca las rutas sin distinguir mayúsculas: la lista blanca las lee igual (todas van en minúscula), o una
  // exclusión como la de «photo-reviews» se saltaba escribiéndola con otras mayúsculas (hallazgo n.º 118)
  // Las barras del final se quitan recorriendo el camino una vez: la expresión de antes tardaba con el cuadrado del largo
  // con muchas barras seguidas (hallazgo n.º 174)
  const clean = (path.length > 1 ? trimTrailingSlashes(path) : path).toLowerCase();
  return EDIL_ROUTES.some(([routeMethod, pattern]) => routeMethod === m && pattern.test(clean));
}
