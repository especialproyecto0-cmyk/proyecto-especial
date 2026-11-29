// Geocodifica los puestos de votación de divipol.DBF con Nominatim (OpenStreetMap)
// y deja el resultado en un Excel — el que luego lee `npm run import:puestos`
// para cargar voting_places en Postgres y enlazar los afiliados.
//
// Uso (desde backend-eve, después de `npx tsc -p tsconfig.build.json`):
//   node dist/scripts/geocode-puestos.js
//
// Variables opcionales:
//   DBF_DIR=..            carpeta donde están divipol.DBF (por defecto la raíz del repo)
//   DEP=03 MUN=001        departamento/municipio a procesar (por defecto Barranquilla)
//   OUT=../puestos_barranquilla.xlsx
//   NOMINATIM_URL=https://nominatim.openstreetmap.org   (o tu Nominatim en Docker)
//   NOMINATIM_CONTACT=correo   se envía en el User-Agent como pide la política de uso

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import * as XLSX from 'xlsx';
import { readDbfRecords } from './dbf.js';
import { barrioHint, normalizeAddress, streetOnly } from './normalize-address.js';
import { distanceKm, streetNearBarrio, STREET_NEAR_BARRIO_KM } from './puesto-street.js';

const DBF_DIR = resolve(process.env.DBF_DIR ?? '..');
const DEP = process.env.DEP ?? '03';
const MUN = process.env.MUN ?? '001';
const OUT = resolve(process.env.OUT ?? '../puestos_barranquilla.xlsx');
const NOMINATIM_URL = process.env.NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org';
const CACHE_PATH = resolve('data/geocode-cache.json');
const USER_AGENT = `eve-backend-geocode/1.0${process.env.NOMINATIM_CONTACT ? ` (${process.env.NOMINATIM_CONTACT})` : ''}`;
const MIN_INTERVAL_MS = 1100; // política de Nominatim público: máximo 1 consulta por segundo

type Precision = 'exacto' | 'calle' | 'no encontrado';

interface Puesto {
  key: string;
  dep: string;
  mun: string;
  zon: string;
  pue: string;
  municipality: string;
  locality: string;
  name: string;
  address: string;
  addressNormalized: string;
}

interface NominatimResult {
  lat: string;
  lon: string;
  category: string;
  type: string;
  addresstype: string;
  display_name: string;
  boundingbox?: [string, string, string, string]; // sur, norte, oeste, este
  address?: { house_number?: string; road?: string; suburb?: string; neighbourhood?: string };
}

interface Geocoded extends Puesto {
  lat: number | null;
  lng: number | null;
  precision: Precision;
  matchedBy: 'direccion' | 'nombre' | 'via' | null;
  osmName: string | null;
  barrio: string | null;
}

// ---------- divipol ----------

function loadPuestos(): Puesto[] {
  const file = join(DBF_DIR, 'divipol.DBF');
  if (!existsSync(file)) throw new Error(`No encuentro ${file}. Ajusta DBF_DIR.`);

  const puestos: Puesto[] = [];
  for (const row of readDbfRecords(file)) {
    if (row.DIVDEP !== DEP || row.DIVMUN !== MUN) continue;
    const address = String(row.DIVDIRPUE);
    puestos.push({
      key: `${row.DIVDEP}-${row.DIVMUN}-${row.DIVZON}-${row.DIVPUE}`,
      dep: String(row.DIVDEP),
      mun: String(row.DIVMUN),
      zon: String(row.DIVZON),
      pue: String(row.DIVPUE),
      municipality: String(row.DIVNOMMUN),
      locality: String(row.DIVNOMLOC),
      name: String(row.DIVNOMPUE),
      address,
      addressNormalized: normalizeAddress(address),
    });
  }
  return puestos;
}

// ---------- Nominatim ----------

const cache: Record<string, NominatimResult[]> = existsSync(CACHE_PATH)
  ? JSON.parse(readFileSync(CACHE_PATH, 'utf8'))
  : {};
let lastRequestAt = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function search(query: string): Promise<NominatimResult[]> {
  if (cache[query]) return cache[query];

  const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);

  const url = `${NOMINATIM_URL}/search?format=jsonv2&addressdetails=1&limit=3&countrycodes=co&q=${encodeURIComponent(query)}`;
  for (let attempt = 1; ; attempt++) {
    lastRequestAt = Date.now();
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'es' } });
    if (res.ok) {
      const results = (await res.json()) as NominatimResult[];
      cache[query] = results;
      mkdirSync(resolve('data'), { recursive: true });
      writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 1));
      return results;
    }
    if (attempt >= 3) throw new Error(`Nominatim respondió ${res.status} para "${query}"`);
    console.warn(`  Nominatim ${res.status}, reintento ${attempt}...`);
    await sleep(5000 * attempt);
  }
}

// Un resultado es "exacto" cuando Nominatim resolvió un lugar puntual (colegio, edificio,
// número de casa) y no solo el centroide de una vía.
function isPointResult(r: NominatimResult): boolean {
  if (r.address?.house_number) return true;
  if (r.addresstype === 'road' || r.category === 'highway') return false;
  return ['amenity', 'building', 'office', 'leisure', 'place'].includes(r.category);
}

