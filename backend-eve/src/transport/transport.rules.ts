// Reglas de Transporte (ver transport.entities.ts): limpiar lo que llega de la
// pantalla y hacer las cuentas. Sin base de datos, para probarlas solas.

type Err = { error: string };
export const isErr = (value: unknown): value is Err => !!value && typeof value === 'object' && 'error' in value;

const squash = (text: string) => text.trim().replace(/\s+/g, ' ');

// ---- Placa ----

// «kfm-482», «KFM 482» o «kfm482» → «KFM482». Carros: 3 letras y 3 números;
// motos: 3 letras, 2 números y a veces una letra. Se aceptan otras de 5 a 7
// letras y números (oficiales, diplomáticas) siempre que tengan de los dos.
export function normalizePlate(input: unknown): string | Err {
  if (typeof input !== 'string') return { error: 'Escribe la placa' };
  const plate = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!plate) return { error: 'Escribe la placa' };
  if (plate.length < 5 || plate.length > 7 || !/[A-Z]/.test(plate) || !/[0-9]/.test(plate)) {
    return { error: 'Revisa la placa: son 3 letras y 3 números (ej. KFM 482)' };
  }
  return plate;
}

// «KFM482» → «KFM 482», como se ve en la placa
export function plateLabel(plate: string): string {
  return plate.length > 3 ? `${plate.slice(0, 3)} ${plate.slice(3)}` : plate;
}

// ---- Textos ----

export function cleanName(input: unknown, what: string, { required = true, max = 80 } = {}): string | null | Err {
  if (input === undefined || input === null || (typeof input === 'string' && !input.trim())) {
    return required ? { error: `Escribe ${what}` } : null;
  }
  if (typeof input !== 'string') return { error: `${what[0].toUpperCase()}${what.slice(1)} no es válido` };
  const text = squash(input);
  if (text.length > max) return { error: `Puede tener hasta ${max} letras` };
  return text;
}

// Un celular o teléfono: solo los números (7 a 10)
export function cleanPhone(input: unknown): string | null | Err {
  if (input === undefined || input === null || (typeof input === 'string' && !input.trim())) return null;
  if (typeof input !== 'string' && typeof input !== 'number') return { error: 'El celular no es válido' };
  const digits = String(input).replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 10) return { error: 'Revisa el celular: son 10 números' };
  return digits;
}

export function cleanNote(input: unknown, max = 300): string | null | Err {
  if (input === undefined || input === null || (typeof input === 'string' && !input.trim())) return null;
  if (typeof input !== 'string') return { error: 'La nota no es válida' };
  const text = input.trim();
  if (text.length > max) return { error: `La nota puede tener hasta ${max} letras` };
  return text;
}

