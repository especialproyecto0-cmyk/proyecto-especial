# Mapa de planeación — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cruzar cada afiliado con su puesto de votación (Censo.DBF + divipol.DBF) y mostrarlo en un mapa de planeación con filtros por rol, marcado de puestos cubiertos y export a Excel.

**Architecture:** Se importan `Censo.DBF` y `divipol.DBF` a dos tablas SQLite (`censo`, `voting_places`) con un script; un módulo NestJS `censo` cruza afiliados por cédula al crearlos y bajo demanda; un módulo `map` agrupa afiliados por puesto respetando el alcance del rol; el frontend agrega una página `MapPlanner` con Leaflet.

**Tech Stack:** NestJS 12 + TypeORM + sqlite3 (backend), Vite + React 19 + Tailwind 4 + Leaflet/react-leaflet (frontend), vitest.

**Spec:** `docs/superpowers/specs/2026-09-16-mapa-planeacion-design.md`

## Global Constraints

- Node 22.14: `nest start` no funciona; compilar con `npm run build:tsc` y correr `node dist/main.js` desde `backend-eve/`.
- Backend ESM: imports internos con extensión `.js`.
- Los DBF están en la raíz del repo (`DBF_DIR=..` desde `backend-eve`); no se versionan.
- Llave de puesto: `dep-mun-zon-pue` con ceros a 2, 3, 2, 2 caracteres.
- Tests: `npx vitest run <ruta>` desde `backend-eve/`. Los specs nuevos no usan el DI de Nest (se instancian servicios con mocks) — los specs generados por Nest ya fallan por falta de providers y no son parte de esto.
- Roles: `admin`, `coordinator`, `leader` (ver `src/auth/roles.guard.ts`); `req.user = { role, personCedula, username, sub }`.
- Commits: no se hace commit por tarea; se ofrece al usuario al final.

---

## File structure

Backend (`backend-eve/src/`)
- `censo/voting-place-key.ts` — `buildVotingPlaceKey(dep, mun, zon, pue)` (puro).
- `censo/voting-place.entity.ts` — entidad `VotingPlace` sobre `voting_places`.
- `censo/censo-record.entity.ts` — entidad `CensoRecord` sobre `censo`.
- `censo/censo.service.ts` — `lookup`, `crossAffiliates`, `recrossAll`, `findOne`.
- `censo/censo.controller.ts` — `GET /censo/:cedula`, `POST /censo/recross`.
- `censo/censo.module.ts`.
- `scripts/import-censo.ts` — importa divipol → `voting_places`, Censo → `censo`.
- `scripts/geocode-puestos.ts` — (modificar) upsert sin tocar `covered`.
- `map/map-grouping.ts` — `groupAffiliatesByPlace(affiliates)` (puro) y tipos de respuesta.
- `map/map-scope.ts` — `resolveMapScope(user, query, leaderBelongsToCoordinator)` (puro).
- `map/map.service.ts` — consulta afiliados con relaciones y aplica los dos anteriores; `setCovered`; `buildExportRows`.
- `map/map.controller.ts` — `GET /map/voting-places`, `PATCH /map/voting-places/:key/covered`, `GET /map/export.xlsx`.
- `map/map.module.ts`.
- `affiliates/affiliate.entity.ts` — (modificar) `votingPlaceKey` + relación.
- `affiliates/affiliates.service.ts`, `affiliates.module.ts` — (modificar) cruce al crear.

Frontend (`frontend-eve/src/`)
- `pages/MapPlanner.jsx` — página completa (panel + mapa).
- `pages/AdminDashboard.jsx`, `CoordinatorDashboard.jsx`, `LeaderDashboard.jsx` — (modificar) entrada "Mapa".
- `main.jsx` — (modificar) importa `leaflet/dist/leaflet.css`.

---

### Task 1: Llave de puesto y entidades

**Files:**
- Create: `backend-eve/src/censo/voting-place-key.ts`, `voting-place-key.spec.ts`, `voting-place.entity.ts`, `censo-record.entity.ts`
- Modify: `backend-eve/src/affiliates/affiliate.entity.ts`

