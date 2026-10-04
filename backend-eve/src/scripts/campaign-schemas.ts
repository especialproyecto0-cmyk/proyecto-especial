import type { Client } from 'pg';

// Los scripts (npm run import:censo / import:puestos) corren desde tu PC
// contra la base directo, sin pasar por el backend: tienen que saber dónde
// están los afiliados. Con campañas, cada una tiene su schema (campaign_<id>);
// en una base de antes de las campañas, todo sigue en public.
export async function campaignSchemas(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ exists: string | null }>(`SELECT to_regclass('public.campaigns') AS exists`);
  if (!rows[0]?.exists) return ['public'];
  const campaigns = await client.query<{ id: number }>('SELECT id FROM public.campaigns ORDER BY id');
  return campaigns.rows.map((c) => `campaign_${Number(c.id)}`);
}
