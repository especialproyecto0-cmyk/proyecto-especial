import { BadRequestException } from '@nestjs/common';
import type { Campaign } from './campaign.entity.js';
import { WORDS_OFF, wordsForRole, type NeutralWords } from './neutral-words.js';

// Modo discreto (ver docs/adr/0011 y 0015): uno solo para toda la app, lo prende el
// Super Admin. Prendido, nadie (menos el Super Admin dentro de su panel) ve el nombre
// EVE: ve un nombre neutro, con un ícono sin letras, desde la entrada. La dirección
// neutra, una para toda la plataforma, la llevan los mensajes que se reparten.

export const DEFAULT_DISCREET_NAME = 'Registro';
export const DISCREET_NAME_MAX = 30;

// Letras, números, espacios y unos pocos signos: va en el título de la pestaña,
// en el nombre de la app instalada y en la entrada.
const NAME_PATTERN = /^[\p{L}\p{N} .,'&()-]+$/u;
const SAYS_EVE = /(^|[^\p{L}])eve([^\p{L}]|$)/iu;

// El nombre que escribió el Super Admin, limpio. Vacío = el de siempre (null).
export function cleanDiscreetName(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const name = String(value).replace(/\s+/g, ' ').trim();
  if (!name) return null;
  if (name.length > DISCREET_NAME_MAX) throw new BadRequestException(`El nombre puede tener hasta ${DISCREET_NAME_MAX} letras`);
  if (!NAME_PATTERN.test(name)) throw new BadRequestException('El nombre solo puede tener letras, números, espacios y . , \' & ( ) -');
  if (SAYS_EVE.test(name)) throw new BadRequestException('El nombre que ve la gente no puede decir EVE');
  return name;
}

const HOST_PATTERN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// La dirección neutra como la escriba el Super Admin («https://Registro.com/»):
// queda solo el dominio, en minúsculas. Vacío = ninguna (null).
export function cleanNeutralHost(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const host = String(value)
    .replace(/[​-‍⁠﻿]/g, '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '');
  if (!host) return null;
  if (!HOST_PATTERN.test(host)) throw new BadRequestException('Escribe solo el dominio, por ejemplo registro-ejemplo.com');
  return host;
}

// ¿Esta dirección (con o sin www.) es la neutra?
export function isNeutralHost(host: unknown, neutralHost: string | null): boolean {
  if (!neutralHost || typeof host !== 'string') return false;
  const h = host.trim().toLowerCase().replace(/:\d+$/, '');
  return h === neutralHost || h === `www.${neutralHost}`;
}

// El ícono que ve la gente (punto 63): uno de la galería o «propio», con su color y la versión de sus
// imágenes (va en sus direcciones). null = el de siempre (las rayas, en public/neutral).
export interface LookIcon {
  id: string;
  color: string | null;
  v: number;
}

// ---- Frase, color y fondo de la app con el modo discreto (punto 94, docs/adr/0023) ----

export const DISCREET_PHRASE_MAX = 40;
// Los colores y fondos que se pueden escoger (los tonos de cada uno están en frontend-eve/src/utils/look.js).
// null = el de siempre (el azul de EVE y el gris claro).
export const APP_COLORS = ['azul', 'verde', 'morado', 'naranja', 'vino', 'gris'] as const;
export const APP_BACKGROUNDS = ['gris', 'crema', 'verde', 'azul', 'lila', 'durazno'] as const;
// La frase de la entrada no puede decir nada de la campaña
const SAYS_CAMPAIGN = /l[ií]der|coordinador|campa[ñn]a|afiliad|\bvot(o|os|ar|aci[oó]n)\b|elecci[oó]n|elecciones|\bmesas?\b|candidat|pol[ií]tic/iu;

// La frase debajo del nombre en la entrada (opcional). Vacía = ninguna (null).
export function cleanDiscreetPhrase(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new BadRequestException('Escribe la frase');
  const phrase = value.replace(/\s+/g, ' ').trim();
  if (!phrase) return null;
  if (phrase.length > DISCREET_PHRASE_MAX) throw new BadRequestException(`La frase puede tener hasta ${DISCREET_PHRASE_MAX} letras`);
  if (!NAME_PATTERN.test(phrase)) throw new BadRequestException('La frase solo puede tener letras, números, espacios y . , \' & ( ) -');
  if (SAYS_EVE.test(phrase)) throw new BadRequestException('La frase que ve la gente no puede decir EVE');
  if (SAYS_CAMPAIGN.test(phrase)) throw new BadRequestException('La frase no puede decir nada de la campaña (líder, coordinador, votos…)');
  return phrase;
}

// El color o el fondo escogido: uno de la lista. El de siempre = null.
export function cleanAppColor(value: unknown): string | null {
  if (value === null || value === undefined || value === 'azul') return null;
  if (typeof value !== 'string' || !(APP_COLORS as readonly string[]).includes(value)) throw new BadRequestException('Escoge el color de la lista');
  return value;
}

export function cleanAppBackground(value: unknown): string | null {
  if (value === null || value === undefined || value === 'gris') return null;
  if (typeof value !== 'string' || !(APP_BACKGROUNDS as readonly string[]).includes(value)) throw new BadRequestException('Escoge el fondo de la lista');
  return value;
}

// Lo guardado → uno de la lista o null (lo que no sirva, el de siempre)
const storedFrom = (list: readonly string[], value: unknown) => (typeof value === 'string' && list.includes(value) ? value : null);
export const storedColor = (value: unknown) => storedFrom(APP_COLORS.slice(1), value);
export const storedBackground = (value: unknown) => storedFrom(APP_BACKGROUNDS.slice(1), value);

// El modo discreto de toda la app (ver docs/adr/0015), como lo tiene cada servidor en memoria
export interface PlatformLook {
  discreet: boolean;
  // null = «Registro»
  discreetName: string | null;
  neutralHost: string | null;
  // «Nada: solo el formulario para entrar» (punto 63)
  bare: boolean;
  icon: LookIcon | null;
  // La dirección pública del servidor cuando se guardó el ícono (para el aviso al celular)
  iconBase: string | null;
  // Con el modo prendido (punto 94): la frase de la entrada, el color y el fondo de la app (null = los de siempre)
  phrase: string | null;
  color: string | null;
  background: string | null;
  // Las palabras neutras para la gente de calle: van aparte del modo discreto (su propio interruptor)
  words: NeutralWords;
}

export const LOOK_OFF: PlatformLook = Object.freeze({
  discreet: false,
  discreetName: null,
  neutralHost: null,
  bare: false,
  icon: null,
  iconBase: null,
  phrase: null,
  color: null,
  background: null,
  words: WORDS_OFF,
});

// Lo que necesita la app de quien entra para verse discreta (va con su campaña). La
// dirección neutra solo va con el modo prendido: los mensajes que se reparten la llevan.
// role: el de quien entra, para las palabras neutras (solo los roles marcados las reciben).
export function userLook(look: Partial<PlatformLook> | undefined, role?: string) {
  const discreet = look?.discreet === true;
  return {
    discreet,
    discreetName: discreet ? look?.discreetName || DEFAULT_DISCREET_NAME : null,
    neutralHost: discreet ? (look?.neutralHost ?? null) : null,
    discreetBare: discreet && look?.bare === true,
    // La versión de las imágenes del ícono (null: el de siempre)
    discreetIcon: discreet && look?.icon ? look.icon.v : null,
    discreetPhrase: discreet && look?.bare !== true ? (look?.phrase ?? null) : null,
    discreetColor: discreet ? (look?.color ?? null) : null,
    discreetBackground: discreet ? (look?.background ?? null) : null,
    // Las palabras que ve esta persona (null = las de siempre) y si están prendidas
    neutralWords: wordsForRole(look?.words, role),
    neutralWordsOn: look?.words?.on === true,
    // Para la línea de Configuración del Admin: qué palabras ve la gente de calle y quiénes
    neutralWordsPlan: role === 'admin' && look?.words?.on === true ? { words: { ...look.words.choice }, roles: [...look.words.roles] } : null,
  };
}

// GET /look, antes de saber quién entra: neutra si el modo está prendido (con su nombre), o si
// se abrió desde la dirección neutra (sin nombre). No cuenta cuál es la dirección neutra.
export function lookAnswer(host: unknown, look: Partial<PlatformLook> | undefined) {
  const discreet = look?.discreet === true;
  return {
    neutral: discreet || isNeutralHost(host, look?.neutralHost ?? null),
    discreet,
    name: discreet ? look?.discreetName || DEFAULT_DISCREET_NAME : null,
    bare: discreet && look?.bare === true,
    icon: discreet && look?.icon ? look.icon.v : null,
    phrase: discreet && look?.bare !== true ? (look?.phrase ?? null) : null,
    color: discreet ? (look?.color ?? null) : null,
    background: discreet ? (look?.background ?? null) : null,
  };
}

// ---- El ícono (punto 63) ----

// Los de la galería (los mismos de frontend-eve/src/utils/neutralIcons.js) y el que sube el Super Admin
export const GALLERY_ICONS = ['rayas', 'calendario', 'nota', 'carpeta', 'chulito', 'estrella', 'hoja', 'ubicacion', 'mensaje', 'libro', 'reloj', 'puntos'];
export const OWN_ICON = 'propio';

// Cada imagen: su ancho y alto en píxeles y lo más que puede pesar
export const ICON_SIZES: Record<string, { px: number; maxBytes: number }> = {
  '64': { px: 64, maxBytes: 80_000 },
  '180': { px: 180, maxBytes: 300_000 },
  '192': { px: 192, maxBytes: 300_000 },
  '512': { px: 512, maxBytes: 1_200_000 },
  maskable: { px: 512, maxBytes: 1_200_000 },
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// ¿Es un PNG de px × px? (la firma y el encabezado IHDR, sin abrir la imagen)
export function isPngOfSize(buf: Buffer, px: number): boolean {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) return false;
  if (buf.toString('latin1', 12, 16) !== 'IHDR') return false;
  return buf.readUInt32BE(16) === px && buf.readUInt32BE(20) === px;
}

// Lo que manda la pantalla al guardar el ícono: cuál es, su color y sus imágenes (PNG en base64). Las
// imágenes las arma el navegador; aquí solo se revisa que sean PNG del tamaño justo y no muy pesadas.
export function cleanIconUpload(body: { id?: unknown; color?: unknown; images?: unknown }) {
  const id = typeof body?.id === 'string' ? body.id : '';
  if (id !== OWN_ICON && !GALLERY_ICONS.includes(id)) throw new BadRequestException('Escoge un ícono de la galería o sube el tuyo');
  let color: string | null = null;
  if (id !== OWN_ICON) {
    if (typeof body.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(body.color)) throw new BadRequestException('Escoge el color del ícono');
    color = body.color.toLowerCase();
  }
  const raw = body.images && typeof body.images === 'object' ? (body.images as Record<string, unknown>) : {};
  const images = new Map<string, Buffer>();
  for (const [size, rule] of Object.entries(ICON_SIZES)) {
    const value = raw[size];
    if (typeof value !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(value)) throw new BadRequestException('Faltan imágenes del ícono. Inténtalo de nuevo.');
    const buf = Buffer.from(value, 'base64');
    if (buf.length > rule.maxBytes) throw new BadRequestException('La imagen pesa demasiado. Prueba con otra más sencilla.');
    if (!isPngOfSize(buf, rule.px)) throw new BadRequestException('Las imágenes del ícono no salieron bien. Inténtalo de nuevo.');
    images.set(size, buf);
  }
  return { id, color, images };
}

// El archivo que se pide (/look/icon/192.png) → su tamaño, o null si no es uno de los nuestros
export function iconFileSize(file: unknown): string | null {
  const m = typeof file === 'string' ? /^([a-z0-9]+)\.png$/.exec(file) : null;
  return m && ICON_SIZES[m[1]] ? m[1] : null;
}

// La dirección pública del servidor, como llegó el pedido del Super Admin (para el aviso al celular,
// que necesita la imagen completa). null si no se entiende.
export function publicBase(proto: unknown, host: unknown): string | null {
  const p = typeof proto === 'string' ? proto.split(',')[0].trim().toLowerCase() : '';
  const h = typeof host === 'string' ? host.split(',')[0].trim().toLowerCase() : '';
  if (!['http', 'https'].includes(p) || !/^[a-z0-9.-]+(:\d{1,5})?$/.test(h)) return null;
  return `${p}://${h}`;
}

// Al pasar al modo de toda la app (ADR 0015), una sola vez: si alguna campaña estaba discreta, el
// modo queda prendido para todas (nadie que estaba tapado queda a la vista), con el primer nombre
// propio que tuviera alguna. Si ninguna lo estaba, queda apagado.
export function lookFromCampaigns(campaigns: Array<Pick<Campaign, 'discreet' | 'discreetName'>>): Pick<PlatformLook, 'discreet' | 'discreetName'> {
  const discreet = campaigns.filter((c) => c.discreet === true);
  if (discreet.length === 0) return { discreet: false, discreetName: null };
  return { discreet: true, discreetName: discreet.find((c) => c.discreetName)?.discreetName ?? null };
}

// El manifiesto de la app instalada con un nombre o un ícono propio (el de «Registro» con las rayas
// es un archivo fijo de las pantallas). origin = la dirección de las pantallas que lo pide, ya
// revisada (ver LookController). iconV: la versión del ícono propio; sus imágenes van al lado del
// manifiesto (/look/icon/…), con direcciones relativas a él.
export function discreetManifest(origin: string, name: string, iconV: number | null = null) {
  const icons =
    iconV === null
      ? [
          { src: `${origin}/neutral/icon-192.png`, sizes: '192x192', type: 'image/png' },
          { src: `${origin}/neutral/icon-512.png`, sizes: '512x512', type: 'image/png' },
          { src: `${origin}/neutral/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ]
      : [
          { src: `icon/192.png?v=${iconV}`, sizes: '192x192', type: 'image/png' },
          { src: `icon/512.png?v=${iconV}`, sizes: '512x512', type: 'image/png' },
          { src: `icon/maskable.png?v=${iconV}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ];
  return {
    name,
    short_name: name,
    lang: 'es-CO',
    id: `${origin}/`,
    start_url: `${origin}/`,
    scope: `${origin}/`,
    display: 'standalone',
    background_color: '#f5f5f7',
    theme_color: '#4a5d73',
    icons,
  };
}