**Interfaces:**
- Produces: `buildVotingPlaceKey(dep: number|string, mun: number|string, zon: number|string, pue: string): string`; entidades `VotingPlace`, `CensoRecord`; `Affiliate.votingPlaceKey: string | null`, `Affiliate.votingPlaceRef: VotingPlace`.

- [ ] **Step 1: Test de la llave**

```ts
// src/censo/voting-place-key.spec.ts
import { buildVotingPlaceKey } from './voting-place-key.js';

describe('buildVotingPlaceKey', () => {
  it('rellena con ceros a 2-3-2-2', () => {
    expect(buildVotingPlaceKey(3, 1, 90, '01')).toBe('03-001-90-01');
  });
  it('acepta textos ya rellenos', () => {
    expect(buildVotingPlaceKey('03', '001', '90', '01')).toBe('03-001-90-01');
  });
  it('recorta espacios del puesto', () => {
    expect(buildVotingPlaceKey(3, 22, 2, ' 2 ')).toBe('03-022-02-02');
  });
});
```

- [ ] **Step 2: Correr y ver que falla** — `npx vitest run src/censo` → módulo no encontrado.

- [ ] **Step 3: Implementar**

```ts
// src/censo/voting-place-key.ts
const pad = (v: number | string, width: number) => String(v).trim().padStart(width, '0');
export function buildVotingPlaceKey(dep: number | string, mun: number | string, zon: number | string, pue: string): string {
  return `${pad(dep, 2)}-${pad(mun, 3)}-${pad(zon, 2)}-${pad(pue, 2)}`;
}
```

- [ ] **Step 4: Entidades**

```ts
// src/censo/voting-place.entity.ts
@Entity('voting_places')
export class VotingPlace {
  @PrimaryColumn() key: string
  @Column() dep: string; @Column() mun: string; @Column() zon: string; @Column() pue: string
  @Column({ nullable: true }) municipality: string
  @Column({ nullable: true }) locality: string
  @Column({ nullable: true }) name: string
  @Column({ nullable: true }) address: string
  @Column({ nullable: true }) addressNormalized: string
  @Column({ nullable: true }) barrio: string
  @Column({ type: 'real', nullable: true }) lat: number | null
  @Column({ type: 'real', nullable: true }) lng: number | null
  @Column({ nullable: true }) precision: string
  @Column({ nullable: true }) matchedBy: string
  @Column({ nullable: true }) osmName: string
  @Column({ default: false }) covered: boolean
  @Column({ nullable: true }) geocodedAt: string
}
// src/censo/censo-record.entity.ts
@Entity('censo')
export class CensoRecord {
  @PrimaryColumn() cedula: string
  @Column() @Index() votingPlaceKey: string
  @Column({ type: 'integer' }) mesa: number
}
```

En `Affiliate`: `@Column({ nullable: true }) votingPlaceKey: string | null` y `@ManyToOne(() => VotingPlace, { nullable: true }) @JoinColumn({ name: 'votingPlaceKey' }) votingPlaceRef: VotingPlace`.

- [ ] **Step 5: Tests pasan y compila** — `npx vitest run src/censo` (3 pass); `npm run build:tsc`.

---

### Task 2: Script de importación (`npm run import:censo`)

**Files:**
- Create: `backend-eve/src/scripts/import-censo.ts`, `backend-eve/src/scripts/dbf.spec.ts`
- Modify: `backend-eve/package.json` (script), `backend-eve/src/scripts/geocode-puestos.ts` (upsert sin `covered`, sin CREATE TABLE salvo `IF NOT EXISTS` con esquema completo)

**Interfaces:**
- Consumes: `readDbfRecords(path)` de `dbf.ts`, `buildVotingPlaceKey`.
- Produces: tablas `voting_places` (13.174 filas) y `censo` (2.081.331 filas) en `eve.db`.

