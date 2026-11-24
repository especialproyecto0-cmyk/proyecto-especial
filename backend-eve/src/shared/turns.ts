// Cuántos trabajos pesados se arman a la vez en este servidor (hallazgo n.º 24). Los demás esperan su turno, en el
// orden en que llegaron, en vez de armarse todos juntos: así unos pocos pedidos grandes no frenan a las otras
// campañas ni le suben la memoria al servidor sin parar. Es por proceso: con varios servidores, cada uno tiene los suyos.
export class Turns {
  private running = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly max: number) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    await this.enter();
    try {
      return await work();
    } finally {
      this.leave();
    }
  }

  // Para las pruebas y los registros: cuántos se están armando y cuántos esperan
  get state(): { running: number; waiting: number } {
    return { running: this.running, waiting: this.waiting.length };
  }

  private enter(): Promise<void> {
    if (this.running < this.max) {
      this.running++;
      return Promise.resolve();
    }
    // El que termina le pasa su turno al primero que espera (running no cambia)
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private leave() {
    const next = this.waiting.shift();
    if (next) next();
    else this.running--;
  }
}
