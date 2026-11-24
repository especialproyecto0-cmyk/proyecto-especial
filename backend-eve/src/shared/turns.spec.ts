import { describe, it, expect } from 'vitest';
import { Turns } from './turns.js';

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
});
