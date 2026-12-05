-- La jornada simulada: la campaña principal de prueba (campaign_1 en la base
-- evecarga, nunca la real) del tamaño de una campaña grande, con 8 meses de
-- historia y las cuentas de cada rol (todas con la misma clave de prueba).
-- Uso: psql <base de prueba local> -v hash="<hash bcrypt de la clave de prueba>" -f escala/jornada-base.sql
-- (la clave va a jornada.mjs en QA_CARGA_CLAVE; ninguna de las dos se sube)
-- Opcionales: -v campana=N (por defecto 1) y -v cuentas_lider=N (líderes con cuenta, por defecto 500). Las pruebas
-- de carga con k6 (qa/carga/sembrar.mjs) usan este mismo archivo en una campaña aparte «CARGA…».
\set ON_ERROR_STOP on
\if :{?campana}
\else
  \set campana 1
\endif
\if :{?cuentas_lider}
\else
  \set cuentas_lider 500
\endif
\set esquema 'campaign_' :campana
BEGIN;
SET search_path TO :"esquema";

-- Nombres, apellidos y barrios para variar
CREATE TEMP TABLE n AS SELECT ARRAY['ANA','LUIS','MARTA','CARLOS','ROSA','JUAN','LAURA','PEDRO','SOFIA','DIEGO','ELENA','JORGE','PAOLA','ANDRES','DIANA','FELIPE','GLORIA','HECTOR','IRENE','KAREN','CAMILO','VALENTINA','MATEO','ISABELLA','SAMUEL'] AS f,
  ARRAY['GOMEZ','PEREZ','RUIZ','DIAZ','TORRES','ROJAS','MEJIA','CASTRO','VARGAS','ORTIZ','LEON','PARDO','SILVA','MORA','RIOS','CANO','SOTO','VEGA','LUNA','PAZ','HERRERA','MARTINEZ','LOPEZ','GARCIA','RAMIREZ'] AS l,
  ARRAY['EL PRADO','BOSTON','LA CONCEPCION','ALTOS DEL PRADO','CIUDAD JARDIN','LAS DELICIAS','EL RECREO','BELLAVISTA','LOS ALPES','EL GOLF','VILLA COUNTRY','LAS COLINAS','LA PAZ','REBOLO','SIMON BOLIVAR','LA VICTORIA','CHIQUINQUIRA','SAN JOSE','LOS ANDES','LA FLORESTA'] AS b;

-- Grupos y coordinadores (300; los primeros 150 digitan, sin fecha límite)
INSERT INTO groups (code, name) SELECT 'G' || lpad(g::text, 2, '0'), 'GRUPO ' || g FROM generate_series(1, 10) g;
INSERT INTO persons (cedula, "firstName", "lastName", phone, address, neighborhood, municipality)
SELECT (2000000000 + c)::text, n.f[1 + c % 25], n.l[1 + (c * 7) % 25] || ' ' || n.l[1 + (c * 3) % 25], '30' || lpad((10000000 + c)::text, 8, '0'),
       'CALLE ' || (c % 90 + 1) || ' # ' || (c % 50 + 1) || '-' || (c % 99 + 1), n.b[1 + c % 20], 'BARRANQUILLA'
  FROM generate_series(1, 300) c, n;
INSERT INTO coordinators ("personCedula", "groupCode", "digitEnabled", "showLeaders", "showRejected")
SELECT (2000000000 + c)::text, 'G' || lpad((1 + c % 10)::text, 2, '0'), c <= 150, true, c % 2 = 0 FROM generate_series(1, 300) c;

-- Líderes (3.000: 10 por coordinador)
INSERT INTO persons (cedula, "firstName", "lastName", phone, address, neighborhood, municipality)
SELECT (2100000000 + i)::text, n.f[1 + (i * 3) % 25], n.l[1 + (i * 11) % 25] || ' ' || n.l[1 + (i * 5) % 25], '31' || lpad((10000000 + i)::text, 8, '0'),
       'CARRERA ' || (i % 90 + 1) || ' # ' || (i % 70 + 1) || '-' || (i % 99 + 1), n.b[1 + i % 20], 'BARRANQUILLA'
  FROM generate_series(1, 3000) i, n;
