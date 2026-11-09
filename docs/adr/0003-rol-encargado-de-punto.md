# 0003. Rol «Encargado de punto», con ayudantes

- Estado: Propuesto (decidido con el usuario el 8 nov 2026; falta el «dale» para programarlo)

## Contexto

En cada punto, de 1 a 3 personas reciben los carros y se los entregan a los líderes. Trabajan de
pie, en el celular, a veces sin señal, y solo les importa su punto. Hay que saber quién entregó cada
carro.

## Decisión

- Rol nuevo «Encargado de punto» (nombre interno propuesto: `encargado_punto`). Lo asigna el admin de
  la campaña a un punto. Las cuentas se crean en Credenciales.
- Ve y trabaja solo su punto, en una pantalla pensada para el celular: «+ Llegó un carro»,
  Disponibles, «Asignar a un líder», Entregados y Alertas.
- Puede crear sus ayudantes, igual que el coordinador (mismo patrón:
  `backend-eve/src/digitizers/coordinator-helpers.*`). Los ayudantes trabajan en el punto de su
  encargado.
- El acceso vence al terminar el día de elecciones (hora configurable).

## Alternativas

- Usar el rol Coordinador: ve mucho más de lo que necesita.
- Usar los ayudantes del coordinador: no están atados a un punto.
- Cuentas compartidas por punto: no queda quién entregó cada carro.

## Consecuencias

- Un rol más en permisos, menú, Credenciales y QA.
- Cada entrega queda con la persona que la confirmó.
