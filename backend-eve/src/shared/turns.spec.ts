import { describe, it, expect } from 'vitest';
import { TurnLeft, Turns, TurnsBusy } from './turns.js';

const later = () => {
  let done!: () => void;
  const promise = new Promise<void>((resolve) => (done = resolve));
  return { promise, done };
};
const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('Turns (hallazgo n.º 24)', () => {
  it('arma como mucho los que dice a la vez y los demás esperan en orden', async () => {
    const turns = new Turns(2);
    const gates = [later(), later(), later(), later()];
    const started: number[] = [];
    const all = gates.map((g, i) =>
      turns.run(async () => {
        started.push(i);
        await g.promise;
        return i;
      }),
    );
    await tick();
    expect(started).toEqual([0, 1]);
    expect(turns.state).toEqual({ running: 2, waiting: 2 });

    gates[1].done();
    await tick();
    expect(started).toEqual([0, 1, 2]);
    expect(turns.state).toEqual({ running: 2, waiting: 1 });

    gates[0].done();
    gates[2].done();
    gates[3].done();
    await expect(Promise.all(all)).resolves.toEqual([0, 1, 2, 3]);
    expect(turns.state).toEqual({ running: 0, waiting: 0 });
  });

  it('un trabajo que falla devuelve su turno', async () => {
    const turns = new Turns(1);
    await expect(turns.run(() => Promise.reject(new Error('falló')))).rejects.toThrow('falló');
    await expect(turns.run(() => Promise.resolve('sigue'))).resolves.toBe('sigue');
    expect(turns.state).toEqual({ running: 0, waiting: 0 });
  });

  // Hallazgo n.º 65: repartidos entre campañas, sin armar lo de quien se fue y con tope de cuántos esperan
  it('reparte los turnos entre dueños: uno de cada uno por vuelta, aunque uno haya pedido muchos', async () => {
    const turns = new Turns(1);
    const first = later();
    const started: string[] = [];
    const job = (name: string, owner: string, gate?: Promise<void>) =>
      turns.run(
        async () => {
          started.push(name);
          await gate;
        },
        { owner },
      );
    const all = [job('a1', 'A', first.promise), job('a2', 'A'), job('a3', 'A'), job('a4', 'A'), job('b1', 'B'), job('c1', 'C'), job('b2', 'B')];
    await tick();
    expect(started).toEqual(['a1']);
    first.done();
    await Promise.all(all);
    expect(started).toEqual(['a1', 'a2', 'b1', 'c1', 'a3', 'b2', 'a4']);
    expect(turns.state).toEqual({ running: 0, waiting: 0 });
  });

  it('si quien lo pidió se va mientras espera, sale de la fila y no se arma', async () => {
    const turns = new Turns(1);
    const first = later();
    let built = 0;
    const busy = turns.run(() => first.promise);
    const left = new AbortController();
    const gone = turns.run(async () => built++, { signal: left.signal });
    const next = turns.run(async () => built++);
    await tick();
    expect(turns.state).toEqual({ running: 1, waiting: 2 });
    left.abort();
    await expect(gone).rejects.toBeInstanceOf(TurnLeft);
    expect(turns.state).toEqual({ running: 1, waiting: 1 });
    first.done();
    await busy;
    await next;
    expect(built).toBe(1);
    expect(turns.state).toEqual({ running: 0, waiting: 0 });
  });

  it('si ya se había ido cuando le toca, no lo arma y le pasa el turno al siguiente', async () => {
    const turns = new Turns(1);
    const left = new AbortController();
    left.abort();
    let built = 0;
    await expect(turns.run(async () => built++, { signal: left.signal })).rejects.toBeInstanceOf(TurnLeft);
    expect(built).toBe(0);
    expect(turns.state).toEqual({ running: 0, waiting: 0 });
  });

  it('con el tope de espera lleno (en total o de un dueño), dice que no enseguida', async () => {
    const turns = new Turns(1, { waiting: 3, perOwner: 2 });
    const first = later();
    const busy = turns.run(() => first.promise, { owner: 'A' });
    const a = [turns.run(async () => 'a1', { owner: 'A' }), turns.run(async () => 'a2', { owner: 'A' })];
    await expect(turns.run(async () => 'a3', { owner: 'A' })).rejects.toBeInstanceOf(TurnsBusy);
    const b = turns.run(async () => 'b1', { owner: 'B' });
    await expect(turns.run(async () => 'c1', { owner: 'C' })).rejects.toBeInstanceOf(TurnsBusy);
    expect(turns.state).toEqual({ running: 1, waiting: 3 });
    first.done();
    await busy;
    await expect(Promise.all([...a, b])).resolves.toEqual(['a1', 'a2', 'b1']);
    expect(turns.state).toEqual({ running: 0, waiting: 0 });
  });
});
