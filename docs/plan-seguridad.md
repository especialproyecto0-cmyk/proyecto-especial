# Plan de trabajo: auditoría de seguridad de EVE

Propuesto el 18 nov 2026 (punto 53 de `docs/contexto.md`). Para las dos sesiones de Claude que trabajan en EVE: qué se
hace, en qué orden, quién lo hace y cómo no chocar. Nada se programa sin el «dale» del usuario.

## 1. Qué usamos

**El skill de Cloudflare** — https://github.com/cloudflare/security-audit-skill (licencia MIT). Convierte a Claude en
un auditor de seguridad. Tiene dos modos:

- **Guía** (el de siempre): preguntas de seguridad y revisiones puntuales. No escribe archivos.
- **Auditoría completa**: solo cuando se pide explícitamente. Seis fases:
  1. reconocimiento (arquitectura, fronteras de confianza);
  2. búsqueda por oleadas, con revisores que buscan lo que falta cubrir;
  3. cada posible hueco lo intenta desmentir otro revisor;
  4. salida ordenada (`findings.json`);
  5. verificación independiente de cada registro;
  6. informe (`REPORT.md`, `FINDINGS-DETAIL.md`, `NEEDS-VALIDATION.md`).
- Perfiles `quick`, `standard` y `deep`. Se puede acotar a carpetas, a un área o a la diferencia entre dos versiones
  (por ejemplo, la rama contra `main`). Las corridas se suman: la segunda aprovecha la primera. Según sus autores, una
  sola corrida encuentra más o menos la mitad de lo que encuentran varias.
- Veredictos: **confirmado** (con gravedad: crítica, alta, media, baja, informativa), **por validar** y **descartado**.
- Necesita Node.js, sub-agentes en paralelo y, para ejecutar código, un ambiente aislado sin internet. Sin eso, lo
  que no pueda probar queda «por validar».

**Nuestro skill de EVE** (`.claude/skills/eve-seguridad/`), encima del de Cloudflare. Le dice qué es EVE y qué es lo
más delicado aquí, para que no busque a ciegas:

| Área | Qué se revisa en EVE |
|---|---|
| Aislamiento entre campañas | Que una campaña nunca vea ni toque datos de otra (`campaign_N`, `tenancy.run`, rutas de Super Admin, respaldos, integrar, verificar otra campaña). |
| Permisos por rol | Cada ruta con su rol (retrato `route-permissions.txt`), lo que ve cada coordinador y líder, ayudantes, digitadores, encargado de punto, rutas permitidas en una Edil. |
| Entrada y sesiones | Contraseñas, límites de intentos, verificación en dos pasos (Super Admin y Admin), pase corto, soporte del Super Admin, cerrar sesiones. |
| Datos sensibles | Cédulas, celulares, direcciones, fotos: que no salgan en registros, mensajes de error, nombres de archivo, el Historial ni las capturas; códigos de seguridad y claves nunca a la vista. |
| Archivos | Excel que se suben (tamaño, memoria, fórmulas), fotos (Amazon, enlaces firmados), respaldos que se suben y restauran. |
| Descargas e informes | Exportes y PDF: solo lo que el rol puede ver. |
| Pantallas | Lo que se guarda en el navegador y sin señal, modo discreto, inyección de texto en la página. |
| Costos y abuso | Google Maps (tope), cargas grandes, consultas que se repiten solas, intentos de entrada. |
| Servidor y montaje | Variables de Railway, llaves (`JWT_SECRET`, `SUPERADMIN_2FA_KEY`), dependencias, encabezados, CORS. |

## 2. Reglas

- **Solo en local**, con la base de prueba o una copia, Google de mentira y el simulador de fotos. Nunca contra Railway
  ni con datos reales.
- **Nunca** claves, cédulas reales ni el código de seguridad de una campaña en el chat, en los informes ni en las
  capturas.
- Los informes completos del skill van **fuera del repositorio**, en la carpeta temporal de la sesión. Al repositorio
  solo sube un resumen sin datos: `docs/seguridad/hallazgos.md` (qué es, qué tan grave, estado).
- Cada hueco confirmado se le explica al usuario en palabras simples y se arregla con su «dale», con la QA completa,
  como cualquier otro cambio.

## 3. Por partes

| Fase | Qué | Resultado |
|---|---|---|
| 0. Preparar | Traer el skill de Cloudflare a `.claude/skills/security-audit/` (versión fija) y escribir el de EVE (`.claude/skills/eve-seguridad/`) con la tabla de arriba y `docs/seguridad/modelo-de-amenazas.md` (quién usa EVE, qué datos tiene, por dónde podrían atacar). | El skill listo, sin tocar la app. |
| 1. Primera auditoría | Perfil `standard`, por áreas y en este orden: aislamiento entre campañas, permisos por rol, entrada y sesiones, datos sensibles, archivos, descargas, pantallas, costos y abuso, servidor y montaje. | `docs/seguridad/hallazgos.md` con lo encontrado. |
| 2. Arreglar | Lo crítico y lo alto primero. Cada arreglo, con propuesta, «dale» y QA. | Arreglos en `main`. |
| 3. En cada entrega | Antes de subir a `main`, la sesión que entrega corre el skill rápido (`quick`) sobre lo que cambió (su rama contra `main`). | Un hueco nuevo se ve el día en que entra. |
| 4. Antes de montar con datos reales | Auditoría a fondo (`deep`), dos veces. | El visto bueno de seguridad. |

