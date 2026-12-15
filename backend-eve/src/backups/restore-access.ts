import type { QueryRunner } from 'typeorm';
import { schemaFor } from '../tenancy/entities.js';

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

// Restaurar deja los datos como estaban en el respaldo, pero lo de entrar se queda como está hoy (por validar n.º 4
// de la fase 4). Antes volvía todo lo de ese momento: una contraseña que se cambió después (por ejemplo, porque se
// filtró) volvía a servir y la de hoy no, una cuenta suspendida quedaba activa, una cuenta que se quitó volvía a
// entrar, y volvían la verificación en dos pasos y el código de seguridad de antes.
// - Las cuentas que hoy existen (por su usuario): su contraseña, su suspensión, su plazo y sus dos pasos de hoy.
// - Las que hoy no están (se quitaron después del respaldo): vuelven suspendidas, con sus sesiones cerradas; el Admin
//   las reactiva en Credenciales si deben seguir. El Admin de la campaña no se suspende (nadie podría reactivarlo):
//   vuelve con sus sesiones cerradas.
// - El código de seguridad de la campaña: el de hoy (ver load en backups.service.ts).
// - Hallazgo n.º 72: también lo que dice qué puede hacer cada cuenta que hoy existe sale de hoy y no del archivo: su
//   rol, de quién es ayudante, su punto de transporte y qué digita. Si en el archivo la cuenta es de otra persona,
//   vuelve suspendida (menos el Admin). Y una cuenta que hoy no está vuelve suspendida aunque sea Admin, si la campaña
//   tiene hoy otro Admin activo. Así un respaldo alterado no vuelve Admin a nadie ni mete un Admin nuevo que entre.
// - Hallazgo n.º 179: los avisos al celular, también como hoy. Antes volvían las suscripciones del respaldo, aunque
//   ese navegador ya fuera de una cuenta de otra campaña, y le llegaban los avisos de Transporte de esta. Quedan solo
//   las de los celulares que hoy tienen los avisos de esta campaña (ver dropMovedPushSubscriptions para una campaña
//   eliminada que vuelve).
// Solo para las campañas que hoy existen; una campaña eliminada que vuelve, vuelve como estaba (no hay un «hoy»).
// Todo dentro de la transacción de restaurar: si algo falla, no cambia nada.

export async function saveAccessOfToday(
  qr: QueryRunner,
  campaignIds: number[],
): Promise<void> {
  await qr.query(
    `CREATE TEMP TABLE restore_access (campaign int, username text, "passwordHash" text, "helperSecret" text,
       "sessionVersion" int, "suspendedAt" timestamp, "accessUntil" timestamptz, role text, "personCedula" text,
       "helperOf" text, "transportPointId" int, "digitizerScope" text) ON COMMIT DROP`,
  );
  await qr.query(
    `CREATE TEMP TABLE restore_two_factor (campaign int, username text, "totpSecret" text, "totpPendingSecret" text,
       "enabledAt" timestamptz, "totpLastStep" int, "recoveryCodes" jsonb) ON COMMIT DROP`,
  );
  await qr.query(
    `CREATE TEMP TABLE restore_push (campaign int, endpoint text) ON COMMIT DROP`,
  );
  for (const id of campaignIds) {
    const s = ident(schemaFor(id));
    await qr.query(
      `INSERT INTO restore_access
       SELECT $1, username, "passwordHash", "helperSecret", "sessionVersion", "suspendedAt", "accessUntil", role::text,
              "personCedula", "helperOf", "transportPointId", "digitizerScope" FROM ${s}.users`,
      [id],
    );
    await qr.query(
      `INSERT INTO restore_two_factor
       SELECT $1, u.username, f."totpSecret", f."totpPendingSecret", f."enabledAt", f."totpLastStep", f."recoveryCodes"
         FROM ${s}.admin_two_factor f JOIN ${s}.users u ON u.id = f."userId"`,
      [id],
    );
    await qr.query(
      `INSERT INTO restore_push SELECT $1, endpoint FROM ${s}.push_subscriptions`,
      [id],
    );
  }
}

