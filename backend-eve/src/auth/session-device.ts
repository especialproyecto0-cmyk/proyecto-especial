// Qué equipo es, para la lista «Dónde tienes tu sesión abierta»: sale del
// navegador (User-Agent) al entrar. Solo lo que se le muestra a la persona
// (celular o computador, el sistema y el navegador); el texto completo y la IP
// no se guardan.

export type DeviceKind = 'phone' | 'tablet' | 'computer';

export interface DeviceDescription {
  device: DeviceKind;
  os: string | null;
  browser: string | null;
  app: boolean;
}

function osOf(ua: string): { os: string | null; device: DeviceKind } {
  if (/iPhone|iPod/.test(ua)) return { os: 'iPhone', device: 'phone' };
  if (/iPad/.test(ua)) return { os: 'iPad', device: 'tablet' };
  if (/Android/.test(ua)) return { os: 'Android', device: /Mobile/.test(ua) ? 'phone' : 'tablet' };
  if (/Windows/.test(ua)) return { os: 'Windows', device: 'computer' };
  if (/CrOS/.test(ua)) return { os: 'ChromeOS', device: 'computer' };
  if (/Macintosh|Mac OS X/.test(ua)) return { os: 'macOS', device: 'computer' };
  if (/Linux/.test(ua)) return { os: 'Linux', device: 'computer' };
  return { os: null, device: /Mobile/.test(ua) ? 'phone' : 'computer' };
}

// El orden importa: Edge, Opera y Samsung también dicen «Chrome» y «Safari»
function browserOf(ua: string): string | null {
  if (/EdgA?\/|EdgiOS\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/SamsungBrowser\//.test(ua)) return 'Samsung Internet';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox';
  if (/CriOS\/|Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return null;
}

export function describeDevice(userAgent: unknown, app: unknown = false): DeviceDescription {
  const ua = typeof userAgent === 'string' ? userAgent.slice(0, 1000) : '';
  return { ...osOf(ua), browser: browserOf(ua), app: app === true };
}
