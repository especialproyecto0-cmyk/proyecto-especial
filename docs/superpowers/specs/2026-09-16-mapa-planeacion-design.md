# Mapa de planeación: dónde vota cada afiliado

Fecha: 2026-09-16

## Objetivo

Que admin, coordinadores y líderes vean en un mapa en qué puesto de votación vota cada afiliado, agrupados por puesto, y puedan planear el día de elecciones: filtrar por coordinador/líder, marcar puestos como cubiertos y exportar la lista por puesto.

Para eso hace falta el cruce cédula → puesto con `Censo.DBF`, que hoy no existe (`affiliates.votingPlace` y `votingTable` siempre están en `null`).

## Fuentes de datos

- `Censo.DBF` (Visual FoxPro, 2.081.331 registros, solo departamento 03 Atlántico): `CENCED` (cédula, N 10), `CENDEP`/`CENMUN`/`CENZON` (enteros), `CENPUE` (texto), `CENMESA` (entero). No está ordenado por cédula; no hay cédulas repetidas.
- `divipol.DBF` (13.174 puestos del país): `DIVDEP` (C2), `DIVMUN` (C3), `DIVZON` (C2), `DIVPUE` (C2), `DIVNOMMUN`, `DIVNOMPUE`, `DIVDIRPUE`, `DIVNOMLOC`.
- Llave de cruce: `dep-mun-zon-pue` con los enteros de Censo rellenados con ceros a 2, 3, 2 y 2 caracteres (`3,1,90,'01'` → `03-001-90-01`). Verificado: 100 % de acierto en una muestra de 200.000 cédulas; 0 llaves duplicadas en divipol.
- Los DBF viven en la raíz del repo (configurable con `DBF_DIR`). No se versionan.

## Datos (SQLite `eve.db`, TypeORM)

### Tabla `censo` (nueva)

| columna | tipo | nota |
|---|---|---|
| cedula | TEXT PK | `CENCED` como texto sin espacios |
| votingPlaceKey | TEXT | `dep-mun-zon-pue` ya normalizada |
| mesa | INTEGER | `CENMESA` |

Se llena con `npm run import:censo` (script `src/scripts/import-censo.ts`): lee el DBF con `dbf.ts`, borra la tabla y la recarga en lotes de 10.000 dentro de transacciones. Entidad TypeORM `CensoRecord` con `synchronize` para que la tabla exista aunque no se haya importado. Tiempo esperado: 1–2 min.

### Tabla `voting_places` (existe; se formaliza como entidad `VotingPlace`)

| columna | tipo | nota |
|---|---|---|
| key | TEXT PK | `dep-mun-zon-pue` |
| dep, mun, zon, pue | TEXT | |
| municipality, locality, name, address | TEXT | de divipol |
| lat, lng | REAL nullable | del geocodificador |
| precision | TEXT nullable | `exacto` / `calle` / `no encontrado` |
| addressNormalized, barrio, matchedBy, osmName | TEXT nullable | detalle del geocodificador (ya existen; se conservan para no perder datos al sincronizar) |
| covered | BOOLEAN default false | marcado desde el mapa |
| geocodedAt | TEXT nullable | |

Cambios:
- `npm run import:censo` también carga los **13.174 puestos** de divipol en `voting_places` (upsert por `key`, sin tocar `lat/lng/precision/covered` si ya existen).
- `geocode-puestos.ts` deja de crear la tabla: hace upsert por `key` sin tocar `covered` (y sigue escribiendo el Excel).

### Tabla `affiliates` (existe)

Nueva columna `votingPlaceKey TEXT nullable` con relación `ManyToOne` a `VotingPlace`. Las columnas `votingPlace` y `votingTable` se conservan y se rellenan como texto para que el front actual siga funcionando:
- `votingPlace` = `"{name} — {address}, {municipality}"`
- `votingTable` = `String(mesa)`

## Backend: módulo `censo`

`src/censo/`: `censo.module.ts`, `censo.service.ts`, `censo.controller.ts`, `censo-record.entity.ts`, `voting-place.entity.ts`, specs.

`CensoService`
- `lookup(cedulas: string[]): Promise<Map<string, { votingPlaceKey: string; mesa: number }>>` — consulta `censo` en lotes de 500 (límite de parámetros de SQLite).
- `crossAffiliates(affiliates: Affiliate[]): Promise<Affiliate[]>` — usa `lookup` y `voting_places` para rellenar `votingPlaceKey`, `votingPlace`, `votingTable`. Si la cédula no está en Censo, deja los tres en `null`. Si la llave no existe en `voting_places` (divipol desactualizado), guarda `votingPlaceKey` igual y `votingPlace = "Puesto {key}"`.
- `recrossAll(): Promise<{ total: number; matched: number }>` — recruza todos los afiliados.

`CensoController` (`JwtAuthGuard` + `RolesGuard`)
- `GET /censo/:cedula` — cualquier rol. Devuelve `{ cedula, votingPlaceKey, mesa, votingPlace }` o 404.
- `POST /censo/recross` — admin. Devuelve `{ total, matched }`.

Integración: `AffiliatesService.create` y `bulkCreate` llaman a `crossAffiliates` antes de guardar. `AffiliatesModule` importa `CensoModule`.

