import { Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { schemaFor, tenantTableNames } from './entities.js';
import { PlatformAdmin } from './platform-admin.entity.js';
import { hasTwoFactorKey, TWO_FACTOR_KEY_VAR } from '../auth/secret-box.js';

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

// El Super Admin sale de las variables de entorno (en Railway): si existen y
// no hay uno con ese usuario, se crea; si la contraseña de la variable cambió,
// se actualiza. Sin las variables no se crea nada (y nadie es Super Admin).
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
