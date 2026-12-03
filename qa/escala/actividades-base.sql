-- Actividades con los líderes (docs/contexto.md, punto 64) en la base grande de prueba (la de jornada-base.sql,
-- campaign_1 de evecarga, nunca la real), para medirlas con el chequeo de escala (pantallas.mjs).
-- Se corre DESPUÉS de jornada-base.sql y de prender el servidor una vez sobre esa base (el servidor arma las tablas
-- nuevas). Se puede correr otra vez: deja siempre lo mismo.
-- Uso: psql <base grande local> -f escala/actividades-base.sql
--
-- - «ANCHETAS DICIEMBRE» (abierta, la entregan coordinadores y pedagogos, a todos): 2.100 de los 3.000 líderes ya la
--   tienen, 1.800 por su coordinador y 300 por un pedagogo; una nota cada tanto, en los últimos 20 días.
-- - «CAMISETAS OCTUBRE» (cerrada, solo coordinadores): 2.700 entregadas.
-- - El pedagogo carga.ped.01 con 20 coordinadores asignados (200 líderes), con «Visitas y Actividades» (desde el punto
--   87, sin tocar es «Solo Visitas»).
-- - «KIT DE CAMPAÑA» (punto 87, abierta, para los 300 coordinadores, cada uno la registra él mismo): 180 registradas
--   (120 por el coordinador, 30 por una pedagoga, 30 en la oficina); repartidos 150 coordinadores entre los 10
--   pedagogos de carga (15 a cada uno, a carga.ped.01 los de c % 20 = 0 y 10).
-- La foto de todas es el mismo camino de prueba (c1/actividades/carga/foto.jpg): las miniaturas no se ven si el
-- simulador no la tiene, pero se mide igual lo que pide y pinta la pantalla.
\set ON_ERROR_STOP on
BEGIN;
SET search_path TO campaign_1;

TRUNCATE activity_handouts, activity_deliveries, activities RESTART IDENTITY;
INSERT INTO activities (name, description, deadline, target, "forCoordinators", "forPedagogos", "coordinatorCedulas", open, "closedAt", "createdBy")
VALUES ('ANCHETAS DICIEMBRE', 'Una ancheta por líder', '2026-12-20', 'leaders', true, true, NULL, true, NULL, 'carga.admin1'),
       ('CAMISETAS OCTUBRE', 'Una camiseta por líder', '2026-10-31', 'leaders', true, false, NULL, false, '2026-11-01 12:00-05', 'carga.admin1'),
       ('KIT DE CAMPAÑA', 'Chaleco, gorra y 50 volantes', '2026-12-20', 'coordinators', true, false, NULL, true, NULL, 'carga.admin1');

UPDATE users SET "fieldTabs" = 'both' WHERE username = 'carga.ped.01';
UPDATE users SET "fieldTabs" = NULL WHERE role = 'pedagogo' AND username <> 'carga.ped.01';

INSERT INTO pedagogy_assignments ("pedagogoCedula", "coordinatorCedula")
SELECT 'PED-C01', (2000000000 + c)::text FROM generate_series(1, 20) c
ON CONFLICT DO NOTHING;

-- Anchetas: el líder i (1–3000); i % 10 en 0–5 lo entregó su coordinador, 6 un pedagogo, 7–9 falta
INSERT INTO activity_deliveries ("clientId", "activityId", "leaderCedula", "leaderName", "coordinatorCedula", "deliveredByRole",
                                 "deliveredByCedula", "deliveredByName", note, "photoPath", "deliveredAt")
SELECT 'carga1-' || i, 1, l."personCedula", p."firstName" || ' ' || p."lastName", l."coordinatorCedula",
       CASE WHEN i % 10 = 6 THEN 'pedagogo' ELSE 'coordinator' END,
       CASE WHEN i % 10 = 6 THEN 'PED-C' || lpad((1 + i % 10)::text, 2, '0') ELSE l."coordinatorCedula" END,
       CASE WHEN i % 10 = 6 THEN 'PEDAGOGO CARGA ' || (1 + i % 10) ELSE cp."firstName" || ' ' || cp."lastName" END,
       CASE WHEN i % 7 = 0 THEN 'La recibió la esposa' END,
       'c1/actividades/carga/foto.jpg',
       now() - (i % 20) * interval '1 day' - (i % 600) * interval '1 minute'
  FROM generate_series(1, 3000) i
  JOIN leaders l ON l."personCedula" = (2100000000 + i)::text
  JOIN persons p ON p.cedula = l."personCedula"
  JOIN persons cp ON cp.cedula = l."coordinatorCedula"
 WHERE i % 10 <= 6;

-- Camisetas: el 90 %, todas por el coordinador
INSERT INTO activity_deliveries ("clientId", "activityId", "leaderCedula", "leaderName", "coordinatorCedula", "deliveredByRole",
                                 "deliveredByCedula", "deliveredByName", note, "photoPath", "deliveredAt")
SELECT 'carga2-' || i, 2, l."personCedula", p."firstName" || ' ' || p."lastName", l."coordinatorCedula", 'coordinator',
       l."coordinatorCedula", cp."firstName" || ' ' || cp."lastName", NULL, 'c1/actividades/carga/foto.jpg',
       '2026-10-31 18:00-05'::timestamptz - (i % 25) * interval '1 day'
  FROM generate_series(1, 3000) i
  JOIN leaders l ON l."personCedula" = (2100000000 + i)::text
  JOIN persons p ON p.cedula = l."personCedula"
  JOIN persons cp ON cp.cedula = l."coordinatorCedula"
 WHERE i % 10 <> 9;

-- Kit de campaña: el reparto (los coordinadores pares, 15 a cada pedagogo) y los registros
INSERT INTO activity_handouts ("activityId", "coordinatorCedula", "pedagogoCedula")
SELECT 3, (2000000000 + c)::text, 'PED-C' || lpad((1 + (c / 2) % 10)::text, 2, '0')
  FROM generate_series(1, 300) c
 WHERE c % 2 = 0;
INSERT INTO activity_deliveries ("clientId", "activityId", "leaderCedula", "leaderName", "coordinatorCedula", "deliveredByRole",
                                 "deliveredByCedula", "deliveredByName", note, "photoPath", "deliveredAt")
SELECT 'carga3-' || c, 3, cc."personCedula", p."firstName" || ' ' || p."lastName", cc."personCedula",
       CASE WHEN c % 10 = 4 THEN 'pedagogo' WHEN c % 10 = 5 THEN 'admin' ELSE 'coordinator' END,
       CASE WHEN c % 10 = 4 THEN 'PED-C' || lpad((1 + (c / 2) % 10)::text, 2, '0') WHEN c % 10 = 5 THEN 'admin-1' ELSE cc."personCedula" END,
       CASE WHEN c % 10 = 4 THEN 'PEDAGOGO CARGA ' || (1 + (c / 2) % 10) WHEN c % 10 = 5 THEN 'ADMIN CARGA' ELSE p."firstName" || ' ' || p."lastName" END,
       CASE WHEN c % 10 = 5 THEN 'Lo recogió en la sede' END,
       'c1/actividades/carga/foto.jpg',
       now() - (c % 10) * interval '1 day' - (c % 300) * interval '1 minute'
  FROM generate_series(1, 300) c
  JOIN coordinators cc ON cc."personCedula" = (2000000000 + c)::text
  JOIN persons p ON p.cedula = cc."personCedula"
 WHERE c % 10 <= 5;
COMMIT;
ANALYZE campaign_1.activities;
ANALYZE campaign_1.activity_deliveries;
ANALYZE campaign_1.activity_handouts;
