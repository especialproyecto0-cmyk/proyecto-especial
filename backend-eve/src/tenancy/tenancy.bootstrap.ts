import { Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource, Not, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { schemaFor, tenantTableNames } from './entities.js';
import { PlatformAdmin } from './platform-admin.entity.js';
import { hasTwoFactorKey, TWO_FACTOR_KEY_VAR } from '../auth/secret-box.js';
import { claimPlatformUsername } from './username-owners.js';

const logger = new Logger('Campañas');

// Número fijo para el candado de Postgres: si arrancan dos copias del backend
// a la vez (ej. un despliegue nuevo mientras el viejo sigue vivo), solo una
// hace la migración; la otra espera y luego ve que ya está hecha.
const MIGRATION_LOCK = 724_361;

// Primera vez con campañas: los datos de siempre (que estaban en public) pasan
// a ser la Campaña 1. Se MUEVEN las tablas tal cual (ALTER TABLE ... SET
// SCHEMA): no se copia ni se borra ninguna fila, y van con sus índices, llaves
// y secuencias. Todo en una sola transacción — o se mueve todo, o nada.
// Si ya hay campañas, no hace nada (corre en cada arranque).
export async function migrateLegacyIntoFirstCampaign(main: DataSource, tables = tenantTableNames()): Promise<void> {
  await main.transaction(async (m) => {
    await m.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    const [{ count }] = await m.query('SELECT count(*)::int AS count FROM public.campaigns');
    if (count > 0) return;

    const [{ id }] = await m.query(`INSERT INTO public.campaigns (name, type) VALUES ($1, 'concejal') RETURNING id`, ['Campaña principal']);
    const schema = schemaFor(id);
    await m.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);

    const existing: Array<{ tablename: string }> = await m.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1)`,
      [tables],
    );
    for (const { tablename } of existing) {
      await m.query(`ALTER TABLE public."${tablename}" SET SCHEMA "${schema}"`);
    }
    logger.log(
      existing.length > 0
        ? `Datos existentes movidos a la Campaña ${id} (${schema}): ${existing.length} tablas`
        : `Instalación nueva: creada la Campaña ${id} (${schema}) vacía`,
    );
  });
}

// «Cubierto» de cada puesto pasa a ser de cada campaña (punto 55; hallazgo n.º 1 de
// docs/seguridad/hallazgos.md). Lo que estaba marcado en la tabla de puestos (una sola
// para toda la plataforma) se copia a cada campaña que tiene afiliados en ese puesto
// (voting_place_marks), y en la tabla de puestos se apaga. Corre en cada arranque,
// después de abrir las campañas (sus tablas ya existen); una vez hecho, ya no queda
// nada marcado ahí y no hace nada. Si a una campaña le falta la tabla, no copia nada
// y lo intenta en el próximo arranque. Nunca frena el arranque.
const COVERED_LOCK = 724_364;

export async function moveCoveredToCampaigns(main: DataSource): Promise<void> {
  try {
    await main.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock($1)', [COVERED_LOCK]);
      const [{ marked }] = await m.query('SELECT count(*)::int AS marked FROM public.voting_places WHERE covered');
      if (marked === 0) return;
      const campaigns: Array<{ id: number; schema: string; ready: boolean }> = (
        await m.query('SELECT id FROM public.campaigns ORDER BY id')
      ).map((c: { id: number }) => ({ id: c.id, schema: schemaFor(c.id), ready: false }));
      for (const c of campaigns) {
        const [{ ready, exists }] = await m.query(
          `SELECT to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL AS ready, to_regnamespace($3) IS NOT NULL AS exists`,
          [`"${c.schema}".voting_place_marks`, `"${c.schema}".affiliates`, `"${c.schema}"`],
        );
        // Una campaña sin schema no tiene afiliados: no hay nada que pasarle
        if (exists && !ready) {
          logger.warn(`«Cubierto» sigue en la tabla de puestos: a la campaña ${c.id} le falta su tabla. Se intenta en el próximo arranque.`);
          return;
        }
        c.ready = ready;
      }
      let copied = 0;
      for (const c of campaigns.filter((x) => x.ready)) {
        const rows: unknown[] = await m.query(
          `INSERT INTO "${c.schema}".voting_place_marks ("placeKey", covered)
           SELECT vp.key, true FROM public.voting_places vp
            WHERE vp.covered AND EXISTS (SELECT 1 FROM "${c.schema}".affiliates a WHERE a."votingPlaceKey" = vp.key)
           ON CONFLICT ("placeKey") DO NOTHING
           RETURNING 1`,
        );
        copied += rows.length;
      }
      await m.query('UPDATE public.voting_places SET covered = false WHERE covered');
      logger.log(`«Cubierto» pasó a cada campaña: ${marked} puestos marcados en la tabla de puestos, ${copied} marcas copiadas a las campañas`);
    });
  } catch (err) {
    logger.warn(`No se pudo pasar «Cubierto» a cada campaña; se intenta en el próximo arranque: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// El Super Admin sale de las variables de entorno (en Railway): si existen y
// no hay uno con ese usuario, se crea; si la contraseña de la variable cambió,
// se actualiza. Sin las variables no se crea nada (y nadie es Super Admin).
// Hallazgo n.º 74: las campañas sin código de seguridad propio aceptaban el de antes, que está escrito en el programa.
// Ahora cada una que no lo tenga recibe uno al azar de 6 cifras (el Super Admin lo ve en Campañas y se lo da a su
// Admin). Una sola consulta: con varios servidores arrancando a la vez, el segundo ya no encuentra ninguna sin código.
// En los registros va cuántas, nunca el código.
export async function ensureSecurityCodes(main: Pick<DataSource, 'query'>): Promise<number> {
  const res: unknown = await main.query(
    `UPDATE public.campaigns SET "securityCode" = ${RANDOM_CODE_SQL}
      WHERE "securityCode" IS NULL OR btrim("securityCode") = ''`,
  );
  const count = Array.isArray(res) && typeof res[1] === 'number' ? res[1] : 0;
  if (count > 0)
    logger.warn(
      `${count} campaña(s) no tenían código de seguridad propio: se les puso uno nuevo. El Super Admin lo ve en Campañas.`,
    );
  return count;
}

// Un código de 6 cifras al azar, en la base (100000–999999, como al crear una campaña)
export const RANDOM_CODE_SQL = `(100000 + floor(random() * 900000))::int::text`;

export async function ensurePlatformAdmin(main: DataSource): Promise<void> {
  const username = process.env.SUPERADMIN_USERNAME?.trim();
  const password = process.env.SUPERADMIN_PASSWORD;
  if (!username || !password) return;

  const repo = main.getRepository(PlatformAdmin);
  const existing = await repo.findOneBy({ username });
  if (!existing) {
    await repo.save(repo.create({ username, passwordHash: await bcrypt.hash(password, 10) }));
    logger.log(`Super Admin creado: ${username}`);
  } else if (!(await bcrypt.compare(password, existing.passwordHash))) {
    existing.passwordHash = await bcrypt.hash(password, 10);
    await repo.save(existing);
    logger.log(`Contraseña del Super Admin actualizada: ${username}`);
  }

  // Si en Railway se cambió el usuario del Super Admin (por ejemplo, después de una filtración), el de antes deja de
  // existir: ya no le sirven su clave, sus dos pasos ni sus sesiones abiertas (jwt.strategy revisa que siga en la
  // base). Antes seguía entrando como Super Admin (hallazgo n.º 73). Solo queda el de SUPERADMIN_USERNAME. En los
  // registros va cuántos se quitaron, nunca cuáles.
  const removed = await repo.delete({ username: Not(username) });
  if (removed.affected)
    logger.warn(
      `Se quitaron ${removed.affected} usuario(s) del Super Admin que ya no están en SUPERADMIN_USERNAME: ya no pueden entrar.`,
    );

  // Su usuario también queda apartado: ninguna campaña lo puede tomar (hallazgo n.º 8)
  if (!(await claimPlatformUsername(main, username)))
    logger.warn(
      'El usuario del Super Admin (SUPERADMIN_USERNAME) ya es de una cuenta de una campaña: esa cuenta no puede entrar. Cámbiale el usuario a esa cuenta o usa otro para el Super Admin.',
    );

  if (!hasTwoFactorKey())
    logger.warn(
      `Falta ${TWO_FACTOR_KEY_VAR}: la clave de la verificación en dos pasos del Super Admin y las contraseñas de los ayudantes de los coordinadores se guardan con la llave de desarrollo, que está en el código (con una copia de la base se pueden leer). Ponla en Railway (un texto largo al azar) antes de crear ayudantes.`,
    );
  if (existing) await resetTwoFactorIfAsked(repo, existing);
}

// SUPERADMIN_2FA_RESET (cualquier texto, ej. la fecha): apaga la verificación
// en dos pasos del Super Admin, para cuando perdió el celular y los códigos de
// respaldo. Al entrar se le pide activarla otra vez. Se aplica una sola vez por
// valor (se guarda su huella): aunque la variable se quede puesta, no se vuelve
// a apagar en cada reinicio. Igual hay que quitarla después.
export async function resetTwoFactorIfAsked(repo: Repository<PlatformAdmin>, admin: PlatformAdmin, value = process.env.SUPERADMIN_2FA_RESET) {
  const text = value?.trim();
  if (!text) return false;
  const mark = createHash('sha256').update(text).digest('hex');
  if (admin.twoFactorResetMark === mark) return false;
  Object.assign(admin, {
    totpSecret: null,
    totpPendingSecret: null,
    twoFactorEnabledAt: null,
    totpLastStep: null,
    recoveryCodes: [],
    sessionVersion: (admin.sessionVersion ?? 0) + 1,
    twoFactorResetMark: mark,
  });
  await repo.save(admin);
  logger.warn(
    `Verificación en dos pasos del Super Admin apagada por SUPERADMIN_2FA_RESET (${admin.username}). Al entrar, se le pide activarla otra vez. Quita la variable de Railway.`,
  );
  return true;
}