INSERT INTO leaders ("personCedula", "coordinatorCedula", "reviewStatus", "registeredAt")
SELECT (2100000000 + i)::text, (2000000000 + 1 + (i - 1) / 10)::text, 'approved', '2026-02-15'::timestamp + (i % 200) * interval '6 hours'
  FROM generate_series(1, 3000) i;

-- Afiliados (250.000), en bloques de 25: el mismo líder, digitador y día (como una planilla)
INSERT INTO persons (cedula, "firstName", "lastName", phone, address, neighborhood, municipality)
SELECT (2200000000 + j)::text, n.f[1 + (j * 7) % 25], n.l[1 + (j * 13) % 25] || ' ' || n.l[1 + (j * 17) % 25],
       '3' || lpad(((j * 7919) % 1000000000)::text, 9, '0'),
       'CALLE ' || (j % 97 + 1) || ' # ' || (j % 83 + 1) || '-' || (j % 99 + 1), n.b[1 + (j / 7) % 20], 'BARRANQUILLA'
  FROM generate_series(1, 250000) j, n;
CREATE TEMP TABLE blk AS
SELECT j, (j - 1) / 25 AS b,
       (2100000000 + 1 + ((j - 1) / 25) % 3000)::text AS leader,
       CASE WHEN ((j - 1) / 25) % 10 < 7 THEN 'carga.dig.' || lpad((1 + ((j - 1) / 25) % 40)::text, 2, '0') END AS dig,
       ('2026-03-01'::date + (((j - 1) / 25) * 37) % 244)::timestamp + interval '8 hours' + ((j - 1) % 25) * interval '11 minutes' AS at
  FROM generate_series(1, 250000) j;
INSERT INTO affiliates ("personCedula", "leaderCedula", "registeredAt", "enteredBy", "enteredByName")
SELECT (2200000000 + j)::text, leader, at + interval '2 days', dig, CASE WHEN dig IS NOT NULL THEN upper(replace(dig, '.', ' ')) END FROM blk;

-- Cuentas (todas con la misma clave de prueba)
INSERT INTO persons (cedula, "firstName", "lastName")
SELECT 'ADM-C' || k, 'ADMIN', 'CARGA ' || k FROM generate_series(1, 3) k
UNION ALL SELECT 'DIG-C' || lpad(k::text, 2, '0'), 'DIGITADOR', 'CARGA ' || k FROM generate_series(1, 40) k
UNION ALL SELECT 'VER-C' || lpad(k::text, 2, '0'), 'VERIFICADOR', 'CARGA ' || k FROM generate_series(1, 15) k
UNION ALL SELECT 'LLA-C' || lpad(k::text, 2, '0'), 'LLAMADOR', 'CARGA ' || k FROM generate_series(1, 30) k
UNION ALL SELECT 'PED-C' || lpad(k::text, 2, '0'), 'PEDAGOGO', 'CARGA ' || k FROM generate_series(1, 10) k;
INSERT INTO users ("personCedula", username, "passwordHash", role, "digitizerScope")
SELECT 'ADM-C' || k, 'carga.admin' || k, :'hash', 'admin', NULL FROM generate_series(1, 3) k
UNION ALL SELECT 'DIG-C' || lpad(k::text, 2, '0'), 'carga.dig.' || lpad(k::text, 2, '0'), :'hash', 'digitador', 'affiliates,leaders' FROM generate_series(1, 40) k
UNION ALL SELECT 'VER-C' || lpad(k::text, 2, '0'), 'carga.ver.' || lpad(k::text, 2, '0'), :'hash', 'digitador', 'verify' FROM generate_series(1, 15) k
UNION ALL SELECT 'LLA-C' || lpad(k::text, 2, '0'), 'carga.llam.' || lpad(k::text, 2, '0'), :'hash', 'llamador', NULL FROM generate_series(1, 30) k
UNION ALL SELECT 'PED-C' || lpad(k::text, 2, '0'), 'carga.ped.' || lpad(k::text, 2, '0'), :'hash', 'pedagogo', NULL FROM generate_series(1, 10) k
UNION ALL SELECT (2000000000 + c)::text, 'carga.coord.' || lpad(c::text, 3, '0'), :'hash', 'coordinator', NULL FROM generate_series(1, 300) c
UNION ALL SELECT (2100000000 + i)::text, 'carga.lider.' || lpad(i::text, 4, '0'), :'hash', 'leader', NULL FROM generate_series(1, :cuentas_lider) i;

