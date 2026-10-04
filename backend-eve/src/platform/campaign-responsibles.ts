import { DataSource } from 'typeorm';
import { schemaFor } from '../tenancy/entities.js';

export interface CampaignResponsible {
  username: string;
  name: string | null;
}

// El responsable de cada campaña (su primer Admin, el mismo al que "Nueva
// contraseña" le cambia la clave): su usuario y su nombre, para mostrarlos
// debajo del nombre de la campaña en el panel del Super Admin.
export async function campaignResponsibles(main: DataSource, campaigns: Array<{ id: number }>): Promise<Map<number, CampaignResponsible>> {
  if (campaigns.length === 0) return new Map();
  const rows: Array<{ id: number; username: string; name: string | null }> = await main.query(
    campaigns
      .map((c) => {
        const s = `"${schemaFor(c.id)}"`;
        return `(SELECT ${c.id} AS id, u.username,
                        NULLIF(TRIM(COALESCE(p."firstName", '') || ' ' || COALESCE(p."lastName", '')), '') AS name
                   FROM ${s}.users u LEFT JOIN ${s}.persons p ON p.cedula = u."personCedula"
                  WHERE u.role = 'admin' ORDER BY u.id LIMIT 1)`;
      })
      .join(' UNION ALL '),
  );
  return new Map(rows.map((r) => [Number(r.id), { username: r.username, name: r.name }]));
}
