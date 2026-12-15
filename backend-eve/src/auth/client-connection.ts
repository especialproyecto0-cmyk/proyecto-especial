import { BlockList, isIP } from 'net';
import { createHmac } from 'crypto';
import { jwtSecret } from './jwt-secret.js';

// Desde qué conexión de internet llega un intento de entrar, para el límite
// por conexión (ver LoginAttempts).
//
// En Railway nadie le habla directo al servidor: todo pasa por su borde
// (ej. «mia1»), que deja X-Forwarded-For = "…, la persona, el borde" y
// X-Real-IP = la persona. Comprobado en Railway (octubre 2026): la dirección
// del borde cambia según el servidor del borde por el que entre, y es la
// misma para todos los que entran por él; la de la persona cambia entre el
// celular con datos y el PC con wifi, y coincide con X-Real-IP.
//
// Así que la persona es la dirección de afuera justo antes del borde, si
// coincide con X-Real-IP. Lo de más a la izquierda lo pudo inventar
// cualquiera y no se mira.
//
// Si X-Real-IP no coincide (o no viene), antes el límite por conexión se
// apagaba: si Railway dejara pasar el X-Real-IP que manda quien pide,
// cualquiera lo apagaba inventándolo (hallazgo n.º 99). Ahora se cuenta la
// pareja borde y persona: si Railway deja pasar X-Real-IP, esa pareja la puso
// Railway y nadie la escoge; y si algún día Railway dejara de poner el borde,
// la pareja lleva la dirección de verdad de quien pide, así que nunca le
// cuenta los intentos a otro. Si la forma no cuadra (como en local, o alguien
// conectándose directo), no se sabe y el límite por conexión no actúa: nunca
// bloquea a nadie por equivocación.
//
// Si algún día se pone Cloudflare u otro intermediario delante del servidor,
// esto hay que revisarlo: la dirección de ese intermediario quedaría en el
// lugar de la persona.
//
// La IP no se guarda ni se escribe en los registros: queda una marca hecha
// con la clave del servidor, que no se puede convertir de vuelta en la IP.

export interface Connection {
  // Lo que se cuenta en login_attempts ("ip:…"); null si no se sabe
  key: string | null;
  // Los primeros 6 caracteres de la marca, para los registros
  mark: string;
  // Por dónde llegó, sin direcciones: "afuera › interna"
  route: string;
  // Para los registros mientras se comprueba en Railway: lo mismo con la
  // marca de cada dirección de afuera, y lo que dejaron los intermediarios
  // (ver signals). Nunca una IP.
  detail?: string;
}

interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

// Las de adentro: la red privada de Railway, la propia máquina y similares
const internal = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const)
  internal.addSubnet(net, bits, 'ipv4');
internal.addAddress('::', 'ipv6');
internal.addAddress('::1', 'ipv6');
internal.addSubnet('fc00::', 7, 'ipv6');
internal.addSubnet('fe80::', 10, 'ipv6');

interface Address {
  address: string;
  version: 4 | 6;
}

const isInternal = (ip: Address) =>
  internal.check(ip.address, `ipv${ip.version}`);

// "[::1]:443", "1.2.3.4:80", "::ffff:1.2.3.4" o "fe80::1%eth0" → la dirección sola
function parse(raw: string): Address | null {
  let s = raw.trim();
  const bracketed = /^\[(.+)\](?::\d+)?$/.exec(s);
  if (bracketed) s = bracketed[1];
  const v4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(s);
  if (v4WithPort) s = v4WithPort[1];
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(s);
  if (mapped) s = mapped[1];
  s = s.replace(/%.*$/, '');
  const version = isIP(s);
  return version === 4 || version === 6 ? { address: s, version } : null;
}

// Un celular con IPv6 recibe un bloque entero (/64) y puede cambiar de
// dirección dentro de él cuando quiera: se cuenta el bloque, no la dirección.
function block64(address: string): string {
  let a = address.toLowerCase();
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a);
  if (v4) {
    const [p0, p1, p2, p3] = v4.slice(1).map(Number);
    a = `${a.slice(0, v4.index)}${((p0 << 8) | p1).toString(16)}:${((p2 << 8) | p3).toString(16)}`;
  }
  const [head, tail] = a.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array<string>(8 - left.length - right.length).fill('0'),
          ...right,
        ];
  return `${groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(':')}::/64`;
}

