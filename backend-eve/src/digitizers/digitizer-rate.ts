// Freno para lo que le deja a un digitador consultar mucho de una vez: «revisar
// cédula», «anotar cruce» y revisar el Excel de «Sin internet». Digitando a mano
// nadie se acerca; sirve para que nadie saque, cédula por cédula, de qué líder
// es cada afiliado de la campaña. Por campaña y usuario, en la memoria de cada
// servidor (con 2 servidores, a lo sumo el doble: igual muy por encima de lo
// humano). Cada vez que frena a alguien queda anotado una vez (ver
// DigitizerAlert) y el Admin lo ve en su tarjeta.

export type RateKind = 'check' | 'cross' | 'excel';

export interface RateLimit {
  max: number;
  windowMs: number;
  message: string;
}

export const RATE_LIMITS: Record<RateKind, RateLimit> = {
  check: { max: 60, windowMs: 60_000, message: 'Vas muy rápido revisando cédulas: espera un minuto y sigue.' },
  cross: { max: 60, windowMs: 60_000, message: 'Vas muy rápido anotando cruces: espera un minuto y sigue.' },
  excel: { max: 10, windowMs: 60 * 60_000, message: 'Ya revisaste 10 archivos en la última hora: espera un rato y vuelve a intentar.' },
};

const SWEEP_EVERY = 1000;
const FORGET_MS = 2 * 60 * 60_000;

// Ventana móvil: cuántas en los últimos windowMs. firstBlock: es la primera
// vez que lo frena en esta racha (para anotarlo una sola vez).
export class RateLimiter {
  private readonly hits = new Map<string, { times: number[]; blocked: boolean }>();
  private count = 0;

  constructor(private readonly now: () => number = Date.now) {}

  hit(key: string, { max, windowMs }: Pick<RateLimit, 'max' | 'windowMs'>): { ok: boolean; firstBlock: boolean } {
    const t = this.now();
    const entry = this.hits.get(key) ?? { times: [], blocked: false };
    entry.times = entry.times.filter((at) => t - at < windowMs);
    this.hits.set(key, entry);
    if (entry.times.length >= max) {
      const firstBlock = !entry.blocked;
      entry.blocked = true;
      return { ok: false, firstBlock };
    }
    entry.times.push(t);
    entry.blocked = false;
    if (++this.count % SWEEP_EVERY === 0) this.sweep(t);
    return { ok: true, firstBlock: false };
  }

  // Que no crezca: se olvida a quien lleva rato sin consultar
  private sweep(t: number) {
    for (const [key, entry] of this.hits) if (!entry.times.length || t - entry.times[entry.times.length - 1] > FORGET_MS) this.hits.delete(key);
  }

  get size() {
    return this.hits.size;
  }
}