- [ ] **Step 1: Test del lector DBF con un archivo generado**

```ts
// src/scripts/dbf.spec.ts
import { writeFileSync, mkdtempSync } from 'fs'; import { join } from 'path'; import { tmpdir } from 'os';
import { readDbfRecords } from './dbf.js';

function makeDbf(fields: Array<[string, string, number]>, records: Buffer[]): Buffer {
  const recordLength = 1 + fields.reduce((s, f) => s + f[2], 0);
  const headerLength = 32 + fields.length * 32 + 1;
  const head = Buffer.alloc(32); head[0] = 0x30;
  head.writeUInt32LE(records.length, 4); head.writeUInt16LE(headerLength, 8); head.writeUInt16LE(recordLength, 10);
  const descriptors = Buffer.alloc(fields.length * 32 + 1);
  fields.forEach(([name, type, len], i) => { descriptors.write(name, i * 32, 'latin1'); descriptors[i * 32 + 11] = type.charCodeAt(0); descriptors[i * 32 + 16] = len; });
  descriptors[fields.length * 32] = 0x0d;
  return Buffer.concat([head, descriptors, ...records]);
}

it('lee campos C, N e I y salta registros borrados', () => {
  const rec = (deleted: boolean, ced: string, dep: number) => { const b = Buffer.alloc(1 + 10 + 4, 0x20); b[0] = deleted ? 0x2a : 0x20; b.write(ced.padStart(10), 1, 'latin1'); b.writeInt32LE(dep, 11); return b; };
  const file = join(mkdtempSync(join(tmpdir(), 'dbf-')), 't.DBF');
  writeFileSync(file, makeDbf([['CENCED', 'N', 10], ['CENDEP', 'I', 4]], [rec(false, '123', 3), rec(true, '999', 3), rec(false, '456', 5)]));
  expect([...readDbfRecords(file)]).toEqual([{ CENCED: 123, CENDEP: 3 }, { CENCED: 456, CENDEP: 5 }]);
});
```

- [ ] **Step 2: Correr** — `npx vitest run src/scripts/dbf.spec.ts` → pass (el lector ya existe; si falla, corregir el lector, no el test).

- [ ] **Step 3: Escribir `import-censo.ts`** — usa `sqlite3` directo (más rápido que TypeORM para 2M filas):
  1. `CREATE TABLE IF NOT EXISTS voting_places (...)` y `censo (cedula TEXT PRIMARY KEY, votingPlaceKey TEXT NOT NULL, mesa INTEGER NOT NULL)` + `CREATE INDEX IF NOT EXISTS idx_censo_key ON censo(votingPlaceKey)`.
  2. divipol: por cada fila `INSERT ... ON CONFLICT(key) DO UPDATE SET dep,mun,zon,pue,municipality,locality,name,address` (no toca lat/lng/precision/covered).
  3. Censo: `DELETE FROM censo`; luego `BEGIN`, `INSERT OR REPLACE` en lotes de 10.000 con un `prepare` reutilizado, `COMMIT` cada lote; `PRAGMA journal_mode=WAL; PRAGMA synchronous=OFF` durante la carga. Log de progreso cada 200.000.
  4. Al final imprime conteos de ambas tablas.
  Variables: `DBF_DIR` (default `..`), `DB_PATH` (default `eve.db`).

- [ ] **Step 4: `package.json`** — `"import:censo": "tsc -p tsconfig.build.json && node dist/scripts/import-censo.js"`.

- [ ] **Step 5: Ajustar `geocode-puestos.ts`** — el `CREATE TABLE IF NOT EXISTS` incluye `covered INTEGER NOT NULL DEFAULT 0`; el `ON CONFLICT ... DO UPDATE` no menciona `covered`.

- [ ] **Step 6: Correr** — `npm run import:censo` → "voting_places: 13174, censo: 2081331". Luego `npm run geocode:puestos` (caché → segundos) y comprobar que `select count(*) from voting_places where lat is not null` = 160.

---

