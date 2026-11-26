// Postgres, con el usuario «vigia» (rol pg_monitor): ve las estadísticas pero no puede leer las tablas, así que nunca
// ve datos de personas. Tampoco se manda el texto de ninguna consulta: solo cuántas y cuánto tardan.
import pg from 'pg'

const SQL = `
SELECT current_setting('max_connections')::int AS max,
       current_setting('superuser_reserved_connections')::int AS reservadas,
       (SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend')::int AS conexiones,
       (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock')::int AS esperando,
       (SELECT coalesce(max(extract(epoch FROM now() - query_start)), 0) FROM pg_stat_activity WHERE wait_event_type = 'Lock')::float AS espera_max,
       (SELECT coalesce(max(extract(epoch FROM now() - query_start)), 0) FROM pg_stat_activity
         WHERE backend_type = 'client backend' AND state = 'active' AND pid <> pg_backend_pid()
           AND query NOT ILIKE 'CREATE INDEX%')::float AS consulta_max,
       pg_database_size(current_database())::bigint AS base_bytes,
       (SELECT coalesce(sum(size), 0) FROM pg_ls_waldir())::bigint AS diario_bytes,
       (SELECT deadlocks FROM pg_stat_database WHERE datname = current_database())::bigint AS deadlocks`

const MB = 1024 * 1024
const n = (x, d = 0) => Number(x).toLocaleString('es-CO', { maximumFractionDigits: d })

export function crearPostgres(url, { limites }, { Pool = pg.Pool } = {}) {
  const pool = new Pool({
    connectionString: url,
    max: 1,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 60_000,
    statement_timeout: 10_000,
    application_name: 'eve-vigia',
  })
  pool.on('error', () => {}) // una conexión que se cae se vuelve a abrir en la próxima vuelta
  let deadlocksAntes = null

  return {
    id: 'postgres',
    nombre: 'Postgres',
    cerrar: () => pool.end(),
    async leer() {
      const [r] = (await pool.query(SQL)).rows
      const disponibles = Math.max(1, r.max - r.reservadas)
      const pct = (r.conexiones / disponibles) * 100
      const deadlocks = Number(r.deadlocks ?? 0)
      const nuevos = deadlocksAntes == null ? 0 : Math.max(0, deadlocks - deadlocksAntes)
      deadlocksAntes = deadlocks
      return {
        datos: { baseMb: Number(r.base_bytes) / MB, diarioMb: Number(r.diario_bytes) / MB },
        lecturas: [
          {
            id: 'pg.conexiones',
            nombre: 'Conexiones a Postgres',
            unidad: '%',
            valor: pct,
            detalle: `${r.conexiones} de ${disponibles} (${n(pct)} %)`,
            ...limites.conexiones,
          },
          {
            id: 'pg.bloqueo',
            nombre: 'Consultas esperando un bloqueo',
            valor: r.espera_max,
            detalle: r.esperando ? `${r.esperando} esperando; la que más lleva ${n(r.espera_max)} s` : 'ninguna',
            ...limites.bloqueo,
          },
          {
            id: 'pg.consulta',
            nombre: 'La consulta más larga',
            valor: r.consulta_max,
            detalle: r.consulta_max ? `lleva ${n(r.consulta_max)} s` : 'ninguna corriendo',
            ...limites.consulta,
          },
          {
            id: 'pg.deadlocks',
            nombre: 'Bloqueos mutuos (deadlocks)',
            valor: nuevos,
            aviso: 1,
            detalle: nuevos ? `${nuevos} en el último minuto` : 'ninguno',
          },
        ],
      }
    },
  }
}