## Backend: módulo `map`

`src/map/`: `map.module.ts`, `map.service.ts`, `map.controller.ts`, specs.

`GET /map/voting-places?coordinatorCedula=&leaderCedula=`
- Alcance por rol (mismo patrón que `leaders.controller.ts`): `leader` → se fuerza `leaderCedula = req.user.personCedula`; `coordinator` → se fuerza `coordinatorCedula = req.user.personCedula` (y `leaderCedula` solo se acepta si ese líder es suyo, si no 403); `admin` → filtros libres.
- Respuesta:
  ```json
  {
    "places": [{
      "key": "03-001-90-01", "name": "...", "address": "...", "municipality": "BARRANQUILLA",
      "lat": 10.97, "lng": -74.80, "precision": "exacto", "covered": false,
      "affiliates": [{ "cedula": "...", "firstName": "...", "lastName": "...", "phone": "...", "mesa": 4,
                       "photoStatus": "approved",
                       "leader": { "cedula": "...", "name": "..." }, "coordinator": { "cedula": "...", "name": "..." } }]
    }],
    "unlocated": {
      "noCensus": [ /* afiliados sin votingPlaceKey, mismo shape sin mesa */ ],
      "noCoordinates": [ /* afiliados cuyo puesto no tiene lat/lng, con "place": { key, name, address, municipality } */ ]
    },
    "summary": { "total": 159, "located": 2, "noCensus": 157, "noCoordinates": 0, "places": 2, "covered": 0 }
  }
  ```
- Ordena `places` por cantidad de afiliados descendente.

`PATCH /map/voting-places/:key/covered` body `{ "covered": true }` — admin y coordinador. Devuelve el `VotingPlace`.

`GET /map/export.xlsx` (mismos filtros y alcance) — Excel, hoja "Afiliados por puesto": Puesto, Dirección, Municipio, Mesa, Cédula, Nombres, Apellidos, Teléfono, Líder, Coordinador, Estado foto, Cubierto. Ordenado por puesto y mesa. Se usa `xlsx` como en los exports existentes.

## Frontend: página Mapa

Dependencias nuevas: `leaflet`, `react-leaflet` (teselas de OpenStreetMap, sin API key). CSS de Leaflet importado en `main.jsx`.

`src/pages/MapPlanner.jsx` recibe `user` y (para admin) opcionalmente nada más; el alcance lo impone el backend.

Layout (dos columnas; en móvil se apilan):
- **Panel izquierdo** (w-80):
  - Resumen: afiliados ubicados / sin cruce en Censo / puesto sin coordenadas; puestos totales y cubiertos.
  - Filtros (solo admin ve coordinador; admin y coordinador ven líder): selects cargados de `/coordinators` y `/leaders/by-coordinator/:cedula`. Búsqueda por nombre de puesto (filtra la lista en cliente).
  - Botón **Exportar Excel** → descarga `/map/export.xlsx` con los filtros actuales (axios `responseType: 'blob'`).
  - Lista de puestos ordenada por cantidad: nombre, municipio, `N afiliados`, chip de precisión (`calle` en ámbar), checkbox **Cubierto** (deshabilitado para líder). Clic → `map.flyTo`.
  - Sección plegable "Sin ubicar" con `noCensus` y `noCoordinates`.
- **Mapa** (resto): `MapContainer` centrado en Barranquilla (10.98, -74.80, zoom 12), `TileLayer` OSM. Por puesto un `CircleMarker` con radio `8 + 3·√n` (n = afiliados), color púrpura (`#7c3aed`, el acento del panel admin) y verde si `covered`. `Popup` con nombre, dirección, precisión y tabla de afiliados (nombre, mesa, líder). Al cargar, `fitBounds` a los marcadores si hay más de uno.

Integración:
- `AdminDashboard.jsx`: nuevo ítem `{ id: 'map', label: 'Mapa' }` en el sidebar que renderiza `<MapPlanner user={user} />`.
- `CoordinatorDashboard.jsx` y `LeaderDashboard.jsx`: pestaña "Mapa" junto a la vista actual (botones simples arriba; se conserva el diseño de cada dashboard).

## Pruebas

Unitarias (vitest, como las specs existentes):
- `censo.service.spec.ts`: `lookup` arma la llave con ceros; `crossAffiliates` rellena texto y deja `null` cuando no hay cruce; llave sin `voting_places` → `"Puesto {key}"`.
- `map.service.spec.ts`: agrupa por puesto, ordena por cantidad, separa `noCensus` y `noCoordinates`, y aplica alcance por rol (líder no puede ver otro líder → 403).
- `import-censo` tiene una prueba con un DBF pequeño generado en el test (lector `dbf.ts`).

Manual: `npm run import:censo` → `POST /censo/recross` → `GET /map/voting-places` como admin devuelve 2 ubicados (únicas cédulas de prueba presentes en Censo) → abrir Mapa en el front con `admin/admin123`.

## Fuera de alcance

Rutas o transporte el día de elecciones; mapear líderes/coordinadores como puntos; geocodificar municipios distintos a Barranquilla (el script ya acepta `MUN=`); arreglar `nest start --watch` en Node 22.14 (se usa `npm run build:tsc` + `node dist/main.js`).
