import { BadRequestException } from '@nestjs/common';
import type { Campaign } from './campaign.entity.js';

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

// El modo discreto de toda la app (ver docs/adr/0015), como lo tiene cada servidor en memoria
export interface PlatformLook {
  discreet: boolean;
  // null = «Registro»
  discreetName: string | null;
  neutralHost: string | null;
}

export const LOOK_OFF: PlatformLook = Object.freeze({ discreet: false, discreetName: null, neutralHost: null });

// Lo que necesita la app de quien entra para verse discreta (va con su campaña). La
// dirección neutra solo va con el modo prendido: los mensajes que se reparten la llevan.
export function userLook(look: PlatformLook | undefined) {
  const discreet = look?.discreet === true;
  return {
    discreet,
    discreetName: discreet ? look?.discreetName || DEFAULT_DISCREET_NAME : null,
    neutralHost: discreet ? (look?.neutralHost ?? null) : null,
  };
}

// GET /look, antes de saber quién entra: neutra si el modo está prendido (con su nombre), o si
// se abrió desde la dirección neutra (sin nombre). No cuenta cuál es la dirección neutra.
export function lookAnswer(host: unknown, look: PlatformLook | undefined) {
  const discreet = look?.discreet === true;
  return {
    neutral: discreet || isNeutralHost(host, look?.neutralHost ?? null),
    discreet,
    name: discreet ? look?.discreetName || DEFAULT_DISCREET_NAME : null,
  };
}

// Al pasar al modo de toda la app (ADR 0015), una sola vez: si alguna campaña estaba discreta, el
// modo queda prendido para todas (nadie que estaba tapado queda a la vista), con el primer nombre
// propio que tuviera alguna. Si ninguna lo estaba, queda apagado.
export function lookFromCampaigns(campaigns: Array<Pick<Campaign, 'discreet' | 'discreetName'>>): Pick<PlatformLook, 'discreet' | 'discreetName'> {
  const discreet = campaigns.filter((c) => c.discreet === true);
  if (discreet.length === 0) return { discreet: false, discreetName: null };
  return { discreet: true, discreetName: discreet.find((c) => c.discreetName)?.discreetName ?? null };
}

// El manifiesto de la app instalada con un nombre propio (el de «Registro» es
// un archivo fijo de las pantallas). origin = la dirección de las pantallas que
// lo pide, ya revisada (ver LookController).
export function discreetManifest(origin: string, name: string) {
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
    icons: [
      { src: `${origin}/neutral/icon-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${origin}/neutral/icon-512.png`, sizes: '512x512', type: 'image/png' },
      { src: `${origin}/neutral/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
