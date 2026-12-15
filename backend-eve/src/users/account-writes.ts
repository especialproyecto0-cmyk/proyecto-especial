import { NotFoundException } from '@nestjs/common';
import {
  In,
  type FindOptionsWhere,
  type QueryDeepPartialEntity,
  type Repository,
} from 'typeorm';
import type { User } from './user.entity.js';
import { sumInParts } from '../shared/in-parts.js';

// Cambiar una cuenta que ya se leyó (clave nueva, suspender, reactivar, plazo). Antes se guardaba con `save`: si otra
// persona la quitaba entre la lectura y el guardado, TypeORM no la encontraba y la volvía a crear, con su clave nueva
// y sin pasar por «Eliminados» (hallazgo n.º 95). Con `update` solo cambia la fila que sigue ahí.
export type AccountChange = QueryDeepPartialEntity<User>;

// La versión de sesión sube en la base (no con el número que se leyó): dos cambios a la vez la suben los dos
export const NEXT_SESSION = () => '"sessionVersion" + 1';

// Una cuenta: si ya no está, quien la cambiaba lo sabe (gone es el mensaje de la pantalla)
export async function updateAccount(
  repo: Repository<User>,
  id: number,
  change: AccountChange,
  gone: string,
): Promise<void> {
  if (!(await accountUpdated(repo, id, change)))
    throw new NotFoundException(gone);
}

// Igual, pero dice si se cambió (para las listas que siguen con las demás)
export async function accountUpdated(
  repo: Repository<User>,
  id: number,
  change: AccountChange,
): Promise<boolean> {
  const result = await repo.update({ id }, change);
  return (result?.affected ?? 0) > 0;
}

// Varias con el mismo cambio (suspender, reactivar, plazo), de a partes: cuántas se cambiaron de verdad
export async function updateAccounts(
  repo: Repository<User>,
  ids: readonly number[],
  change: AccountChange,
  where: FindOptionsWhere<User> = {},
): Promise<number> {
  return sumInParts(
    ids,
    async (part) =>
      (await repo.update({ ...where, id: In(part) }, change))?.affected,
  );
}
