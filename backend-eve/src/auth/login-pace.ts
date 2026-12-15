// El ritmo de las entradas (hallazgo n.º 66 de docs/seguridad/hallazgos.md).
//
// Revisar una clave (bcrypt) ocupa uno de los 4 hilos de trabajo de Node: el servidor revisa unas 57 por segundo. Antes,
// con un usuario que no existe se revisaba una clave de mentira para que la respuesta tardara lo mismo (n.º 17); así,
// muchos intentos con usuarios inventados llenaban esos hilos y todos los que entraban de verdad hacían fila (con 600 a
// la vez, 11 s). Ahora:
// - con un usuario que no existe se espera lo que suele tardar una revisión de verdad (la mediana de las últimas), sin
//   hacer el cálculo: sigue sin notarse qué usuarios existen y no ocupa los hilos;
// - y como así cada intento falso sale barato, se revisan como mucho LOGIN_AT_ONCE entradas a la vez en todo el servidor
//   (las demás esperan en fila, en orden). Eso pone un techo a lo que muchos intentos le pueden cargar a la base y al
//   servidor, sin dejar de atender a los que ya están adentro.
import * as bcrypt from 'bcrypt';
import { Turns } from '../shared/turns.js';

export const LOGIN_AT_ONCE = Math.max(1, Math.floor(Number(process.env.LOGIN_AT_ONCE) || 32));
// Hallazgo n.º 70: la fila era una sola para todas las campañas, sin tope de los que esperan y sin soltar a quien ya se
// fue; alguien sin cuenta, con muchos intentos seguidos, la llenaba y los de verdad no lograban entrar. Ahora:
// - los turnos se reparten por conexión (la de cada intento, ver client-connection.ts): uno de cada conexión por
//   vuelta, así los muchos intentos de una no hacen esperar a las demás;
// - quien cierra la pantalla mientras espera sale de la fila sin gastar turno;
// - y hay tope de cuántos esperan (en total y por conexión): con más, LOGIN_BUSY enseguida.
// Holgados: 1.000 personas entrando en 5 minutos (el pico del día de elecciones) casi nunca hacen fila, y una oficina
// con muchos en la misma red no llega a 100 esperando a la vez.
export const LOGIN_WAITING = 2_000;
export const LOGIN_WAITING_PER_CONNECTION = 100;
export const LOGIN_TURNS = new Turns(LOGIN_AT_ONCE, { waiting: LOGIN_WAITING, perOwner: LOGIN_WAITING_PER_CONNECTION });
export const LOGIN_BUSY = 'Hay muchas personas entrando en este momento. Espera unos segundos y vuelve a intentar.';

const KEEP = 50;
const recent: number[] = [];
let warming: Promise<void> | null = null;

// Revisar una clave de verdad, y anotar cuánto tardó (con su espera por un hilo libre)
export async function checkPassword(plain: string, hash: string): Promise<boolean> {
  const started = performance.now();
  try {
    return await bcrypt.compare(plain, hash);
  } finally {
    recent.push(performance.now() - started);
    if (recent.length > KEEP) recent.shift();
  }
}

// Lo que suele tardar revisar una clave: la mediana de las últimas
export function typicalCheckMs(): number {
  if (recent.length === 0) return 0;
  const sorted = [...recent].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// Esperar lo que tarda revisar una clave, sin revisarla. Al arrancar, sin medidas todavía, revisa una de mentira una
// sola vez (con el mismo costo que las de verdad) para tener la primera.
export async function pretendCheck(): Promise<false> {
  if (recent.length === 0) {
    warming ??= bcrypt
      .hash('eve-usuario-que-no-existe', 10)
      .then((hash) => checkPassword('x', hash))
      .then(() => undefined)
      .finally(() => (warming = null));
    await warming;
  }
  const ms = typicalCheckMs() * (0.9 + Math.random() * 0.2);
  await new Promise((resolve) => setTimeout(resolve, ms));
  return false;
}

// Para las pruebas: empezar sin medidas
export function forgetCheckTimes() {
  recent.length = 0;
}
