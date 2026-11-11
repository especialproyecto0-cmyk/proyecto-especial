import { BadRequestException } from '@nestjs/common';
import type { Campaign } from './campaign.entity.js';

// Modo discreto (ver docs/adr/0011): la gente de fuera de una campaña discreta
// (todos menos el Admin) no ve el nombre EVE. En vez de EVE ve un nombre
// neutro, con un ícono sin letras; y entra por una dirección neutra, una para
// toda la plataforma, que también llevan los mensajes que se reparten.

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

// Lo de la campaña que necesita la app para verse discreta. La dirección
// neutra solo va a las campañas discretas.
export function campaignLook(campaign: Pick<Campaign, 'discreet' | 'discreetName'> | undefined, neutralHost: string | null) {
  const discreet = campaign?.discreet === true;
  return {
    discreet,
    discreetName: discreet ? campaign?.discreetName || DEFAULT_DISCREET_NAME : null,
    neutralHost: discreet ? neutralHost : null,
  };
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
