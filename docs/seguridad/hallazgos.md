# Hallazgos de seguridad de EVE

Resumen de lo que encuentran las auditorías (`docs/plan-seguridad.md`). Una fila por hallazgo, en palabras simples y
**sin datos**: nada de cédulas, celulares, direcciones, claves, códigos de campaña ni pasos para aprovecharlo. Los
informes completos de cada corrida quedan fuera del repositorio, en la carpeta temporal de la sesión que la hizo.

- Gravedad (solo los confirmados): crítica, alta, media, baja o informativa.
- Estado: confirmado (falta arreglarlo), por validar (falta un dato para saber si es real), arreglado (con la fecha y
  el cambio), descartado.

## Corridas

| Fecha | Fase | Perfil | Qué se revisó | Resultado |
|---|---|---|---|---|
| 23 nov 2026 | 3 | quick | La rama contra main antes de subir (punto 66: la foto del volante del líder vuelve después de «Borrar TODO», con la reconexión compartida). | Sin hallazgos nuevos (toca el caso del n.º 3, que sigue abierto). |
| 23 nov 2026 | 3 | quick | La rama contra main antes de subir (punto 65: carros recomendados, con quién puede recomendar, sus rutas del Admin, la cédula del conductor en el Excel y lo que guarda el celular del punto). | Sin hallazgos. |
| 18 nov 2026 | 3 | quick | La rama de la app contra main antes de subir (puntos 55 y 56: Mapa de planeación). | 1 baja (n.º 2), arreglada antes de subir. |
| 19 nov 2026 | 3 | quick | La rama contra main antes de subir (punto 58: Excel por partes, Llamadas por páginas y borrar por filtro, credenciales de a partes, Informes con lo que cuenta, Credenciales y Mapa de a pocos). | Sin hallazgos. |
| 20 nov 2026 | 3 | quick | La rama contra main antes de subir (puntos 62 y 63: el modo discreto plegado, el ícono que sube el Super Admin con su ruta pública de imágenes, y «sin nada»). | Sin hallazgos. |
| 20 nov 2026 | 3 | quick | La rama contra main antes de subir (punto 61: modo discreto en toda la app, con sus rutas del Super Admin, la respuesta sin sesión de `/look` y su paso a la lista de la Edil). | Sin hallazgos. |
| 19 nov 2026 | 3 | quick | La rama contra main antes de subir (punto 59: chequeo de escala; punto 60: Auxiliar del Visor, con su rol, su lista cerrada de rutas, la libreta compartida con el Visor y las cuentas en Credenciales). | Sin hallazgos. |
| 21 nov 2026 | 3 | quick | La rama contra main antes de entregar (punto 64: Actividades con los líderes; ADR 0016): las 21 rutas nuevas y su rol, que cada coordinador y pedagogo entregue solo a sus líderes, las tablas de cada campaña, el SQL (todo con parámetros), las fotos (camino de la campaña, la actividad y el líder; ya subida; una rechazada se borra solo si nadie la usa), el Excel (Admin y Supervisor, al Historial), lo que queda en el celular sin señal y la Edil. | Sin hallazgos. Al revisarlo se cerraron dos casos antes de subir: «Ya la entregó…» dejaba saber quién entregó a un líder ajeno, y mandar el camino de la foto de otra persona hacía que se borrara. |
| 18–19 nov 2026 | 1 | standard, solo el área 1 | Aislamiento entre campañas (código de `254822b`, al día con `a720d71` y revisado en `b10d67f`): 24 temas; 8 buscadores, pruebas acotadas en una copia local con campañas de prueba y, por cada hallazgo, un verificador y una revisión final independientes. | 8 confirmados (n.º 3 a 10: 7 medios, 1 bajo), 1 por validar (n.º 11), 1 descartado (n.º 12). Cobertura parcial: un tema quedó para la próxima corrida (varias pestañas del mismo navegador). |

## Hallazgos

