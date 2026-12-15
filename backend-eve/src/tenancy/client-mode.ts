import { trimTrailingSlashes } from '../shared/trailing-slash.js';

// Las instalaciones que se venden (CLIENT_MODE=true en Railway, ver system.service.ts): las herramientas que son solo
// del dueño se esconden en la pantalla del Admin del cliente. Hallazgo n.º 90: el servidor se las seguía dando si las
// pedía directo. Ahora también se cierran aquí, para las cuentas de la campaña; el Super Admin dando soporte sí entra.
// Solo las rutas que usan esas herramientas y ninguna pantalla que el cliente sí ve (revisado en frontend-eve/src).
export const clientMode = () => process.env.CLIENT_MODE === 'true';

export const CLIENT_MODE_DENIED = 'Esto lo maneja quien te instaló EVE.';

const OWNER_ONLY: Array<[string, RegExp]> = [
  // Credenciales (la lista de cuentas y crear las de una persona se usan también en Informes y en otras pantallas)
  [
    'POST',
    /^\/users\/(bulk-reset-password|delete-all-access|reactivate|suspend|unlock-login|staff\/bulk-generate)$/,
  ],
  ['DELETE', /^\/users\/by-cedula\/[^/]+$/],
  ['PATCH', /^\/users\/by-cedula\/[^/]+\/reset-password$/],
  ['POST', /^\/users\/removed\/[^/]+\/recover$/],
  // Revisión de fotos (del Admin; el revisor la sigue usando)
  ['GET', /^\/affiliates\/(review-summary|for-review\/by-leader\/[^/]+)$/],
  ['PATCH', /^\/affiliates\/[^/]+\/review$/],
  // Censo electoral
  ['*', /^\/census(\/|$)/],
  // Transporte › Distancia al puesto y Puestos de votación (lo que busca en Google)
  ['*', /^\/transport\/walk(\/|$)/],
];

// Los interruptores de Configuración que se esconden (lo que ven los líderes)
export const CLIENT_MODE_SETTINGS = [
  'hideNotFoundFromLeaders',
  'leadersOnlyNameAndCedula',
  'leadersMunicipality',
] as const;

// Solo para el Admin: es a quien se le esconden (el revisor sigue con su revisión de fotos, y el Visor con lo que ve)
export function ownerOnlyInClientMode(
  method: string,
  path: string,
  role?: string,
): boolean {
  if (role !== 'admin') return false;
  const m = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  const clean = (
    path.length > 1 ? trimTrailingSlashes(path.split('?')[0]) : path
  ).toLowerCase();
  return OWNER_ONLY.some(
    ([allowed, re]) => (allowed === '*' || allowed === m) && re.test(clean),
  );
}