-- Cada verificador con 20 coordinadores; cada digitador con 3 coordinadores (de los que no digitan)
UPDATE coordinators SET verifier = 'carga.ver.' || lpad((1 + (("personCedula")::bigint - 2000000001) % 15)::text, 2, '0');
INSERT INTO digitizer_assignments ("digitizerCedula", "coordinatorCedula")
SELECT 'DIG-C' || lpad(d::text, 2, '0'), (2000000000 + 151 + (d - 1) * 3 + k)::text FROM generate_series(1, 40) d, generate_series(0, 2) k;
-- Cada llamador con 10 coordinadores
INSERT INTO call_assignments ("callerCedula", "coordinatorCedula")
SELECT 'LLA-C' || lpad(k::text, 2, '0'), (2000000000 + (k - 1) * 10 + c)::text FROM generate_series(1, 30) k, generate_series(1, 10) c;

-- 8 meses de planillas de los digitadores (lo que digitaron y ya se integró)
INSERT INTO digitizer_sheets ("enteredBy", "enteredByName", "leaderCedula", day, seq, status, "createdAt", "closedAt", "closedBy")
SELECT DISTINCT ON (b) dig, upper(replace(dig, '.', ' ')), leader, to_char(at, 'YYYY-MM-DD'), 1, 'integrated', at, at + interval '2 days', 'carga.admin1'
  FROM blk WHERE dig IS NOT NULL ORDER BY b;
INSERT INTO digitizer_drafts ("sheetId", "personCedula", "leaderCedula", "enteredBy", pending, "firstName", "lastName", result, "createdAt", "updatedAt")
SELECT s.id, (2200000000 + x.j)::text, x.leader, x.dig, false, p."firstName", p."lastName", 'new', (x.at AT TIME ZONE 'America/Bogota'), (x.at + interval '2 days') AT TIME ZONE 'America/Bogota'
  FROM blk x
  JOIN digitizer_sheets s ON s."enteredBy" = x.dig AND s."leaderCedula" = x.leader AND s.day = to_char(x.at, 'YYYY-MM-DD')
  JOIN persons p ON p.cedula = (2200000000 + x.j)::text
 WHERE x.dig IS NOT NULL;

-- Lo de los coordinadores que digitan (1–150): septiembre y octubre, 140 cada uno:
-- 110 integrados, 10 no entraron, 5 devueltos y 15 por verificar
CREATE TEMP TABLE cd AS
SELECT c, k, (2300000000 + c * 1000 + k)::text AS ced, (2100000000 + (c - 1) * 10 + 1 + k % 10)::text AS leader,
       ('2026-09-01'::date + (k / 3))::timestamp + interval '8 hours' + (k % 3) * interval '2 hours' + (c % 30) * interval '1 minute' AS at,
       'carga.ver.' || lpad((1 + (c - 1) % 15)::text, 2, '0') AS ver
  FROM generate_series(1, 150) c, generate_series(1, 140) k;
INSERT INTO digitizer_sheets ("enteredBy", "enteredByName", "leaderCedula", day, seq, status, "fromCoordinator", "createdAt")
SELECT DISTINCT 'carga.coord.' || lpad(c::text, 3, '0'), 'COORDINADOR CARGA', leader, to_char(at, 'YYYY-MM-DD'), 1, 'open', (2000000000 + c)::text, date_trunc('day', at)
  FROM cd;