### Task 3: `CensoService` + controlador + módulo

**Files:**
- Create: `backend-eve/src/censo/censo.service.ts`, `censo.service.spec.ts`, `censo.controller.ts`, `censo.module.ts`

**Interfaces:**
- Produces:
  - `CensoService.lookup(cedulas: string[]): Promise<Map<string, { votingPlaceKey: string; mesa: number }>>`
  - `CensoService.crossAffiliates(affiliates: Affiliate[]): Promise<Affiliate[]>` (muta y devuelve; no guarda)
  - `CensoService.recrossAll(): Promise<{ total: number; matched: number }>`
  - `CensoService.findOne(cedula): Promise<{ cedula, votingPlaceKey, mesa, votingPlace: string } | null>`
  - `formatVotingPlace(place: Pick<VotingPlace,'name'|'address'|'municipality'>): string` → `"{name} — {address}, {municipality}"`

- [ ] **Step 1: Spec con repos mock**

```ts
const censoRepo = { find: vi.fn() };
const placesRepo = { find: vi.fn() };
const affiliatesRepo = { find: vi.fn(), save: vi.fn() };
const service = new CensoService(censoRepo as any, placesRepo as any, affiliatesRepo as any);

it('crossAffiliates rellena llave, texto y mesa', async () => {
  censoRepo.find.mockResolvedValue([{ cedula: '1', votingPlaceKey: '03-001-90-01', mesa: 4 }]);
  placesRepo.find.mockResolvedValue([{ key: '03-001-90-01', name: 'IE X', address: 'CL 1', municipality: 'BARRANQUILLA' }]);
  const [a] = await service.crossAffiliates([{ personCedula: '1' } as any]);
  expect(a).toMatchObject({ votingPlaceKey: '03-001-90-01', votingPlace: 'IE X — CL 1, BARRANQUILLA', votingTable: '4' });
});
it('deja null si la cédula no está en Censo', ...)           // los tres campos null
it('usa "Puesto {key}" si la llave no existe en voting_places', ...)
it('lookup consulta en lotes de 500', async () => { censoRepo.find.mockResolvedValue([]); await service.lookup(Array.from({length: 1200}, (_, i) => String(i))); expect(censoRepo.find).toHaveBeenCalledTimes(3); });
```

- [ ] **Step 2: Correr y ver que falla.**

- [ ] **Step 3: Implementar** — `lookup` usa `In(batch)`; `crossAffiliates` hace un solo `lookup` + un solo `placesRepo.find({ where: { key: In(keys) } })`; `recrossAll` carga todos los afiliados, cruza y `save` en lotes de 500; `findOne` busca en `censo` y arma el texto.
  Controller: `@Controller('censo') @UseGuards(JwtAuthGuard, RolesGuard)`; `GET :cedula` (sin `@Roles`, cualquier logueado) → 404 `NotFoundException('Cédula no está en el censo')`; `POST recross` `@Roles('admin')`.
  Module: `TypeOrmModule.forFeature([CensoRecord, VotingPlace, Affiliate])`, `AuthModule`; `exports: [CensoService]`.
  Registrar `CensoModule` en `app.module.ts`.

- [ ] **Step 4: Tests pasan; compila.**

---

### Task 4: Cruce automático al crear afiliados

**Files:**
- Modify: `backend-eve/src/affiliates/affiliates.service.ts` (`create`), `affiliates.module.ts` (importa `CensoModule`)

- [ ] **Step 1:** Inyectar `CensoService` en `AffiliatesService`. En `create`, antes de `this.affiliatesRepository.save(affiliate)`: `await this.censoService.crossAffiliates([affiliate])`. `bulkCreate` ya pasa por `create`, no cambia.
- [ ] **Step 2:** Compilar, arrancar backend, `POST /affiliates` como admin con cédula `1045667651` (existe en Censo, llave `03-022-02-02`, mesa 23) y un `leaderCedula` existente → la respuesta trae `votingPlaceKey`, `votingPlace`, `votingTable: "23"`.
- [ ] **Step 3:** `POST /censo/recross` → `{ total: 159, matched: 2 }` (o 160/3 si el paso 2 creó uno nuevo).

