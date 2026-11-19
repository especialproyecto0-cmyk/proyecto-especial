// Cifrar contraseñas de a varias sin trabar las entradas (docs/contexto.md, punto 58).
// bcrypt corre en los hilos de trabajo de Node (4, si no se cambia UV_THREADPOOL_SIZE): los
// mismos que usan las entradas (revisar la contraseña), comprimir las respuestas y leer
// archivos. Antes, generar credenciales en bloque los ocupaba todos a la vez: con 200
// cuentas, cada entrada a EVE esperaba 4 s; con 3.000, cerca de un minuto. Aquí las de a
// varias van de a HASH_AT_ONCE en todo el servidor (aunque sean dos Admin a la vez): siempre
// quedan hilos libres para los demás.
import * as bcrypt from 'bcrypt';

export const PASSWORD_ROUNDS = 10;
export const HASH_AT_ONCE = Math.max(1, Math.floor(Number(process.env.BULK_HASH_AT_ONCE) || 2));

let running = 0;
const waiting: Array<() => void> = [];

// Un turno: al soltarlo pasa directo al que espera (si no, otro podría colarse en medio)
async function slot(): Promise<() => void> {
  if (running < HASH_AT_ONCE) running++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = waiting.shift();
    if (next) next();
    else running--;
  };
}

// Las contraseñas cifradas, en el mismo orden
export async function hashMany(passwords: readonly string[]): Promise<string[]> {
  const hashes: string[] = Array.from({ length: passwords.length }, () => '');
  let next = 0;
  const worker = async () => {
    while (next < passwords.length) {
      const i = next++;
      const release = await slot();
      try {
        hashes[i] = await bcrypt.hash(passwords[i], PASSWORD_ROUNDS);
      } finally {
        release();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(HASH_AT_ONCE, passwords.length) }, worker));
  return hashes;
}

// Para las pruebas: cuántas se están cifrando ahora
export const hashingNow = () => running;
