import { describe, expect, it, vi } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { BackupsService } from './backups.service.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';

// Hallazgo n.º 71: el freno de un respaldo cada 2 minutos se anotaba al terminar el respaldo; varios borrados pedidos a
// la vez armaban cada uno su respaldo completo al mismo tiempo, y con una campaña grande eso agotaba las conexiones a
// la base y la memoria del servidor para todas las campañas.
describe('el respaldo antes de un borrado grande', () => {
  function service() {
    const backups = new BackupsService({} as TenancyService, {} as DataSource);
    let running = 0;
    let most = 0;
    const done: Array<() => void> = [];
    const create = vi.spyOn(backups, 'create').mockImplementation(
      () =>
        new Promise((resolve) => {
          running++;
          most = Math.max(most, running);
          done.push(() => {
            running--;
            resolve({} as never);
          });
        }),
    );
    const finishAll = async () => {
      while (done.length > 0) {
        done.shift()!();
        await new Promise((r) => setImmediate(r));
      }
    };
    return { backups, create, finishAll, most: () => most };
  }

  it('varios borrados a la vez de la misma campaña comparten un solo respaldo', async () => {
    const { backups, create, finishAll } = service();
    const all = Promise.all(
      Array.from({ length: 5 }, () =>
        backups.beforeAction(7, 'Borrar TODO', 'admin'),
      ),
    );
    await new Promise((r) => setImmediate(r));
    expect(create).toHaveBeenCalledTimes(1);
    await finishAll();
    await expect(all).resolves.toHaveLength(5);
    // Y en los 2 minutos siguientes ya no arma otro
    await backups.beforeAction(7, 'Borrar TODO', 'admin');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('en todo el servidor se arman como mucho dos a la vez', async () => {
    const { backups, create, finishAll, most } = service();
    const all = Promise.all(
      [11, 12, 13, 14].map((id) =>
        backups.beforeAction(id, 'Borrar TODO', 'admin'),
      ),
    );
    await new Promise((r) => setImmediate(r));
    expect(create).toHaveBeenCalledTimes(2);
    await finishAll();
    await finishAll();
    await all;
    expect(create).toHaveBeenCalledTimes(4);
    expect(most()).toBe(2);
  });

  it('si el respaldo no se pudo guardar, ninguno de los que esperaban borra nada', async () => {
    const backups = new BackupsService({} as TenancyService, {} as DataSource);
    vi.spyOn(backups, 'create').mockRejectedValue(new Error('sin espacio'));
    const results = await Promise.allSettled(
      [1, 2, 3].map(() => backups.beforeAction(21, 'Borrar TODO', 'admin')),
    );
    for (const r of results) {
      expect(r.status).toBe('rejected');
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(
        ServiceUnavailableException,
      );
    }
  });
});
