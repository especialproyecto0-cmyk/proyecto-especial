# 0017. Carros recomendados: la campaña recomienda gente a la empresa

- Estado: Aceptado (22 nov 2026). Reemplaza en el ADR 0002 la parte de los «carros de confianza = inventario» que
  cuentan dentro del número del coordinador. Ver `docs/contexto.md`, puntos 34 y 65, y la maqueta
  https://claude.ai/artifact/4MrcAaY8G2Dge1FNeJ9rTZ (privada).

## Contexto

En el ADR 0002 los carros de confianza eran un inventario de cada coordinador: solo los anotaba el que tenía carros
asignados, no pasaban de su número y se restaban de lo que ponía la empresa en su punto («tiene 10, anota 3: la empresa
pone 7»).

El usuario (19 y 22 nov 2026): «los carros recomendados están en la misma pool de carros de la empresa, la empresa lo
maneja»; «el punto no lo define el coordinador, lo define la empresa al momento de registrarlo»; «cualquiera puede meter
carros de confianza, o sea el coordinador obvio si le habilitamos la opción; nosotros solo recomendamos gente para que
pueda trabajar con la empresa»; y que la empresa necesita también la cédula del conductor.

## Decisión

- **Se llaman «Carros recomendados».** La tabla sigue siendo `transport_trusted_cars` (cambiarle el nombre no aporta y
  arriesga los datos).
- **Quién recomienda lo decide el Admin** (`TransportSettings.recommendMode`): «Todos los coordinadores» (`all`) o
  «Solo los que escojas» (`some`, la lista en `transport_recommenders`). No importa si el coordinador tiene carros
  asignados. El Admin también agrega carros; quedan como recomendados por «La campaña» (`coordinatorCedula` en null).
  - Una campaña de antes (`recommendMode` sin decidir) pasa la primera vez a «Solo los que escojas» con los que ya podían
    anotar (los que tenían carros) o ya anotaron: nadie pierde el permiso que tenía. Una campaña nueva arranca sin nadie
    escogido.
  - Si el Admin le quita el permiso a alguien, lo que ya recomendó se queda en la lista; él lo ve sin poder cambiarlo.
- **Sin tope y sin restarse.** No tienen punto ni cuentan en el número de nadie: el número fijo de cada coordinador es
  lo que debe salir para sus líderes, y la empresa decide a qué punto va cada carro. Se quitan «De confianza» y «La
  empresa pone» de Puntos, de Carros por coordinador y del Excel, y la pregunta al bajarle el número a un coordinador.
- **Datos:** placa, conductor, **cédula del conductor** (`driverCedula`, de 5 a 11 números; obligatoria al recomendar
  o corregir) y celular. Los anotados antes del cambio quedan con «Falta la cédula» hasta que alguien la ponga.
- **Una placa va una sola vez en la campaña.** Al recomendar una que ya está, la app dice quién la recomendó («Esa
  placa ya la recomendó Jorge Pérez», «Ya recomendaste esa placa» o «Esa placa ya está en la lista de la campaña»).
  Las repetidas de antes se marcan para que el Admin decida.
- **La fecha de cierre** se queda: hasta entonces los habilitados recomiendan, corrigen y quitan los suyos; después
  solo los ven. El Admin puede seguir agregando y corrigiendo.
- **Rutas:** `GET /transport/plan/recommenders` (Admin y Visor; por páginas con buscador y filtros),
  `GET /transport/plan/recommenders/cedulas` y `PUT /transport/plan/recommenders` (`add`/`remove`, por partes; solo el
  Admin), `POST /transport/plan/trusted` (el Admin agrega) y `recommendMode` en `PATCH /transport/plan/settings`.
- **El Excel para la empresa:** la hoja «Carros recomendados» con placa, conductor, cédula del conductor («FALTA» si no
  la tiene), celular, quién lo recomendó («LA CAMPAÑA» para los del Admin), fecha y si está dos veces. Va comprimido.
- **El día de elecciones** no cambia: el encargado escribe la placa y la app la reconoce con el conductor y «Recomendado
  por …». La entrega cuenta para el coordinador del líder que se lleva el carro, no para quien lo recomendó. La cédula
  del conductor **no** va a los celulares de los puntos: para entregar no hace falta.

## Alternativas

- Seguir con el inventario por coordinador (lo de antes): la empresa maneja todos los carros y el coordinador solo
  recomienda gente.
- Dejar que cualquier coordinador recomiende siempre: el usuario quiere habilitarlo («si le habilitamos la opción»).
- Un tope por coordinador: no lo pidió; cada uno recomienda los que consiga.
- Que el coordinador escoja el punto del carro: lo decide la empresa.
- Un tercer modo «los que tienen carros asignados»: con «Solo los que escojas» y el filtro «Con carros asignados» de la
  ventana se hace lo mismo en dos toques.

## Consecuencias

- Columnas nuevas: `transport_settings.recommendMode` y `transport_trusted_cars.driverCedula`; `coordinatorCedula`
  queda opcional (varchar, como era, para que la base no la borre al cambiarla). Tabla nueva por campaña:
  `transport_recommenders`.
- La cédula del conductor es un dato personal: está en la lista del Admin, el Visor y el coordinador que lo recomendó, y
  en el Excel (que ya queda en el Historial de lo delicado, ahora con esa columna).
- El enlace viejo de la pestaña (`#/transporte/confianza`) sigue llevando a «Carros recomendados».
