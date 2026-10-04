import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { schemaFor, tenantTableNames } from './entities.js';
import { PlatformAdmin } from './platform-admin.entity.js';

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
}
