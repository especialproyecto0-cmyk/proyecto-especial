/// <reference types="vite/client" />
import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { RequestMethod } from '@nestjs/common';
import {
  PATH_METADATA,
  METHOD_METADATA,
  GUARDS_METADATA,
} from '@nestjs/common/constants.js';
import { isRouteAllowedForCampaign } from '../tenancy/campaign-features.js';

// QA de seguridad del servidor, sin base de datos: lee de cada controlador
// sus rutas, sus guardias y su @Roles(...) — lo mismo que usa Nest al
// atender — y revisa las reglas que protegen los datos:
// - toda ruta pide sesión (salvo entrar) y revisa el rol;
// - toda ruta dice qué roles la usan (sin @Roles, cualquier usuario con
//   sesión entra: un Llamador o un Revisor verían lo que no les toca);
// - los roles escritos existen (un error de dedo deja a alguien por fuera);
// - la lista de lo que puede usar una campaña Edil apunta a rutas reales;
// - y la matriz completa ruta × roles queda en un archivo: cualquier cambio de
//   permisos hace fallar esta prueba hasta que alguien lo revisa a propósito
//   (`npx vitest run -u src/qa` para aceptarlo).

const ROLES = [
  'admin',
  'coordinator',
  'leader',
  'reviewer',
  'pedagogo',
  'pedagogo_afiliados',
  'supervisor',
  'viewer',
  'llamador',
  'digitador',
  'ayudante',
  'visor_aux',
  'encargado_punto',
  'superadmin',
];

// Rutas abiertas a propósito
// Entrar: la contraseña y, para el Super Admin, el código de la verificación en
// dos pasos (con el pase corto que responde la contraseña, ver two-factor.service.ts)
const PUBLIC = [
  'POST /auth/login',
  'POST /auth/login/code',
  'POST /auth/login/setup',
  'POST /auth/login/setup/confirm',
  'GET /',
  // Modo discreto (ver docs/adr/0011): la entrada pregunta si se abrió desde la
  // dirección neutra (solo sí o no) y el navegador pide el manifiesto de la app
  // instalada con el nombre propio. Nada de una campaña ni de una persona.
  'GET /look',
  'GET /look/manifest.webmanifest',
  // Las imágenes del ícono que escogió el Super Admin (punto 63): la pestaña y la app instalada las piden sin sesión
  'GET /look/icon/:file',
];
// Con sesión pero para cualquier rol, a propósito. Salir: cierra la sesión de
// este equipo en la lista de sesiones abiertas (ver LoginSessions); también la
// del Super Admin, que no entra a rutas sin @Roles('superadmin').
const ANY_ROLE = ['POST /auth/switch-role', 'POST /auth/logout'];

interface Route {
  method: string;
  path: string;
  guards: string[];
  roles: string[] | null;
  handler: string;
}

const controllers = import.meta.glob('../**/*.controller.ts', {
  eager: true,
}) as Record<string, Record<string, unknown>>;