---

### Task 5: Agrupación y alcance del mapa (puros)

**Files:**
- Create: `backend-eve/src/map/map-grouping.ts`, `map-grouping.spec.ts`, `map-scope.ts`, `map-scope.spec.ts`

**Interfaces:**
- `groupAffiliatesByPlace(affiliates: Affiliate[], mesas: Map<string, number>): MapResponse` donde `Affiliate` viene con `person`, `leader.person`, `leader.coordinator.person`, `votingPlaceRef`.
- `MapResponse = { places: MapPlace[]; unlocated: { noCensus: MapAffiliate[]; noCoordinates: (MapAffiliate & { place })[] }; summary: {...} }` (shape exacto del spec).
- `resolveMapScope(user: { role; personCedula }, query: { coordinatorCedula?; leaderCedula? }): { coordinatorCedula?: string; leaderCedula?: string }` — lanza `ForbiddenException` cuando un líder pide otro líder. La comprobación "ese líder es de este coordinador" se hace en el service (necesita DB).

- [ ] **Step 1: Specs**
  - grouping: 3 afiliados, 2 en el mismo puesto con coords, 1 sin `votingPlaceKey`, 1 en puesto sin coords → `places.length === 1`, `places[0].affiliates.length === 2`, `noCensus.length === 1`, `noCoordinates.length === 1`, `summary` correcto, orden descendente por cantidad.
  - scope: leader con otro `leaderCedula` → throws; leader sin query → `{ leaderCedula: propia }`; coordinator → `{ coordinatorCedula: propia, leaderCedula: query.leaderCedula }`; admin → passthrough.
- [ ] **Step 2: Fallan.**
- [ ] **Step 3: Implementar.** `MapAffiliate = { cedula, firstName, lastName, phone, mesa, photoStatus, leader: { cedula, name }, coordinator: { cedula, name } }`; `name = "${first} ${last}"`.
- [ ] **Step 4: Pasan.**

---

### Task 6: `MapService`, controlador, export

**Files:**
- Create: `backend-eve/src/map/map.service.ts`, `map.controller.ts`, `map.module.ts`
- Modify: `app.module.ts`

- [ ] **Step 1: `MapService`**
  - `getMap(user, query)`: `scope = resolveMapScope(user, query)`; si `scope.coordinatorCedula && scope.leaderCedula` y `user.role === 'coordinator'`, verificar `leadersRepo.findOneBy({ personCedula, coordinatorCedula })` o 403. Cargar afiliados con `where` según scope (`leaderCedula`, o `leader: { coordinatorCedula }`) y `relations: ['person','leader','leader.person','leader.coordinator','leader.coordinator.person','votingPlaceRef']`. Mesas: `censoRepo.find({ where: { cedula: In(cedulas) } })` → `Map`. Devolver `groupAffiliatesByPlace`.
  - `setCovered(key, covered)`: `update` + `findOneByOrFail`.
  - `buildExportRows(map: MapResponse)`: filas planas ordenadas por puesto y mesa con las columnas del spec; incluye `noCensus` al final con Puesto = "SIN CRUCE".
- [ ] **Step 2: Controller** (`@Controller('map')`, guards):
  - `GET voting-places` → `getMap(req.user, query)`.
  - `PATCH voting-places/:key/covered` `@Roles('admin','coordinator')` body `{ covered: boolean }`.
  - `GET export.xlsx` → `XLSX.write(wb, { type: 'buffer' })`, headers `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="afiliados-por-puesto.xlsx"`, `res.send(buffer)` (usar `@Res()` de express como hace `useStaticAssets` en main).
