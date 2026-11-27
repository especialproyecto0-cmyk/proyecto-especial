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
// Solo para las campañas que hoy existen; una campaña eliminada que vuelve, vuelve como estaba (no hay un «hoy»).
// Todo dentro de la transacción de restaurar: si algo falla, no cambia nada.

export async function saveAccessOfToday(
  qr: QueryRunner,
  campaignIds: number[],
): Promise<void> {
  await qr.query(
    `CREATE TEMP TABLE restore_access (campaign int, username text, "passwordHash" text, "helperSecret" text,
       "sessionVersion" int, "suspendedAt" timestamp, "accessUntil" timestamptz) ON COMMIT DROP`,
  );
  await qr.query(
    `CREATE TEMP TABLE restore_two_factor (campaign int, username text, "totpSecret" text, "totpPendingSecret" text,
       "enabledAt" timestamptz, "totpLastStep" int, "recoveryCodes" jsonb) ON COMMIT DROP`,
  );
  for (const id of campaignIds) {
    const s = ident(schemaFor(id));
    await qr.query(
      `INSERT INTO restore_access
       SELECT $1, username, "passwordHash", "helperSecret", "sessionVersion", "suspendedAt", "accessUntil" FROM ${s}.users`,
      [id],
    );
    await qr.query(
      `INSERT INTO restore_two_factor
       SELECT $1, u.username, f."totpSecret", f."totpPendingSecret", f."enabledAt", f."totpLastStep", f."recoveryCodes"
         FROM ${s}.admin_two_factor f JOIN ${s}.users u ON u.id = f."userId"`,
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
  // Las que hoy existen: lo de entrar de hoy (la versión de sesión nunca baja: un pase viejo no vuelve a servir)
  await qr.query(
    `UPDATE ${s}.users u
        SET "passwordHash" = k."passwordHash", "helperSecret" = k."helperSecret",
            "sessionVersion" = GREATEST(u."sessionVersion", k."sessionVersion"),
            "suspendedAt" = k."suspendedAt", "accessUntil" = k."accessUntil"
       FROM restore_access k
      WHERE k.campaign = $1 AND k.username = u.username`,
    [id],
  );
  // Las que hoy no están: suspendidas (menos el Admin) y con sus sesiones cerradas
  await qr.query(
    `UPDATE ${s}.users u
        SET "suspendedAt" = CASE WHEN u.role = 'admin' THEN u."suspendedAt" ELSE COALESCE(u."suspendedAt", now()) END,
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
}