function joinPath(...parts: Array<string | undefined>): string {
  const p = parts
    .filter((x) => x !== undefined && x !== '' && x !== '/')
    .join('/')
    .replace(/\/+/g, '/');
  return '/' + p.replace(/^\//, '');
}

function inventory(): Route[] {
  const routes: Route[] = [];
  for (const mod of Object.values(controllers)) {
    for (const value of Object.values(mod)) {
      if (typeof value !== 'function') continue;
      const controller = value as {
        name: string;
        prototype: Record<string, unknown>;
      };
      const base = Reflect.getMetadata(PATH_METADATA, controller) as
        string | undefined;
      if (base === undefined) continue;
      const classGuards = (Reflect.getMetadata(GUARDS_METADATA, controller) ??
        []) as Array<{ name: string }>;
      const classRoles = Reflect.getMetadata('roles', controller) as
        string[] | undefined;
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const fn = controller.prototype[name];
        if (typeof fn !== 'function') continue;
        const path = Reflect.getMetadata(PATH_METADATA, fn) as
          string | undefined;
        const method = Reflect.getMetadata(METHOD_METADATA, fn) as
          RequestMethod | undefined;
        if (path === undefined || method === undefined) continue;
        const guards = [
          ...classGuards,
          ...((Reflect.getMetadata(GUARDS_METADATA, fn) ?? []) as Array<{
            name: string;
          }>),
        ].map((g) => g.name);
        const roles =
          (Reflect.getMetadata('roles', fn) as string[] | undefined) ??
          classRoles ??
          null;
        routes.push({
          method: RequestMethod[method],
          path: joinPath(base, path),
          guards,
          roles,
          handler: `${controller.name}.${name}`,
        });
      }
    }
  }
  return routes.sort(
    (a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
  );
}

const routes = inventory();
const key = (r: Route) => `${r.method} ${r.path}`;

describe('QA · seguridad de las rutas del servidor', () => {
  it('encuentra todas las rutas de todos los controladores', () => {
    expect(Object.keys(controllers).length).toBeGreaterThanOrEqual(18);
    expect(routes.length).toBeGreaterThan(150);
    // Dos rutas con el mismo método y camino: una taparía a la otra
    const seen = new Set<string>();
    const dup = routes
      .map(key)
      .filter((k) => (seen.has(k) ? true : (seen.add(k), false)));
    expect(dup).toEqual([]);
  });

  it('toda ruta pide sesión (salvo entrar)', () => {
    const open = routes
      .filter(
        (r) => !PUBLIC.includes(key(r)) && !r.guards.includes('JwtAuthGuard'),
      )
      .map(key);
    expect(open).toEqual([]);
  });

  it('toda ruta revisa el rol del usuario', () => {
    const unchecked = routes
      .filter(
        (r) =>
          !PUBLIC.includes(key(r)) &&
          !ANY_ROLE.includes(key(r)) &&
          !r.guards.includes('RolesGuard'),
      )
      .map(key);
    expect(unchecked).toEqual([]);
  });

  it('toda ruta dice qué roles la usan', () => {
    const anyRole = routes
      .filter(
        (r) =>
          !PUBLIC.includes(key(r)) && !ANY_ROLE.includes(key(r)) && !r.roles,
      )
      .map(key);
    expect(anyRole).toEqual([]);
  });

  it('los roles escritos en @Roles existen', () => {
    const typos = routes.flatMap((r) =>
      (r.roles ?? [])
        .filter((role) => !ROLES.includes(role))
        .map((role) => `${key(r)} → ${role}`),
    );
    expect(typos).toEqual([]);
  });

  it('el Super Admin solo entra a rutas hechas para él, y esas son solo suyas', () => {
    const shared = routes
      .filter(
        (r) =>
          r.roles?.includes('superadmin') &&
          r.roles.some((role) => role !== 'superadmin' && role !== 'admin'),
      )
      .map(key);
    expect(shared).toEqual([]);
  });

  it('lo que puede usar una campaña Edil apunta a rutas que existen', () => {
    // Cada ruta real permitida para Edil, con un valor de ejemplo en los parámetros
    const sample = (path: string) => path.replace(/:[A-Za-z]+/g, '123');
    const allowed = routes
      .filter((r) =>
        isRouteAllowedForCampaign('edil', r.method, sample(r.path)),
      )
      .map(key);
    // Lo mínimo que una campaña Edil necesita para trabajar
    for (const needed of [
      'GET /affiliates/report-data',
      'GET /leaders',
      'GET /coordinators',
      'GET /groups',
      'GET /lookup/summary',
      'GET /lookup/person/:cedula',
      'POST /affiliates/bulk-upload',
      'GET /map/voting-places',
      'GET /report-formats',
    ]) {
      expect(allowed, `Edil necesita ${needed}`).toContain(needed);
    }
  });

  it('la matriz de permisos no cambia sin revisarla', async () => {
    const matrix = routes
      .map(
        (r) =>
          `${r.method.padEnd(6)} ${r.path.padEnd(64)} ${r.roles ? r.roles.join(', ') : '(cualquiera con sesión)'}`,
      )
      .join('\n');
    await expect(matrix + '\n').toMatchFileSnapshot(
      './__snapshots__/route-permissions.txt',
    );
  });
});
