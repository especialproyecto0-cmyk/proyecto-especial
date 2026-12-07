# Pruebas de carga y simulacro de alarmas — tareas

**Spec:** `docs/superpowers/specs/2026-12-05-pruebas-de-carga-y-alarmas-design.md` · Punto 88 de `docs/contexto.md`.

**Reglas:** todo en la campaña «CARGA PRUEBA»; las claves las pone el usuario a mano; la configuración de Railway,
Amazon y el Super Admin en la web la hace el Claude de Chrome con un mensaje que le arma Claude; nada a main sin
«súbelo a main» (con la QA completa y el chequeo de escala).

## Hecho

- [x] Vigía en producción, con el arreglo del disco en la rama (5 dic 2026).
- [x] `qa/carga/` con guardas, escenarios, roles, resumen, semilla, simulacro, Dockerfile y 26 pruebas de Node.
- [x] Probado en local (copia `evesim_k6`, servidor en el 3600, «CARGA PRUEBA» creada por el Super Admin):
  - la siembra se niega con la campaña real, sin confirmar y una segunda vez; siembra en 27 s;
  - humo (9 personas): 616 pedidos, cero fallas, los tres tipos de Admin;
  - jornada corta (60 personas, 4,5 min): pasó, lo diario p95 47 ms;
  - quiebre chico (20 y 40) con la tabla por nivel;
  - simulacro: se niega en la real; en la de carga, bloqueo, consulta larga y deadlock, y borra su tabla;
  - k6 se detiene (código 108) si la campaña no es la de sus cuentas.

## Por hacer (en orden)

- [x] **Usuario (6 dic 2026):** 2 vCPU y 4 GB en el servidor y en la base; fotos livianas; cerrar las cuentas
  `carga.*` al terminar (menos `carga.admin1`).
- [x] **Usuario (6 dic 2026):** creó la campaña «CARGA PRUEBA» (la pantalla muestra la clave de su Admin y el código
  de seguridad: no la crea el Claude de Chrome).
- [x] **Claude (6 dic 2026):** `TAREA=ninguna` (pausa entre pruebas) y `TAREA=buscar` (el número de la campaña).
- [x] **Claude (7 dic 2026):** `TAREA=fotos` (livianas, como lo hace la app: 274.718 fotos, 0 fallas) y `TAREA=cerrar`
  (1.397 cuentas `carga.*` cerradas; `carga.admin1` abierta).
- [x] **Claude de Chrome:** con el vigía, la línea «Disco de la base: …» y confirmar que quitó `DISCO_AVISO`.
- [x] **Claude de Chrome (Railway):** servicio «carga» (repo nuevo, rama de las pruebas, Root Directory `qa`,
  `RAILWAY_DOCKERFILE_PATH=carga/Dockerfile`, sin dominio, reinicio Never) con `TAREA=buscar`, `CARGA_CONFIRMO`,
  `CARGA_DESTINO` (el servidor nuevo) y `DATABASE_URL` (referencia a Postgres). El usuario pone `QA_CARGA_CLAVE` a
  mano. Desplegar y copiar el registro; con el número, `CARGA_CAMPANA` y `TAREA=sembrar`.
- [x] `TAREA=humo` (de día) → revisar el resumen.
- [x] Seguidas el 6 dic desde las 3:56 p. m.: `jornada` → `pico` → `quiebre` (las alarmas de CPU y tiempo) →
  `simulacro` → las alarmas por variable en el vigía.
- [x] `aguante` (6:00 p. m. – 2:06 a. m.: pasó) y el resumen de las 7 a. m. del 7 dic («✅ todo bien»).
- [x] Informe y recomendaciones en `docs/contexto.md` (punto 88) y `docs/por-checar-al-montar.md` (7 dic 2026).
- [ ] Al terminar: quitar el servicio «carga» (esperando al usuario); la campaña de carga se queda (decisión del
  usuario), con sus cuentas ya cerradas. El usuario borra el token de Railway del proyecto y el secreto de red.