## 4. Las dos sesiones, sin chocar

- **Desde el 7 dic 2026, para terminar la fase 4 (pasada 2):** el reparto, las reglas y el estado están en
  `docs/seguridad/pasada-2.md`. La sesión A es la de la rama `claude/ecstatic-maxwell-ky0tyy` (empezó la pasada 2 y
  tiene su carpeta temporal); la sesión B es otra, en una cuenta Claude Pro. Cada una escribe solo su tabla de ese
  archivo, su sección al final de `docs/seguridad/hallazgos.md` (A, n.º 69 a 99; B, n.º 100 a 149) y su parte del
  punto 90 de `docs/contexto.md`. Lo de abajo sigue valiendo para lo demás.
- **Desde el 23 nov 2026 (punto 69 de `docs/contexto.md`, aprobado por el usuario):** la sesión de seguridad es la
  de la rama `claude/ecstatic-maxwell-ky0tyy`. Hace las fases 1, 2 y 4 (auditoría por áreas, arreglos con «dale» y la
  revisión a fondo) y es la dueña de `.claude/skills/`, `docs/seguridad/` y `docs/plan-seguridad.md`.
- **La sesión de la rama `claude/dreamy-mendel-nnvhaw`** sigue con lo demás de la app y no toca esas carpetas, salvo
  su fila de la fase 3 en `docs/seguridad/hallazgos.md` antes de subir lo suyo a `main`.
- (Del 18 al 23 nov fue al revés: la de `claude/dreamy-mendel-nnvhaw` hizo la fase 0 y el área 1, y la de
  `claude/ecstatic-maxwell-ky0tyy` seguía con la app; el 23 nov esta hizo las áreas 4 y 2 mientras la otra aligeraba los
  informes, y así quedó.)
- **Los pasos que siguen** (punto 69): el arreglo del guardia de roles (con «sí» del usuario) y el área 3; el **área 6
  (descargas e informes) después de que el punto 68 esté en `main`**, porque cambia `GET /affiliates/report-data`; y el
  arreglo del **n.º 6** también después del 68, porque toca la memoria de 30 s de las listas
  (`frontend-eve/src/api/axios.js`), donde el 68 sumó dos.
- **El área 8 (costos y abuso) la hace la sesión de la rama `claude/dreamy-mendel-nnvhaw`** (24 nov 2026, el usuario:
  «el área 8 se lo voy a dejar al otro»). Para esa área, esa sesión usa el skill (`.claude/skills/eve-seguridad/` y el
  de Cloudflare) con sus reglas: solo en local, lo que escribe sobre una copia, el informe completo fuera del
  repositorio y aquí solo el resumen (`docs/seguridad/hallazgos.md`: su fila de corrida y los hallazgos desde el n.º
  22), y los arreglos con el «dale» del usuario. Puede escribir esas filas y su parte del punto 53; el resto de
  `docs/seguridad/` y de este plan sigue siendo de la sesión de seguridad. Lo que ya se revisó y le sirve: el freno
  de las cargas de archivos (n.º 19), el límite de intentos del código de seguridad (n.º 15) y los de la entrada.
- **Si un arreglo de seguridad toca algo que la otra sesión está cambiando**, se anota antes en `docs/contexto.md`
  (§9, punto 53) y se espera a que lo suba. Las dos traen `main` antes de empezar y antes de subir.
- **Los números de punto en el contexto**: cada sesión usa el siguiente libre después de traer `main`. Si dos usan el
  mismo, la que sube de segunda se cambia al siguiente.
- **Un hueco que encuentra la otra sesión**: lo anota en `docs/seguridad/hallazgos.md` y en el contexto. No lo
  arregla por su cuenta si está en las áreas de la tabla, salvo que el usuario lo pida.

## 5. Estado

- [x] Fase 0: preparar el skill — **hecha (18 nov 2026)** por la sesión de seguridad, con «dale, hazlo así»:
      `.claude/skills/security-audit/` (el de Cloudflare sin cambios, commit `c1c8a8c`, ver su `ORIGEN.md`),
      `.claude/skills/eve-seguridad/SKILL.md`, `docs/seguridad/modelo-de-amenazas.md` y `docs/seguridad/hallazgos.md`
      (vacío). Las pruebas propias del skill de Cloudflare no se corrieron: el permiso de ejecutar código bajado de
      internet quedó negado; sus dos validadores solo leen archivos (revisado) y se corren en la fase 1 si el usuario
      da el permiso.
