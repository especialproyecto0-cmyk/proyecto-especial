# Decisiones de arquitectura (ADR)

Un ADR es una nota corta que guarda **una decisión grande de arquitectura**: qué se decidió, por qué y
qué otras opciones se dejaron. Se escribe solo para lo grande (dónde viven los datos, cómo se avisa,
roles nuevos, servicios nuevos); lo demás (pantallas, textos, ajustes) sigue solo en
[`docs/contexto.md`](../contexto.md). Cada ADR se enlaza en una línea en `contexto.md` §8.

## Cómo se escribe

Archivo `docs/adr/NNNN-titulo-corto.md`, con el número que sigue, y estas partes:

- **Estado**: Propuesto, Aceptado o Reemplazado por NNNN, con la fecha.
- **Contexto**: qué pasa y por qué hay que decidir.
- **Decisión**: lo que se decidió.
- **Alternativas**: lo que se pensó y por qué no.
- **Consecuencias**: lo que cambia o hay que cuidar.

Un ADR no se borra. Si la decisión cambia, se escribe otro y el viejo queda «Reemplazado por NNNN».
Se sube junto con el cambio que lo usa.

## Lista

| Número | Decisión | Estado |
| --- | --- | --- |
| [0001](0001-registrar-decisiones-con-adr.md) | Registrar las decisiones grandes con ADR | Aceptado (8 nov 2026) |
| [0002](0002-transporte-dia-de-elecciones.md) | Transporte del día de elecciones: carros por coordinador, inventario de confianza y entregas | Aceptado (10 nov 2026) |
| [0003](0003-rol-encargado-de-punto.md) | Rol «Encargado de punto»: un usuario por punto, en varios celulares | Aceptado (10 nov 2026) |
| [0004](0004-avisos-al-instante-y-notificaciones.md) | Avisos al instante y notificaciones al celular | Aceptado (10 nov 2026) |
| [0005](0005-puntos-de-transporte-de-la-plataforma.md) | Puntos de transporte de toda la plataforma | Aceptado (10 nov 2026) |
| [0006](0006-libreta-del-visor.md) | «Mi libreta» del Visor: notas privadas y reuniones con lista de asistencia | Aceptado (8 nov 2026) |
| [0007](0007-libreta-del-visor-para-el-admin.md) | Lo que el Admin ve de «Mi libreta» del Visor: reuniones para mirar, notas con el código | Aceptado (9 nov 2026, ajustado el 10 nov) |
| [0008](0008-rastro-de-afiliados-eliminados.md) | El rastro de los afiliados eliminados y la alerta si vuelven a entrar | Aceptado (10 nov 2026) |
| [0009](0009-contactos-del-visor.md) | Contactos del Visor y «Del Visor» del Admin, con envío en bloque | Aceptado (10 nov 2026) |
| [0010](0010-movimientos-de-cada-campana.md) | Movimientos de cada campaña: historial en calendario (solo el Super Admin) | Aceptado (10 nov 2026) |
| [0011](0011-modo-discreto.md) | Modo discreto: que la gente de fuera no vea el nombre EVE | Aceptado (11 nov 2026); por campaña, reemplazado por 0015 |
| [0012](0012-historial-de-lo-delicado.md) | Historial de lo delicado: quién descargó, borró, pasó o cambió permisos | Aceptado (14 nov 2026) |
| [0013](0013-recuperar-cuentas-eliminadas.md) | Recuperar una cuenta eliminada con su mismo usuario e historial | Aceptado (17 nov 2026) |
| [0014](0014-auxiliar-del-visor.md) | El Auxiliar del Visor: una cuenta propia que trabaja en la libreta de su Visor | Aceptado (19 nov 2026) |
| [0015](0015-modo-discreto-en-toda-la-app.md) | Modo discreto en toda la app: un solo interruptor del Super Admin | Aceptado (20 nov 2026) |
| [0016](0016-actividades-con-los-lideres.md) | Actividades con los líderes: entregas con foto que hacen los coordinadores y los pedagogos | Aceptado (21 nov 2026) |
| [0017](0017-carros-recomendados.md) | Carros recomendados: la campaña recomienda gente a la empresa | Aceptado (22 nov 2026) |
| [0018](0018-quitar-el-censo-a-una-campana.md) | Quitarle el cruce con el censo a una campaña (y devolvérselo) | Aceptado (23 nov 2026) |
| [0019](0019-vigia-aparte-de-eve.md) | El vigía: un servicio aparte de EVE que avisa al celular | Aceptado (26 nov 2026) |
| [0020](0020-eliminados-al-integrar-y-modo-planilla.md) | Los eliminados al integrar, Validación › Afiliados eliminados y el modo planilla por defecto | Aceptado (27 nov 2026) |
| [0021](0021-el-lider-digita-su-propia-gente.md) | El líder digita su propia gente, si el Admin se lo prende | Aceptado (12 dic 2026) |
| [0022](0022-campos-a-la-medida-y-nombres.md) | Campos obligatorios a la medida de cada persona, suspender coordinadores y nombres con mayúscula inicial | Aceptado (13 dic 2026) |
| [0023](0023-palabras-neutras-para-la-gente-de-calle.md) | Palabras neutras para la gente de calle, y la frase, el color y el fondo del modo discreto | Aceptado (14 dic 2026), fase 1 |