export async function putBackAccessOfToday(
  qr: QueryRunner,
  id: number,
): Promise<void> {
  const s = ident(schemaFor(id));
  const today = `SELECT 1 FROM restore_access k WHERE k.campaign = $1 AND k.username = u.username`;
  // Si en el archivo la cuenta es de otra persona: suspendida (menos el Admin) y con sus sesiones cerradas. Antes de
  // poner el rol de hoy, para saber si es Admin hoy
  await qr.query(
    `UPDATE ${s}.users u
        SET "suspendedAt" = COALESCE(u."suspendedAt", now()), "sessionVersion" = COALESCE(u."sessionVersion", 0) + 1
       FROM restore_access k
      WHERE k.campaign = $1 AND k.username = u.username AND k.role <> 'admin'
        AND k."personCedula" IS DISTINCT FROM u."personCedula"`,
    [id],
  );
  // Las que hoy existen: lo de entrar y lo que pueden hacer, de hoy (la versión de sesión nunca baja: un pase viejo no
  // vuelve a servir). La suspensión de arriba se queda
  await qr.query(
    `UPDATE ${s}.users u
        SET "passwordHash" = k."passwordHash", "helperSecret" = k."helperSecret",
            "sessionVersion" = GREATEST(u."sessionVersion", k."sessionVersion"),
            "suspendedAt" = CASE WHEN k."personCedula" IS DISTINCT FROM u."personCedula" AND k.role <> 'admin'
                                 THEN u."suspendedAt" ELSE k."suspendedAt" END,
            "accessUntil" = k."accessUntil",
            role = k.role, "helperOf" = k."helperOf", "transportPointId" = k."transportPointId",
            "digitizerScope" = k."digitizerScope"
       FROM restore_access k
      WHERE k.campaign = $1 AND k.username = u.username`,
    [id],
  );
  // Las que hoy no están: suspendidas y con sus sesiones cerradas. El Admin también, si la campaña tiene hoy otro Admin
  // activo (si no, nadie podría entrar a reactivar a nadie)
  await qr.query(
    `UPDATE ${s}.users u
        SET "suspendedAt" = CASE WHEN u.role = 'admin' AND NOT EXISTS (
                                   SELECT 1 FROM ${s}.users a
                                    WHERE a.role = 'admin' AND a."suspendedAt" IS NULL
                                      AND EXISTS (SELECT 1 FROM restore_access k WHERE k.campaign = $1 AND k.username = a.username))
                                 THEN u."suspendedAt" ELSE COALESCE(u."suspendedAt", now()) END,
            "sessionVersion" = COALESCE(u."sessionVersion", 0) + 1
      WHERE NOT EXISTS (${today})`,
    [id],
  );
  // Los dos pasos del Admin, como hoy (si hoy no los tiene, no los tiene)
  await qr.query(
    `DELETE FROM ${s}.admin_two_factor f USING ${s}.users u
      WHERE u.id = f."userId" AND EXISTS (${today})`,
    [id],
  );
  await qr.query(
    `INSERT INTO ${s}.admin_two_factor ("userId", "totpSecret", "totpPendingSecret", "enabledAt", "totpLastStep", "recoveryCodes")
     SELECT u.id, f."totpSecret", f."totpPendingSecret", f."enabledAt", f."totpLastStep", f."recoveryCodes"
       FROM restore_two_factor f JOIN ${s}.users u ON u.username = f.username
      WHERE f.campaign = $1`,
    [id],
  );
  // Los avisos al celular: solo los de los celulares que hoy los tienen en esta campaña
  await qr.query(
    `DELETE FROM ${s}.push_subscriptions p
      WHERE NOT EXISTS (SELECT 1 FROM restore_push k WHERE k.campaign = $1 AND k.endpoint = p.endpoint)`,
    [id],
  );
}

// Una campaña eliminada que vuelve (no hay un «hoy» suyo): se quitan las suscripciones de los celulares que hoy
// tienen los avisos de otra campaña (hallazgo n.º 179).
export async function dropMovedPushSubscriptions(
  qr: QueryRunner,
  id: number,
  otherIds: number[],
): Promise<void> {
  const s = ident(schemaFor(id));
  for (const other of otherIds) {
    if (other === id) continue;
    await qr.query(
      `DELETE FROM ${s}.push_subscriptions p
        WHERE EXISTS (SELECT 1 FROM ${ident(schemaFor(other))}.push_subscriptions o WHERE o.endpoint = p.endpoint)`,
    );
  }
}