| # | Área | Qué pasa | Gravedad | Estado | Fecha |
|---|---|---|---|---|---|
| 1 | Aislamiento entre campañas | «Cubierto» del Mapa de planeación se guarda en la tabla de puestos, que es una sola para todas las campañas: si una campaña marca un puesto como cubierto, las demás lo ven cubierto y lo pueden desmarcar. Lo encontró la otra sesión al revisar el mapa (punto 55 del contexto), sin auditoría; se propone arreglarlo dentro del punto 55. **Arreglo (18 nov 2026, punto 55, en main):** «Cubierto» y la nota del puesto quedan en una tabla de cada campaña; lo marcado antes se copió una sola vez a cada campaña con afiliados en ese puesto y se apagó en la tabla de puestos. | media | arreglado (18 nov 2026) | 18 nov 2026 |
| 2 | Datos sensibles | En la ficha de un puesto, si el Super Admin marcaba «Cubierto» o escribía la nota entrando como soporte, quedaba su usuario a la vista de todos los que ven el mapa. Lo del Super Admin no se le muestra a la campaña. Encontrado en la revisión rápida antes de subir el punto 55; ahora queda «Soporte de EVE». | baja | arreglado (18 nov 2026, antes de subir a main) | 18 nov 2026 |
| 3 | Aislamiento entre campañas | Al restaurar una campaña borrada, la numeración de las campañas vuelve atrás: una campaña nueva puede recibir el número de otra borrada y quedarse con lo que esa dejó (su Historial, su solicitud de digitadores, sus fotos y su enlace de verificar, por el que los digitadores de otra campaña ven y pueden editar a la gente de la nueva). Pasa con pasos normales del Super Admin (borrar, restaurar, crear). | media | confirmado | 19 nov 2026 |
| 4 | Aislamiento entre campañas / Archivos | Restaurar un respaldo subido confía en lo que trae el archivo: «Lo compartido» acepta cualquier tabla, no solo puestos, censo y barrios (así se puede crear un enlace de verificar entre dos campañas sin configurarlo), y las fotos restauradas pueden apuntar a las de otra campaña. Necesita que el Super Admin restaure un archivo alterado. | media | confirmado | 19 nov 2026 |
| 5 | Aislamiento entre campañas | Con el censo recortado (`CENSO_FULL` sin poner, como viene), un Admin puede saber si una cédula es afiliada de otra campaña, y el mapa deja calcular cuántos afiliados de otras hay por puesto. Que pase en producción depende de cómo esté `CENSO_FULL` en Railway. | media | confirmado | 19 nov 2026 |
| 6 | Aislamiento entre campañas / Pantallas | En un navegador compartido, quien entra después en la misma pestaña recibe datos de la sesión anterior: listas que la app guarda 30 segundos, lo que quedaba en la cola sin señal (se sube a la campaña del que entró) y cédulas guardadas en el equipo. | media | confirmado | 19 nov 2026 |
| 7 | Aislamiento entre campañas / Sesiones | Los pases de «Entrar como soporte» siguen sirviendo hasta 8 horas después de cerrar la sesión del Super Admin que los sacó; solo «Cerrar las otras» los corta. | media | confirmado | 19 nov 2026 |
| 8 | Aislamiento entre campañas / Entrada | El usuario no es único de verdad entre campañas: una ruta vieja, que no usa ninguna pantalla, deja crear una cuenta con el usuario de alguien de otra campaña, que ya no puede entrar, y dos campañas creando cuentas a la vez pueden sacar usuarios repetidos. No da acceso a los datos de la otra campaña. | media | confirmado | 19 nov 2026 |
| 9 | Aislamiento entre campañas | Una campaña puede mover un puesto de votación para todas (cambia el mapa de las demás y, al medir otra vez, quién necesita transporte), y las demás ven el nombre de su Admin («Puesto a mano por…»). «Cubierto», de la misma familia, ya quedó por campaña (n.º 1). | media | confirmado | 19 nov 2026 |
| 10 | Aislamiento entre campañas | Al pasar la verificación de una campaña de un destino a otro, el destino viejo sigue viendo a la gente del origen en el historial del digitador, y el origen ve el líder que esa persona tiene en el destino nuevo. | baja | confirmado | 19 nov 2026 |
| 11 | Aislamiento entre campañas / Pantallas | Al cerrar sesión, el equipo sigue suscrito a los avisos de transporte de esa campaña, y quien use ese celular después los vería. Falta ver la entrega real: necesita las llaves de avisos y el servicio de Google o Apple. | — | por validar | 19 nov 2026 |
| 12 | Aislamiento entre campañas | El resumen de Distancia muestra el gasto de Google de toda la plataforma. Es la decisión del punto 44 (un solo cupo para todas) y no deja ver datos de otra campaña. | — | descartado | 19 nov 2026 |
