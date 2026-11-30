// Cuántos trabajos pesados se arman a la vez en este servidor (hallazgo n.º 24). Los demás esperan su turno en vez
// de armarse todos juntos: así unos pocos pedidos grandes no frenan a las otras campañas ni le suben la memoria al
// servidor sin parar. Es por proceso: con varios servidores, cada uno tiene los suyos.
//
// Hallazgo n.º 65: los turnos se reparten entre dueños (la campaña de cada pedido), uno de cada uno por vuelta, así
// los muchos pedidos de una campaña no hacen esperar a las demás; el trabajo de quien ya se fue no se arma (signal);
// y hay un tope de cuántos esperan (en total y por dueño): con más, TurnsBusy enseguida.
export class TurnsBusy extends Error {
  constructor() {
    super('Hay demasiados trabajos esperando su turno');
  }
}

// Quien lo pidió se fue antes de que le tocara (cerró la pantalla o la conexión): no se arma
export class TurnLeft extends Error {
  constructor() {
    super('Quien lo pidió ya no está esperando');
  }
}

export interface TurnLimits {
  waiting?: number; // cuántos pueden esperar en total
  perOwner?: number; // y cuántos de un mismo dueño
}

export interface TurnOptions {
  owner?: string; // de quién es (la campaña): los turnos se reparten entre dueños
  signal?: AbortSignal; // se aborta si quien lo pidió se va
}

interface Ticket {
  owner: string;
  go: () => void;
}

export class Turns {
  private running = 0;
  // Los que esperan, por dueño y en orden de llegada. El orden del Map es el de la vuelta: el dueño que recibe un
  // turno pasa al final.
  private readonly queues = new Map<string, Ticket[]>();
  private waitingCount = 0;

  constructor(
    private readonly max: number,
    private readonly limits: TurnLimits = {},
  ) {}

  async run<T>(work: (signal?: AbortSignal) => Promise<T>, options: TurnOptions = {}): Promise<T> {
    await this.enter(options.owner ?? '', options.signal);
    try {
      // Le tocó, pero ya se había ido: no se arma
      if (options.signal?.aborted) throw new TurnLeft();
      return await work(options.signal);
    } finally {
      this.leave();
    }
  }

  // Para las pruebas y los registros: cuántos se están armando y cuántos esperan
  get state(): { running: number; waiting: number } {
    return { running: this.running, waiting: this.waitingCount };
  }

  private enter(owner: string, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(new TurnLeft());
    if (this.running < this.max) {
      this.running++;
      return Promise.resolve();
    }
    const queue = this.queues.get(owner) ?? [];
    if (this.limits.waiting !== undefined && this.waitingCount >= this.limits.waiting) return Promise.reject(new TurnsBusy());
    if (this.limits.perOwner !== undefined && queue.length >= this.limits.perOwner) return Promise.reject(new TurnsBusy());

    return new Promise<void>((resolve, reject) => {
      const left = () => {
        // Se fue mientras esperaba: sale de la fila sin gastar turno
        if (this.remove(ticket)) reject(new TurnLeft());
      };
      const ticket: Ticket = {
        owner,
        go: () => {
          signal?.removeEventListener('abort', left);
          resolve();
        },
      };
      queue.push(ticket);
      if (!this.queues.has(owner)) this.queues.set(owner, queue);
      this.waitingCount++;
      signal?.addEventListener('abort', left, { once: true });
    });
  }

  // El que termina le pasa su turno al siguiente dueño de la vuelta (running no cambia)
  private leave() {
    for (const [owner, queue] of this.queues) {
      const next = queue.shift();
      this.queues.delete(owner);
      if (queue.length > 0) this.queues.set(owner, queue);
      if (!next) continue;
      this.waitingCount--;
      next.go();
      return;
    }
    this.running--;
  }

  private remove(ticket: Ticket): boolean {
    const queue = this.queues.get(ticket.owner);
    const at = queue?.indexOf(ticket) ?? -1;
    if (!queue || at < 0) return false;
    queue.splice(at, 1);
    if (queue.length === 0) this.queues.delete(ticket.owner);
    this.waitingCount--;
    return true;
  }
}