// Recuadro del municipio, para descartar resultados que Nominatim resuelve en otra ciudad
type BBox = { south: number; north: number; west: number; east: number };

async function municipalityBBox(municipality: string): Promise<BBox> {
  const hit = (await search(`${municipality}, Colombia`)).find((r) => r.boundingbox);
  if (!hit?.boundingbox) throw new Error(`No pude ubicar el municipio "${municipality}" en Nominatim`);
  const [south, north, west, east] = hit.boundingbox.map(Number);
  return { south, north, west, east };
}

function inside(r: NominatimResult, box: BBox): boolean {
  const lat = Number(r.lat);
  const lon = Number(r.lon);
  return lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;
}

async function geocode(p: Puesto, box: BBox): Promise<Geocoded> {
  const city = `${p.municipality}, Colombia`;
  const searchInside = async (query: string) => (await search(query)).filter((r) => inside(r, box));

  const byAddress = (await searchInside(`${p.addressNormalized}, ${city}`))[0] ?? null;

  let chosen: NominatimResult | null = byAddress;
  let matchedBy: Geocoded['matchedBy'] = byAddress ? 'direccion' : null;

  // Si la dirección solo dio una calle, intentamos por el nombre del puesto (muchos colegios
  // están en OSM como puntos). Lo aceptamos si es un lugar puntual y queda cerca de esa calle.
  if (!byAddress || !isPointResult(byAddress)) {
    const byName = (await searchInside(`${p.name}, ${city}`)).find(isPointResult) ?? null;
    if (byName && (!byAddress || distanceKm(byAddress, byName) <= 2)) {
      chosen = byName;
      matchedBy = 'nombre';
    }
  }

  // Último recurso: solo la vía ("Calle 70B, Barranquilla"). Queda como precisión "calle". Puede ser
  // otra vía con un nombre parecido, a kilómetros (punto 80): si la dirección trae el barrio y
  // OpenStreetMap lo encuentra, solo se acepta cerca de él; si queda lejos, el puesto queda «no
  // encontrado» (se pone después en Transporte › Puestos de votación).
  if (!chosen) {
    const byStreet = (await searchInside(`${streetOnly(p.addressNormalized)}, ${city}`))[0] ?? null;
    if (byStreet) {
      const barrio = barrioHint(p.address);
      const barrioHit = barrio ? ((await searchInside(`${barrio}, ${city}`))[0] ?? null) : null;
      if (streetNearBarrio(byStreet, barrioHit)) {
        chosen = byStreet;
        matchedBy = 'via';
      } else {
        console.log(
          `  La vía de ${p.name} quedó a ${distanceKm(byStreet, barrioHit!).toFixed(1)} km del barrio ${barrio} (más de ${STREET_NEAR_BARRIO_KM} km): no se acepta.`,
        );
      }
    }
  }

  const precision: Precision = !chosen ? 'no encontrado' : isPointResult(chosen) ? 'exacto' : 'calle';

  return {
    ...p,
    lat: chosen ? Number(chosen.lat) : null,
    lng: chosen ? Number(chosen.lon) : null,
    precision,
    matchedBy: chosen ? matchedBy : null,
    osmName: chosen?.display_name ?? null,
    barrio: chosen?.address?.suburb ?? chosen?.address?.neighbourhood ?? null,
  };
}

// ---------- salidas ----------

function writeExcel(rows: Geocoded[]) {
  const sheetRows = rows.map((r) => ({
    Zona: r.zon,
    Puesto: r.pue,
    Llave: r.key,
    Nombre: r.name,
    Direccion: r.address,
    'Direccion normalizada': r.addressNormalized,
    Localidad: r.locality,
    Municipio: r.municipality,
    Barrio: r.barrio ?? '',
    Latitud: r.lat ?? '',
    Longitud: r.lng ?? '',
    Precision: r.precision,
    'Encontrado por': r.matchedBy ?? '',
    'Resultado OSM': r.osmName ?? '',
  }));
  const sheet = XLSX.utils.json_to_sheet(sheetRows);
  sheet['!cols'] = [4, 6, 14, 40, 26, 26, 30, 14, 22, 12, 12, 14, 14, 80].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Puestos');
  XLSX.writeFile(wb, OUT);
}

// ---------- main ----------

async function main() {
  const puestos = loadPuestos();
  console.log(`${puestos.length} puestos en ${DEP}-${MUN} (${puestos[0]?.municipality ?? '?'}). Geocodificando con ${NOMINATIM_URL}...`);

  const box = await municipalityBBox(puestos[0].municipality);
  const results: Geocoded[] = [];
  for (const [i, p] of puestos.entries()) {
    const g = await geocode(p, box);
    results.push(g);
    console.log(`[${String(i + 1).padStart(3)}/${puestos.length}] ${g.precision.padEnd(13)} ${p.name} — ${p.address}${g.lat ? ` → ${g.lat.toFixed(5)}, ${g.lng!.toFixed(5)}` : ''}`);
  }

  writeExcel(results);

  const count = (pr: Precision) => results.filter((r) => r.precision === pr).length;
  console.log(`\nListo. exacto: ${count('exacto')}  calle: ${count('calle')}  no encontrado: ${count('no encontrado')}`);
  console.log(`Excel: ${OUT} — corre "npm run import:puestos" para cargarlo en Postgres.`);
}

await main();