- [ ] Fase 1: primera auditoría. **Área 1 (aislamiento entre campañas) hecha (18–19 nov 2026)**, perfil
      `standard`, con «dale» (área 1 primero, agentes en paralelo, permiso para los validadores de Cloudflare, que
      corrieron y pasaron): 8 confirmados (n.º 3 a 10 en `docs/seguridad/hallazgos.md`), 1 por validar (n.º 11) y
      1 descartado (n.º 12). Las pruebas se hicieron en una copia local (`evesim_audit`) con campañas de prueba; los
      agentes solo leyeron código. Cobertura parcial: el tema «varias pestañas del mismo navegador» quedó para la
      próxima corrida (se acabó el presupuesto de 32 agentes). Los informes completos quedaron en la carpeta temporal
      de esa sesión.
      **Área 4 (datos sensibles) hecha (23 nov 2026)** por la sesión de la rama `claude/ecstatic-maxwell-ky0tyy`
      mientras la otra aligeraba los informes (el usuario: «vamos avanzando en la auditoría… se van reportando»),
      perfil `standard`, sin agentes y todo en local: 2 confirmados (n.º 13, alto; n.º 14, medio); lo demás, limpio
      (759 llamadas a las rutas de consulta con cada rol, mensajes de error, Historial, código de seguridad, nombres
      de archivo, enlaces de fotos). El resumen, en el punto 53 de `docs/contexto.md`.
      **Área 2 (permisos por rol) hecha (23 nov 2026)**, la misma sesión, con «sigue con el área 2»: sin hallazgos
      (3.718 intentos de escribir con un rol sin permiso, en una copia, todos 403) y dos observaciones (punto 53).
      **Área 3 (entrada y sesiones) hecha (24 nov 2026)**, la misma sesión, con «dale, sigue con el área 3»: 3
      confirmados (n.º 15, medio; n.º 16 y 17, bajos).
      **Área 6 (descargas e informes) hecha (24 nov 2026)**, la misma sesión, mientras corría la QA de los arreglos 15
      a 17: sin hallazgos (1 descartado, n.º 18, y 1 observación en el punto 53), solo leyendo código.
      **Área 5 (archivos) hecha (24 nov 2026)**, la misma sesión, con «dale, sigue con el área 5»: 1 confirmado (n.º 19,
      medio) y 2 observaciones (punto 53); el sondeo, sobre una copia.
      **Área 7 (pantallas) hecha (24 nov 2026)**, la misma sesión, con «dale, después sigue con el área 7»: 2
      confirmados (n.º 20 y 21, bajos); el sondeo, sobre una copia. Faltan el área 8 (la hace la otra sesión, ver
      §4) y la 9, y del área 1 el tema de varias pestañas.
      **Área 8 hecha (24 nov 2026) por la otra sesión** (n.º 22 a 25, arreglados y en `main`).
      **Área 9 (servidor y montaje) hecha (24 nov 2026)**, esta sesión, con «mira los cambios y continua con la 9»: 1
      confirmado (n.º 26, alto) y observaciones de montaje; el sondeo, sobre una copia. Y del área 1, varias pestañas
      (24 nov): 1 confirmado (n.º 27, bajo). **Fase 1 completa.**
- [x] Fase 2: arreglos (completa el 25 nov 2026, salvo el n.º 5, que se cierra al montar). Hechos y en `main`: n.º 1 y 2 (18 nov), n.º 13 y 14 (23 nov, con «dale» y «súbelo a
      main»), el guardia de roles (observación del área 2, «sí» del usuario) y los n.º 15, 16 y 17 (24 nov, «dale…
      arregla el 15» y «dale hazlo sube a main y los arreglos»). El n.º 19, en `main` (24 nov, «dale, hazlo así» y «súbelo a main cuando pase la QA»). Los n.º 20 y 21, en `main` (24 nov, «dale, arregla el 20 y el 21» y «súbelo a main»). En `main`: el n.º 26 y con él el n.º 7, y los n.º 6 y 27 (24 nov); el n.º 11 era el mismo caso del 20. Los n.º 3 y 4, en `main` (24 nov, «Dale continúa con los arreglos» y «subelo a main y continua»). Los n.º 8, 9 y 10, en `main` (25 nov, «subelo a main y continua», «dale continua con los arreglos» y «súbelo a main y continúa»). El n.º 5 se cierra al montar (25 nov): `CENSO_FULL` no estaba en Railway y el usuario prefiere no guardar el censo completo hasta el montaje oficial (sin datos reales no expone a nadie); queda en `docs/por-checar-al-montar.md`.
- [x] Fase 3: en cada entrega — se hace desde el 18 nov antes de cada subida a `main` (las filas «quick» de
      `docs/seguridad/hallazgos.md`).
- [ ] Fase 4: a fondo, antes de montar.
      - **Pasada 1:** hecha (26–29 nov 2026); sus hallazgos, arreglados.
      - **Pasada 2:** empezó el 30 nov y quedó en pausa el 3 dic por pedido del usuario, con 11 de 52 temas en la
        oleada 1.
      - **Retomada el 7 dic 2026** entre dos sesiones, con el reparto de `docs/seguridad/pasada-2.md` (punto 90 de
        `docs/contexto.md`).
      - Se marca cuando se cumpla «Cuándo se termina la fase 4» de ese archivo.
