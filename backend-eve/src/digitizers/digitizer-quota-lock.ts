import type { DataSource } from 'typeorm';

// El cupo de digitadores se revisa y se usa de a uno por campaña: antes, varios pedidos a la vez (dos pestañas, o el
// mismo botón repetido) contaban los mismos digitadores y pasaban todos; con cupo de 2 salían 8 (por validar n.º 3 de
// la fase 4). Un candado de Postgres por campaña: sirve también con varios servidores y se suelta solo al terminar,
// bien o con error. Lo usan crear un digitador y recuperarlo de «Eliminados».
export const DIGITIZER_QUOTA_LOCK = 724_394;

export async function oneAtATimeInQuota<T>(db: Pick<DataSource, 'transaction'> | undefined, campaignId: number, work: () => Promise<T>): Promise<T> {
  if (!db?.transaction) return work();
  return db.transaction(async (m) => {
    await m.query('SELECT pg_advisory_xact_lock($1, $2)', [DIGITIZER_QUOTA_LOCK, campaignId]);
    return work();
  });
}