function digestOf(ip: Address): string {
  return createHmac('sha256', jwtSecret())
    .update(`conexión:${ip.version === 6 ? block64(ip.address) : ip.address}`)
    .digest('hex');
}

function headerText(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value.join(',') : value;
}

// Lo que dejan los intermediarios (Railway, Cloudflare, Fastly…), para saber
// cuál de las direcciones es la de la persona. Las que traen una dirección
// van como marca; las de texto, limpias y cortas.
const ADDRESS_HEADERS = [
  'x-real-ip',
  'cf-connecting-ip',
  'true-client-ip',
  'fastly-client-ip',
];
const TEXT_HEADERS = ['x-railway-edge', 'via', 'cdn-loop'];
const PRESENCE_HEADERS = ['cf-ray', 'x-amz-cf-id', 'x-served-by', 'forwarded'];

// Cuántas direcciones de X-Forwarded-For se miran, desde la derecha: la
// persona, el borde y las de adentro caben de sobra. Antes se leía la lista
// entera, y una enorme ocupaba el servidor en cada intento de entrar, aun
// sin cuenta (hallazgo n.º 69).
export const FORWARDED_MAX = 10;
const FORWARDED_TEXT_MAX = 1_000;

function lastForwarded(text: string): string[] {
  const cut = text.length > FORWARDED_TEXT_MAX;
  const parts = (cut ? text.slice(-FORWARDED_TEXT_MAX) : text).split(',');
  if (cut) parts.shift(); // la primera quedó partida
  return parts.filter((s) => s.trim() !== '').slice(-FORWARDED_MAX);
}

// El primer valor de una cabecera, sin partir una lista enorme
function firstValue(value: string): string {
  const comma = value.indexOf(',');
  return (comma < 0 ? value : value.slice(0, comma)).slice(0, 100);
}

function signals(headers: RequestLike['headers']): string {
  const out: string[] = [];
  for (const name of ADDRESS_HEADERS) {
    const value = headerText(headers[name]);
    if (value === undefined) continue;
    const ip = parse(firstValue(value));
    out.push(
      `${name}=${!ip ? 'ilegible' : isInternal(ip) ? 'interna' : `«${digestOf(ip).slice(0, 6)}»`}`,
    );
  }
  for (const name of TEXT_HEADERS) {
    const value = headerText(headers[name]);
    if (value)
      out.push(`${name}=${value.replace(/[^\w ./()-]/g, '').slice(0, 60)}`);
  }
  const present = PRESENCE_HEADERS.filter((n) => headers[n] !== undefined);
  if (present.length) out.push(`con ${present.join(', ')}`);
  return out.join('; ') || 'ninguna';
}

export function clientConnection(req: RequestLike): Connection {
  const forwarded = lastForwarded(
    headerText(req.headers['x-forwarded-for']) ?? '',
  );
  const chain = [...forwarded, req.socket?.remoteAddress ?? ''].map(parse);
  const hop = (ip: Address | null, withMark: boolean) =>
    !ip
      ? 'ilegible'
      : isInternal(ip)
        ? 'interna'
        : withMark
          ? `afuera «${digestOf(ip).slice(0, 6)}»`
          : 'afuera';
  const route = chain.map((ip) => hop(ip, false)).join(' › ');
  const detail = `${chain.map((ip) => hop(ip, true)).join(' › ')}; señales: ${signals(req.headers)}`;

  // Desde la derecha: las internas (el proxy de adentro de Railway), el borde
  // y la persona
  let i = chain.length - 1;
  while (i >= 0 && chain[i] && isInternal(chain[i] as Address)) i--;
  const edge = chain[i];
  const person = chain[i - 1];
  if (
    i < chain.length - 1 &&
    edge &&
    person &&
    !isInternal(edge) &&
    !isInternal(person)
  ) {
    const digest = digestOf(person);
    const realIp = parse(
      firstValue(headerText(req.headers['x-real-ip']) ?? ''),
    );
    if (realIp && digestOf(realIp) === digest)
      return {
        key: `ip:${digest.slice(0, 32)}`,
        mark: digest.slice(0, 6),
        route,
        detail,
      };
    const pair = createHmac('sha256', jwtSecret())
      .update(`conexión-pareja:${digestOf(edge)}:${digest}`)
      .digest('hex');
    return {
      key: `ip:${pair.slice(0, 32)}`,
      mark: pair.slice(0, 6),
      route,
      detail: `${detail}; x-real-ip no coincide: cuenta la pareja borde y persona`,
    };
  }
  return { key: null, mark: '', route, detail };
}
