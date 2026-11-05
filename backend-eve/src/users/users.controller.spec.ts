import { describe, it, expect, vi } from 'vitest';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { SecurityCodeGuard } from '../tenancy/security-code.guard.js';

describe('UsersController', () => {
  it('should be defined', () => {
    const controller = new UsersController({} as unknown as UsersService, {} as never, {} as never);
    expect(controller).toBeDefined();
  });

  // «BORRAR CREDENCIALES»: como los demás borrados grandes
  it('borrar todas las credenciales pide el código de seguridad y deja un respaldo antes', () => {
    const handler = UsersController.prototype.deleteAllAccess;
    expect(Reflect.getMetadata('__guards__', handler)).toContain(SecurityCodeGuard);
    expect(Reflect.getMetadata('eve:backup-before', handler)).toBe('Borrar credenciales');
    expect(Reflect.getMetadata('roles', handler)).toEqual(['admin']);
  });

  it('borra todas las cuentas menos las de Admin en una sola orden y dice cuántas', async () => {
    const execute = vi.fn().mockResolvedValue({ affected: 916 });
    const where = vi.fn().mockReturnValue({ execute });
    const qb = { delete: () => ({ from: () => ({ where }) }) };
    const service = new UsersService({ createQueryBuilder: () => qb } as never, {} as never);
    await expect(service.deleteAllAccess()).resolves.toEqual({ deleted: 916 });
    expect(where).toHaveBeenCalledWith('role <> :admin', { admin: 'admin' });
  });
});