INSERT INTO digitizer_drafts ("sheetId", "personCedula", "leaderCedula", "enteredBy", pending, "firstName", "lastName", phone, address, neighborhood, municipality,
                              "verifyStatus", "verifiedBy", "verifiedByName", "verifiedAt", result, "returnFields", "returnedAt", "returnedByName", "createdAt", "updatedAt")
SELECT s.id, cd.ced, cd.leader, 'carga.coord.' || lpad(cd.c::text, 3, '0'), cd.k > 120, n.f[1 + cd.k % 25], n.l[1 + cd.k % 25] || ' ' || n.l[1 + cd.c % 25],
       '3' || lpad(((cd.c * 1000 + cd.k) * 7919 % 1000000000)::text, 9, '0'), 'CALLE ' || (cd.k % 90 + 1) || ' # ' || (cd.c % 50 + 1) || '-' || (cd.k % 99 + 1), n.b[1 + cd.k % 20], 'BARRANQUILLA',
       CASE WHEN cd.k <= 110 THEN 'ok' WHEN cd.k <= 120 THEN 'rejected' WHEN cd.k <= 125 THEN 'returned' ELSE 'pending' END,
       CASE WHEN cd.k <= 125 THEN cd.ver END, CASE WHEN cd.k <= 125 THEN 'VERIFICADOR CARGA' END,
       CASE WHEN cd.k <= 125 THEN (cd.at + interval '3 hours') AT TIME ZONE 'America/Bogota' END,
       CASE WHEN cd.k <= 110 THEN 'new' WHEN cd.k <= 120 THEN 'rejected' END,
       CASE WHEN cd.k BETWEEN 121 AND 125 THEN 'phone' END, CASE WHEN cd.k BETWEEN 121 AND 125 THEN (cd.at + interval '3 hours') AT TIME ZONE 'America/Bogota' END,
       CASE WHEN cd.k BETWEEN 121 AND 125 THEN 'VERIFICADOR CARGA' END,
       cd.at AT TIME ZONE 'America/Bogota', (cd.at + interval '1 day') AT TIME ZONE 'America/Bogota'
  FROM cd, n, digitizer_sheets s
 WHERE s."fromCoordinator" = (2000000000 + cd.c)::text AND s."leaderCedula" = cd.leader AND s.day = to_char(cd.at, 'YYYY-MM-DD');
INSERT INTO persons (cedula, "firstName", "lastName") SELECT ced, 'AFILIADO', 'DE COORDINADOR' FROM cd WHERE k <= 110;
INSERT INTO affiliates ("personCedula", "leaderCedula", "registeredAt", "enteredBy", "enteredByName")
SELECT ced, leader, at + interval '1 day', 'carga.coord.' || lpad(c::text, 3, '0'), 'COORDINADOR CARGA' FROM cd WHERE k <= 110;

-- 60.000 llamadas en 8 meses
INSERT INTO call_logs ("personCedula", result, "callerCedula", "calledAt")
SELECT (2200000000 + 1 + (i * 7) % 250000)::text,
       (ARRAY['no_contesta','confirmado','buzon','volver_a_llamar','numero_equivocado','confirmado','no_conoce_candidato','otro_compromiso'])[1 + i % 8],
       'LLA-C' || lpad((1 + i % 30)::text, 2, '0'), '2026-03-01'::timestamp + (i * 13 % 244) * interval '1 day' + (i % 600) * interval '1 minute'
  FROM generate_series(1, 60000) i;

-- Que el servidor arme lo de antes al arrancar (y lo mida)
INSERT INTO system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
UPDATE system_settings SET "activitySince" = NULL, "activityFilledAt" = NULL, "loginDaysSince" = NULL WHERE id = 1;
COMMIT;

UPDATE public.campaigns SET "digitizerQuota" = 100, "digitizerSheetsEnabled" = true, "digitizerMode" = 'sheets' WHERE id = :campana;
ANALYZE;
