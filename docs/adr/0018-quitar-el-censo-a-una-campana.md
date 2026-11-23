# 0018. Quitarle el cruce con el censo a una campaña (y devolvérselo)

- Estado: Aceptado (23 nov 2026). Ver `docs/contexto.md`, punto 66, y la maqueta
  https://claude.ai/artifact/SQWYS3L19y1BMCzW5DKiuH (privada).

## Contexto

El censo nacional es uno solo para todas las campañas y lo sube el Super Admin. El cruce le llena a cada afiliado
departamento, municipio, zona, localidad, puesto, dirección y mesa, y dice si está «en censo» o «no encontrado».
Pueden cruzar el Super Admin (una campaña o todas) y el Admin de la campaña desde su «Censo electoral»; las Edil
se cruzan solas después de cada carga. No había cómo deshacerlo, y si se borrara, el Admin volvería a cruzar en un
clic. El usuario (23 nov 2026): «si yo cruzo una campaña, y por alguna razón le quiero quitar el cruce el censo, no lo
puedo hacer, quisiera como un botón desde el super admin para quitar el cruce que no lo vea esa campaña».

## Decisión

- **Una marca por campaña** (`campaigns."censusEnabled"`, con `censusOffAt`), que cambia solo el Super Admin desde
  Super Admin › Censo nacional, en la fila de cada campaña: «Quitarle el censo» y «Devolverle el censo». Se
  confirma con la ventana de la app y el número de afiliados, sin el código de seguridad: se deshace devolviéndolo.
- **Quitarlo**: primero la marca (desde ese momento nadie la cruza), después se les quita el cruce a sus afiliados
  (quedan «Sin cruzar»), en segundo plano y por partes de 5.000, con el avance anotado en `platform_jobs` (la ventana
  lo muestra y se puede cerrar). Nada más se toca. Si se corta a mitad, la fila dice cuántos faltan y «Terminar de
  quitar» sigue. Quitar y devolver la misma campaña no se pisan (una corrida por campaña).
- **Devolverlo**: la habilita y la cruza de una vez, con el censo y los registros a mano de ese día. Por eso no se
  saca respaldo antes de quitarlo. Si el cruce no se puede (ej. falta un archivo), queda con el censo y se dice por
  qué.
- **Sin censo, la campaña**:
  - no cruza: `CensusService.crossAffiliates` lo revisa en la base (no en la lista en memoria, que en otro servidor
    puede ir 10 s atrás) y cada lote que guarda lo vuelve a revisar, así un cruce que ya iba deja de guardar;
  - el Admin no ve «Censo electoral» y sus rutas de `/census` responden 403 con el porqué. Lo sabe por el «sigo
    aquí» (`campaignInfo` trae `censusEnabled`): no tiene que volver a entrar;
  - «Cruzar todas» la salta y lo dice; «Cruzar solo esta» no la cruza; la Edil no se cruza sola;
  - lo que le entra con puesto (integrar gente de otra campaña, restaurar un respaldo entero o personas) llega sin él,
    en la misma transacción (`clearCrossIfCensusOff`);
  - la Libreta del Visor no dice si un contacto está en el censo;
  - donde hace falta el puesto (Inicio, Mapa, Transporte › Distancia al puesto y Puestos de votación, Informes, y los
    cuatro informes que solo son del cruce) sale «Esta campaña no tiene el cruce con el censo… pídelo a soporte».
    Dice «soporte» y no el nombre de la app: también sirve en modo discreto.
- **Historial**: quitar y devolver quedan solo en el del Super Admin («Solo lo ves tú», como «Entrar como soporte»).
- La distancia a pie que ya se había medido (Transporte) se queda: no dice el puesto, no se ve mientras no tenga
  censo y, al devolverlo, no hay que volver a pagarle a Google por medirla.
- Un respaldo guarda si la campaña tenía el censo: una campaña borrada que se restaura vuelve como estaba. Restaurar
  sobre una que existe deja la marca como está hoy (igual que si está activa o suspendida).

## Consecuencias

- Lo que ya descargaron (Excel, PDF) se queda con ellos. Los celulares de líderes y coordinadores se ponen al día la
  próxima vez que abren con señal.
- El censo recortado (sin `CENSO_FULL`) sigue trayendo las cédulas de la campaña sin censo: así, al devolvérselo, la
  cruza completa sin reimportar.
- Sin censo, el mapa por la API sigue dando los puestos de votación con cuántos votantes tiene cada uno (es del censo,
  igual para todas las campañas y sin personas); la pantalla no lo muestra.
- Medido con la base grande: ver `docs/contexto.md`, punto 66.
