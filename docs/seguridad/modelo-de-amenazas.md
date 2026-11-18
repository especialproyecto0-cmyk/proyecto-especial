# Modelo de amenazas de EVE

Para la auditoría de seguridad (`docs/plan-seguridad.md`, skill `.claude/skills/eve-seguridad/`). Dice quién usa
EVE, qué datos tiene, quién podría querer abusar y por dónde. Escrito el 18 nov 2026 (fase 0); se pone al día cuando
la app cambie en algo de esto.

## 1. Qué es EVE y quién lo usa

Plataforma para campañas electorales: cada campaña organiza a su gente (coordinadores → líderes → afiliados), la
cruza con el censo, la visita, la llama y la lleva a votar. Varias campañas comparten el mismo servidor y la misma
base de datos, cada una en su propio schema (`campaign_N`). A gran escala: 200 a 300 mil afiliados por campaña y
cientos de personas trabajando a la vez durante 8 meses o más.

| Quién | Qué puede | Dónde entra |
|---|---|---|
| Super Admin | Toda la plataforma: crear, suspender, editar y eliminar campañas, integrarlas, respaldos, censo, entrar como soporte a una campaña. | Computador, con verificación en dos pasos obligatoria. |
| Admin de campaña | Todo lo de su campaña: cargar, exportar, cuentas, borrados (con el código de seguridad), configuración. | Computador y celular; verificación en dos pasos si el Super Admin la prende. |
| Supervisor, Visor | El Supervisor, casi lo del Admin sin cuentas ni borrados; el Visor solo mira. | Computador y celular. |
| Revisor, pedagogos, llamador | Lo de su tarea, sobre la gente que les asignan. | Celular, a veces sin señal. |
| Coordinador, líder | Su propia gente (y digitar, si se lo permiten). | Celular, muchas veces sin señal. |
| Digitador, ayudante | Digitar lo asignado (el ayudante, como su coordinador). | Computador o celular. |
| Encargado de punto | Su punto de transporte el día de elecciones. | Varios celulares a la vez, una sola cuenta. |

## 2. Qué hay que proteger

- **Datos de personas**: cédula, nombre, celular, dirección, fecha de nacimiento, foto, dónde vota, a qué líder y
  coordinador pertenece, si confirmó en una llamada, notas de las visitas. Es información política sensible: que se
  filtre la base de una campaña a otra (o a afuera) es lo más grave.
- **Las cuentas**: usuarios, contraseñas (cifradas con bcrypt), claves de la app de autenticación (cifradas con
  `SUPERADMIN_2FA_KEY`), sesiones abiertas y los pases (firmados con `JWT_SECRET`).
- **Los códigos de seguridad de cada campaña** (los piden los borrados grandes).
- **Los respaldos** (traen toda una campaña) y las fotos en Amazon.
- **La plata**: Google Maps cobra por consulta (hay un tope por mes).
- **Que funcione**: el día de elecciones no puede caerse.

## 3. Quién podría abusar

1. **Alguien de afuera, sin cuenta**: adivinar contraseñas, aprovechar una ruta sin protección, una foto con
   enlace adivinable o un respaldo expuesto.
2. **Alguien de otra campaña** (Admin, coordinador o digitador de la campaña B) que quiere ver o tocar la campaña A.
   Es el riesgo más propio de EVE.
3. **Alguien de la misma campaña con menos permisos**: un líder que quiere ver a los afiliados de otro, un
   coordinador que quiere ver toda la campaña, un digitador que saca más de lo asignado, un Visor que intenta
   escribir, un encargado de punto que sale de su punto.
4. **Alguien de adentro que se lleva la base**: un Supervisor o un Admin que descarga todo para venderlo (para eso
   están el Historial de lo delicado y el aviso de descargas grandes).
5. **Una cuenta vieja**: alguien a quien se le quitó el acceso, se le suspendió o se le venció el plazo, que todavía
   tiene la app abierta o un pase guardado.
6. **Un celular perdido o prestado**: lo que la app guarda para trabajar sin señal.
7. **Alguien que mete código** con un nombre, una nota o un Excel preparado (en las pantallas o en un informe).
8. **Abuso de costos o de carga**: hacer que el servidor gaste Google, memoria o conexiones de más.

## 4. Por dónde podrían entrar

- La API (todas las rutas de `backend-eve/src/**/*.controller.ts`) y el login (`/auth/…`).
- Los archivos que se suben: Excel de personas, censo (`.dbf`), fotos (directo a Amazon con permiso firmado),
  respaldos para restaurar.
- Lo que el servidor manda: Excel, PDF, la vista previa de informes, las respuestas de la API.
- «Entrar como soporte» del Super Admin, integrar una campaña en otra y verificar otra campaña.
- La app instalada: lo guardado en el navegador, la cola sin señal, el `sw/` y los avisos al celular.
- El montaje en Railway: variables, CORS, encabezados, la base y los baldes de Amazon.

## 5. Prioridad

Primero lo que deja ver o tocar a otra campaña o a gente que no es la propia (áreas 1 y 2 del skill), después la
entrada y las sesiones (3) y los datos sensibles (4). Lo demás en el orden de la tabla del skill.