// «6:30» o «06:30» → «06:30»
export function cleanDeadline(input: unknown): string | null | Err {
  if (input === undefined || input === null || input === '') return null;
  if (typeof input !== 'string') return { error: 'La hora no es válida' };
  const m = /^(\d{1,2}):(\d{2})$/.exec(input.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return { error: 'La hora no es válida' };
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

// ---- El día de elecciones (hora de Colombia, UTC−5, sin horario de verano) ----

export function cleanElectionDay(input: unknown): string | null | Err {
  if (input === undefined || input === null || input === '') return null;
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input)) return { error: 'La fecha no es válida' };
  const d = new Date(`${input}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== input) return { error: 'La fecha no es válida' };
  return input;
}

// Las 12 de la noche (de Colombia) en que empieza el día
export const dayStart = (day: string) => new Date(`${day}T05:00:00Z`);
// Las 12 de la noche en que termina: ahí vence la cuenta del punto
export const dayEnd = (day: string) => new Date(dayStart(day).getTime() + 24 * 3600 * 1000);

// Antes del día de elecciones lo que anota el punto es de práctica y no cuenta
export function isPractice(electionDay: string | null | undefined, now = new Date()): boolean {
  return !electionDay || now.getTime() < dayStart(electionDay).getTime();
}

// El día de hoy en Colombia, «2027-10-31»
export function colombiaToday(now = new Date()): string {
  return new Date(now.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

// Cuándo empezó hoy en Colombia (para «una placa, un solo líder en el día», punto 82)
export function colombiaDayStart(now = new Date()): Date {
  return new Date(`${colombiaToday(now)}T05:00:00.000Z`);
}

// «7:05 a. m.»: la hora en Colombia
export function colombiaClock(at: Date): string {
  const t = new Date(at.getTime() - 5 * 3600 * 1000);
  const h = t.getUTCHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(t.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

// Una placa se entrega a un solo líder en el día, en todos los puntos (punto 82)
export function plateTakenText(taken: { plate: string; leaderName: string | null; deliveredAt: Date; pointName: string; here: boolean }): string {
  const where = taken.here ? 'en este punto' : `en ${taken.pointName}`;
  return (
    `La placa ${plateLabel(taken.plate)} ya se entregó hoy a ${taken.leaderName ?? 'otro líder'} a las ${colombiaClock(taken.deliveredAt)} ${where}. ` +
    'Una placa es para un solo líder en el día; si fue un error, pídele al admin que la deshaga.'
  );
}

export function cleanDateTime(input: unknown): Date | null | Err {
  if (input === undefined || input === null || input === '') return null;
  if (typeof input !== 'string') return { error: 'La fecha no es válida' };
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return { error: 'La fecha no es válida' };
  return d;
}

// ---- Puntos (Super Admin) ----

export interface PointInput {
  city: string;
  name: string;
  address: string;
  zone: string | null;
  lat: number | null;
  lng: number | null;
}

const coord = (value: unknown, max: number): number | null | Err => {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > max) return { error: 'La ubicación no es válida' };
  return n;
};

export function cleanPointInput(input: unknown): PointInput | Err {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const city = cleanName(obj.city, 'la ciudad', { max: 60 });
  if (isErr(city)) return city;
  const name = cleanName(obj.name, 'el nombre del punto', { max: 80 });
  if (isErr(name)) return name;
  const address = cleanName(obj.address, 'la dirección', { max: 120 });
  if (isErr(address)) return address;
  const zone = cleanName(obj.zone, 'la localidad', { required: false, max: 60 });
  if (isErr(zone)) return zone;
  const lat = coord(obj.lat, 90);
  if (isErr(lat)) return lat;
  const lng = coord(obj.lng, 180);
  if (isErr(lng)) return lng;
  if ((lat === null) !== (lng === null)) return { error: 'La ubicación no es válida' };
  return { city: city!.toUpperCase(), name: name!, address: address!, zone, lat, lng };
}

// ---- Carros por coordinador ----

export const MAX_CARS = 999;
export const MAX_POINTS_PER_COORDINATOR = 5;

export interface CarsSplit {
  pointId: number | null;
  cars: number;
}

// Lo que pone el admin a un coordinador: en qué puntos y cuántos en cada uno.
// Sin carros: lista vacía. Un mismo punto no se repite.
export function cleanCarsSplit(input: unknown): CarsSplit[] | Err {
  if (!Array.isArray(input)) return { error: 'No llegaron los carros' };
  if (input.length > MAX_POINTS_PER_COORDINATOR) return { error: `Hasta ${MAX_POINTS_PER_COORDINATOR} puntos por coordinador` };
  const out: CarsSplit[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const cars = Number(obj.cars);
    if (!Number.isInteger(cars) || cars < 0 || cars > MAX_CARS) return { error: `Los carros van de 0 a ${MAX_CARS}` };
    const pointId = obj.pointId === null || obj.pointId === undefined || obj.pointId === '' ? null : Number(obj.pointId);
    if (pointId !== null && (!Number.isInteger(pointId) || pointId <= 0)) return { error: 'Ese punto no es válido' };
    const key = String(pointId);
    if (seen.has(key)) return { error: 'Ese punto ya está: suma los carros en uno solo' };
    seen.add(key);
    if (cars > 0) out.push({ pointId, cars });
  }
  return out;
}

// La cédula del conductor de un carro recomendado: solo los números (5 a 11),
// con o sin puntos ni espacios: «79.123.456» → «79123456»
export function cleanDriverCedula(input: unknown): string | Err {
  if (input === undefined || input === null || (typeof input === 'string' && !input.trim())) return { error: 'Escribe la cédula del conductor' };
  if (typeof input !== 'string' && typeof input !== 'number') return { error: 'La cédula del conductor no es válida' };
  const text = String(input).trim();
  if (!/^[0-9.\s]+$/.test(text)) return { error: 'Revisa la cédula del conductor: solo números' };
  const digits = text.replace(/\D/g, '');
  if (digits.length < 5 || digits.length > 11) return { error: 'Revisa la cédula del conductor: son de 5 a 11 números' };
  return digits;
}

// Cómo quedan escogidos los que pueden recomendar carros
export function cleanRecommendMode(input: unknown): 'all' | 'some' | Err {
  return input === 'all' || input === 'some' ? input : { error: 'Escoge quién puede recomendar' };
}

// El usuario del punto: «punto.parquelasamer» (sin tildes ni espacios)
export function pointUsernameBase(pointName: string): string {
  const slug = pointName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 16);
  return `punto.${slug || 'transporte'}`;
}

// ---- El día ----

export interface PointDayCounts {
  need: number;
  delivered: number;
  waiting: number;
  missing: number;
}

// Sin llegar = deben salir − entregados − esperando líder (nunca menos de 0)
export function pointDayCounts(need: number, delivered: number, waiting: number): PointDayCounts {
  return { need, delivered, waiting, missing: Math.max(0, need - delivered - waiting) };
}

// Cuánto lleva sin entregar un punto que todavía debe carros, para avisar
export const QUIET_MINUTES = 30;
export function quietFor(lastDeliveryAt: Date | null, dayStartsAt: Date, now = new Date()): number {
  const since = lastDeliveryAt && lastDeliveryAt > dayStartsAt ? lastDeliveryAt : dayStartsAt;
  return Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60000));
}

// «MARTA DIAZ DIAZ» → «Marta Diaz Diaz», para los textos de los avisos
export function titleCase(text: string): string {
  return text.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

// El id que manda el celular para no guardar dos veces lo mismo
export function cleanClientId(input: unknown): string | Err {
  if (typeof input !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(input)) return { error: 'Falta el id del celular' };
  return input;
}

// ¿Cuántos carros más? (opcional, de 1 a 99)
export function cleanHowMany(input: unknown): number | null | Err {
  if (input === undefined || input === null || input === '') return null;
  const n = Number(input);
  if (!Number.isInteger(n) || n < 1 || n > 99) return { error: 'Los carros van de 1 a 99' };
  return n;
}
