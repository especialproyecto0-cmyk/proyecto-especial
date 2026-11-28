// Quitarle o devolverle el cruce con el censo a una campaña (docs/contexto.md, punto 67; ADR 0018).
// Una campaña sin censo (campaigns."censusEnabled" = false) no tiene puesto, mesa ni localidad en
// ningún afiliado y no puede volver a cruzar hasta que el Super Admin se lo devuelva. Aquí, lo que
// comparten el cruce, quitarlo, integrar y restaurar respaldos.

// Lo que llena el cruce en cada afiliado (ver CensusService.saveBatch)
export const CROSS_COLUMNS = [
  'votingPlaceKey',
  'votingDepartment',
  'votingMunicipality',
  'votingZone',
  'votingLocality',
  'votingPlace',
  'votingAddress',
  'votingTable',
] as const;

// La distancia a pie hasta su puesto (ver transport-walk.service.ts): walkKey lleva dónde queda el puesto. Sin censo
// tampoco se guarda: antes se quedaba al quitarle el censo (por validar n.º 8 de la fase 4). Al devolverle el censo y
// cruzar, se vuelve a medir.
export const WALK_COLUMNS = ['walkMeters', 'walkSeconds', 'walkKey', 'walkAt'] as const;

// Deja al afiliado «Sin cruzar» (y sin la distancia a su puesto)
export const CLEAR_CROSS = `${[...CROSS_COLUMNS, ...WALK_COLUMNS].map((c) => `"${c}" = NULL`).join(', ')}, "crossStatus" = 'not_crossed', "crossedAt" = NULL`;

// Un afiliado que todavía tiene algo del cruce (o la distancia a su puesto)
export const STILL_CROSSED = `("crossStatus" <> 'not_crossed' OR ${[...CROSS_COLUMNS, ...WALK_COLUMNS].map((c) => `"${c}" IS NOT NULL`).join(' OR ')})`;

// Si la campaña tiene el censo, leído de la base en ese momento (no de la lista en memoria, que en
// otro servidor puede ir hasta 10 s atrás). param: el lugar del número de la campaña ($1, $2…).
export const censusOnSql = (param: string) =>
  `COALESCE((SELECT c."censusEnabled" FROM public.campaigns c WHERE c.id = ${param}), true)`;

export const CENSUS_OFF_MESSAGE =
  'Esta campaña no tiene el cruce con el censo. Si lo necesitas, pídelo a soporte.';

export interface Queryable {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

// Si la campaña está sin censo, le quita el cruce a lo que haya entrado con él (gente integrada de
// otra campaña, un respaldo restaurado). Va en la misma transacción que lo que entró, así nunca se
// ve. Con el censo, no hace nada. schema: el nombre ya entre comillas ("campaign_3").
export async function clearCrossIfCensusOff(
  q: Queryable,
  schema: string,
  campaignId: number,
): Promise<void> {
  await q.query(
    `UPDATE ${schema}.affiliates SET ${CLEAR_CROSS} WHERE NOT ${censusOnSql('$1')} AND ${STILL_CROSSED}`,
    [campaignId],
  );
}