- [ ] **Step 3: Module** — `forFeature([Affiliate, Leader, CensoRecord, VotingPlace])`, `AuthModule`; registrar en `app.module.ts`.
- [ ] **Step 4: Verificar con curl** — token admin: `GET /map/voting-places` → `summary.located === 2`; token de líder (`ana.martinez`? verificar contraseña con admin en Credenciales, o usar el JWT firmado con `jwt.sign` desde el secreto) → solo sus afiliados; `PATCH .../covered` → `covered: true`; `GET /map/export.xlsx -o t.xlsx` abre con 160 filas + encabezado.

---

### Task 7: Frontend `MapPlanner`

**Files:**
- Create: `frontend-eve/src/pages/MapPlanner.jsx`
- Modify: `frontend-eve/src/main.jsx`, `AdminDashboard.jsx`, `CoordinatorDashboard.jsx`, `LeaderDashboard.jsx`, `package.json`

- [ ] **Step 1:** `npm i leaflet react-leaflet` en `frontend-eve`. En `main.jsx`: `import 'leaflet/dist/leaflet.css'`.
- [ ] **Step 2: `MapPlanner.jsx`** — estado: `data` (respuesta de `/map/voting-places`), `coordinators`, `leaders`, `coordinatorFilter`, `leaderFilter`, `search`, `showUnlocated`, `selectedKey`. Efectos: cargar coordinadores (admin) y líderes (admin con coordinador elegido, o coordinador → `/leaders/by-coordinator/{user.personCedula}`); recargar el mapa cuando cambian los filtros. Componente interno `FlyTo({ target })` que usa `useMap()` y hace `map.flyTo([lat,lng], 16)` cuando cambia `target`; `FitAll({ places })` hace `fitBounds` una vez al cargar si hay ≥ 2 puestos. Marcadores: `CircleMarker` radius `8 + 3*Math.sqrt(n)`, `pathOptions={{ color: covered ? '#16a34a' : '#7c3aed', fillOpacity: 0.5 }}`, `Popup` con tabla (nombre, mesa, líder). Panel: resumen con 4 cifras, filtros, búsqueda, botón Exportar (`api.get('/map/export.xlsx', { params, responseType: 'blob' })` → `URL.createObjectURL` + `<a download>` click), lista con checkbox Cubierto (`api.patch`, luego actualiza `data` en memoria; `disabled={user.role === 'leader'}`), sección "Sin ubicar" plegable. Layout `flex h-[calc(100vh-8rem)]` en desktop, `flex-col` en móvil (`md:flex-row`). Mapa con `className="flex-1 min-h-[400px]"`.
- [ ] **Step 3: Integración** — Admin: ítem `{ id: 'map', label: 'Mapa' }` y `{activeItem === 'map' && <MapPlanner user={user} />}`. Coordinador y Líder: estado `view` (`'list' | 'map'`) con dos botones bajo el `Header`; cuando `view === 'map'` renderiza `<MapPlanner user={user} />` en un contenedor `max-w-6xl` (la vista lista sigue en `max-w-2xl`).
- [ ] **Step 4: Verificar en el navegador** — login `admin/admin123` → Mapa: 2 marcadores (Barranquilla 03-001-04-04 y Malambo 03-022-02-02 — Malambo no tiene coordenadas → aparece en "Sin ubicar / sin coordenadas", así que 1 marcador y 1 en la lista sin coords), resumen `ubicados 1 · sin cruce 157 · sin coordenadas 1`. Marcar cubierto → el círculo cambia a verde y persiste al recargar. Exportar → descarga `.xlsx`. Login como líder → solo su gente, checkbox deshabilitado.

---

## Self-review

- Spec coverage: datos (T1, T2), censo (T3, T4), map (T5, T6), frontend (T7), pruebas (T1, T2, T3, T5 unitarias; T4, T6, T7 manuales). Cubierto.
- Placeholders: ninguno; los `...` de T3 Step 1 enumeran casos cuyo contenido está descrito en la misma línea.
- Tipos: `votingPlaceRef` (relación) vs `votingPlaceKey` (columna) consistentes entre T1, T5, T6; `MapResponse` definido en T5 y usado en T6/T7.
