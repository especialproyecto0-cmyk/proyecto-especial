import { vi } from 'vitest';
import type { Repository } from 'typeorm';

// Repository "de mentira" para las pruebas unitarias de servicios — ninguno
// de los métodos hace nada de verdad, solo evita que el constructor del
// servicio truene por recibir undefined donde espera un Repository de
// TypeORM. Para pruebas de comportamiento (no solo "should be defined"),
// sobreescribe el método puntual con vi.fn().mockResolvedValue(...) sobre lo
// que devuelva esta función. El genérico es la ENTIDAD (ej. Person), igual
// que Repository<Person> — no hace falta pasarle Repository<Person> a mano.
export function mockRepository<Entity extends object = object>(): Repository<Entity> {
  return {
    find: vi.fn(),
    findOne: vi.fn(),
    findOneBy: vi.fn(),
    findBy: vi.fn(),
    existsBy: vi.fn(),
    save: vi.fn(),
    insert: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    count: vi.fn(),
    createQueryBuilder: vi.fn(),
    manager: { query: vi.fn() },
  } as unknown as Repository<Entity>;
}
