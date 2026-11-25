// El usuario es único de verdad entre todas las campañas (hallazgo n.º 8 de docs/seguridad/hallazgos.md).
//
// El login encuentra la campaña por el usuario (TenancyService.locateUsername), así que dos cuentas con el mismo
// usuario en dos campañas no pueden existir: la segunda no podría entrar. Antes eso solo lo cuidaba quien generaba el
// usuario, mirando las otras campañas un momento antes de guardar: dos campañas creando cuentas al mismo tiempo podían
// sacar el mismo, y una ruta vieja (POST /users, ya quitada) no miraba nada.
//
// Ahora lo cuida la base: public.username_owners dice de qué campaña es cada usuario, y cada vez que se guarda una
// cuenta (users) o una cuenta eliminada (removed_users) de una campaña, un trigger lo aparta para ella en la misma
// transacción. Si ya es de otra, la base no deja guardar (unique_violation con la restricción eve_username_taken). Dos
// campañas a la vez: la segunda espera a que la primera termine y ahí ve que ya no está libre.
//
// Un usuario apartado no se suelta: ni al eliminar la cuenta (punto 49: vuelve con su mismo usuario) ni al borrar la
// campaña (si se restaura, sus cuentas vuelven sin chocar con nadie). A otra persona con el mismo nombre se le pone un
// número al final, como siempre. 0 es el Super Admin.

export const USERNAME_TAKEN_CONSTRAINT = 'eve_username_taken';
export const USERNAME_TAKEN_MESSAGE = 'Otra campaña acaba de tomar ese usuario. Vuelve a intentarlo: EVE le pone otro.';
export const PLATFORM_OWNER = 0;

interface Db {
  query(sql: string, params?: unknown[]): Promise<any>;
}
// La conexión principal (DataSource): lo que va con el candado, en una transacción de una sola conexión
interface MainDb extends Db {
  transaction<T>(fn: (m: Db) => Promise<T>): Promise<T>;
}

// Su propio candado: dos servidores que arrancan a la vez no chocan. Ojo: un número que no use nadie más. Con el
// 724_362 (el del índice de búsqueda, que arma sus índices CONCURRENTLY con el candado tomado) se bloqueaban entre sí
// al arrancar y el servidor no subía.
const REGISTRY_LOCK = 724_393;
const TRIGGER = 'eve_claim_username';
const GUARDED_TABLES = ['users', 'removed_users'];

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

export const REGISTRY_SQL = `
CREATE TABLE IF NOT EXISTS public.username_owners (
  username varchar PRIMARY KEY,
  "campaignId" integer NOT NULL,
  "claimedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public.${TRIGGER}() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE
  cid integer := TG_ARGV[0]::integer;
  owner integer;
BEGIN
  IF NEW.username IS NULL OR (TG_OP = 'UPDATE' AND NEW.username IS NOT DISTINCT FROM OLD.username) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.username_owners (username, "campaignId") VALUES (NEW.username, cid) ON CONFLICT (username) DO NOTHING;
  SELECT o."campaignId" INTO owner FROM public.username_owners o WHERE o.username = NEW.username;
  IF owner IS DISTINCT FROM cid THEN
    RAISE EXCEPTION 'Ese usuario ya es de otra campaña' USING ERRCODE = 'unique_violation', CONSTRAINT = '${USERNAME_TAKEN_CONSTRAINT}';
  END IF;
  RETURN NEW;
END
$fn$;`;

// Una vez por proceso: la tabla y la función (la pide cada campaña antes de poner sus triggers)
let registryReady: Promise<void> | null = null;
export function ensureUsernameRegistry(main: MainDb): Promise<void> {
  registryReady ??= main
    .transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock($1)', [REGISTRY_LOCK]);
      await m.query(REGISTRY_SQL);
    })
    .catch((err: unknown) => {
      registryReady = null; // reintentar en la próxima
      throw err;
    });
  return registryReady;
}

// Para las pruebas
export function resetUsernameRegistryForTests() {
  registryReady = null;
}

// Aparta los usuarios que ya tiene la campaña y le pone los triggers a sus tablas de cuentas. Devuelve cuántos de sus
// usuarios ya eran de otra campaña (de antes de esto; se quedan como están, la otra los tiene primero).
export async function guardCampaignUsernames(main: MainDb, campaignId: number, schema: string): Promise<{ conflicts: number }> {
  await ensureUsernameRegistry(main);
  return main.transaction(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock($1)', [REGISTRY_LOCK]);
    return guardInTransaction(db, campaignId, schema);
  });
}

async function guardInTransaction(db: Db, campaignId: number, schema: string): Promise<{ conflicts: number }> {
  const s = quote(schema);
  const accounts = GUARDED_TABLES.map((t) => `SELECT username FROM ${s}.${quote(t)} WHERE username IS NOT NULL`).join(' UNION ');
  await db.query(
    `INSERT INTO public.username_owners (username, "campaignId") SELECT username, $1 FROM (${accounts}) u ON CONFLICT (username) DO NOTHING`,
    [campaignId],
  );
  const [{ n }] = (await db.query(
    `SELECT count(*)::int AS n FROM (${accounts}) u JOIN public.username_owners o USING (username) WHERE o."campaignId" <> $1`,
    [campaignId],
  )) as Array<{ n: number }>;
  const existing = new Set(
    ((await db.query(
      `SELECT c.relname AS t FROM pg_trigger tr JOIN pg_class c ON c.oid = tr.tgrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace
        WHERE ns.nspname = $1 AND tr.tgname = $2`,
      [schema, TRIGGER],
    )) as Array<{ t: string }>).map((r) => r.t),
  );
  for (const table of GUARDED_TABLES.filter((t) => !existing.has(t)))
    await db.query(
      `CREATE TRIGGER ${TRIGGER} BEFORE INSERT OR UPDATE OF username ON ${s}.${quote(table)}
         FOR EACH ROW EXECUTE FUNCTION public.${TRIGGER}('${Number(campaignId)}')`,
    );
  return { conflicts: n };
}

// El usuario del Super Admin también queda apartado. false: ya era de una campaña.
export async function claimPlatformUsername(db: MainDb, username: string): Promise<boolean> {
  await ensureUsernameRegistry(db);
  await db.query(`INSERT INTO public.username_owners (username, "campaignId") VALUES ($1, $2) ON CONFLICT (username) DO NOTHING`, [
    username,
    PLATFORM_OWNER,
  ]);
  const rows = (await db.query(`SELECT "campaignId" AS c FROM public.username_owners WHERE username = $1`, [username])) as Array<{
    c: number;
  }>;
  return rows[0]?.c === PLATFORM_OWNER;
}

// ¿Este error es «ese usuario ya es de otra campaña»?
export const isUsernameTakenError = (err: unknown): boolean => {
  const e = err as { code?: unknown; constraint?: unknown; driverError?: { code?: unknown; constraint?: unknown } } | null;
  const code = e?.code ?? e?.driverError?.code;
  const constraint = e?.constraint ?? e?.driverError?.constraint;
  return code === '23505' && constraint === USERNAME_TAKEN_CONSTRAINT;
};
