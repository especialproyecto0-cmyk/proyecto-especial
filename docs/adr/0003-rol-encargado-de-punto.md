# 0003. Rol «Encargado de punto»: un usuario por punto, en varios celulares

- Estado: Aceptado (decidido con el usuario el 8 nov 2026, corregido el 10 nov 2026 y aprobado ese día
  con «dale, hazlo así»; programado en la rama `claude/ecstatic-maxwell-ky0tyy`)

## Contexto

Cada punto tiene un encargado, pero solo no alcanza: otras personas tienen que entrar y anotar con
él. Trabajan de pie, en el celular, a veces sin señal, y solo les importa su punto. Hay que saber
quién entregó cada carro.

## Decisión

- Rol nuevo «Encargado de punto» (nombre interno propuesto: `encargado_punto`). **Un usuario por
  punto**: el admin lo crea en Transporte › Puntos, con el nombre y el celular del encargado, y ve su
  usuario y contraseña, como los de los ayudantes del coordinador.
- El mismo usuario se puede abrir en **varios celulares a la vez**. La primera vez, cada celular
  pregunta «¿Quién usa este celular?» (el encargado, alguien que ya anota en el punto u otra persona,
  con su nombre y, si quiere, su celular). Cada entrega queda con ese nombre.
- Ve y trabaja solo su punto, en una pantalla pensada para el celular: «Entregar carro», «Llegó un
  carro, todavía sin líder», los que esperan líder, las últimas entregas y «Necesito más carros».
  Lo que anota uno lo ven todos los celulares del punto al instante.
- Propuesta: sirve desde 3 días antes para practicar (lo de práctica no cuenta) hasta la medianoche
  del día de elecciones (hora configurable).

## Alternativas

- Ayudantes con cuenta propia (la primera propuesta): el día no hay tiempo de crear cuentas.
- Cuenta compartida sin preguntar quién es: no queda quién entregó cada carro.
- Usar el rol Coordinador: ve mucho más de lo que necesita.

## Consecuencias

- Un rol más en permisos, menú, Credenciales y QA.
- La contraseña del punto pasa de mano en mano: por eso vence a medianoche, y el admin puede
  cambiarla y cerrar todos los celulares del punto.
- El nombre de quien entregó es el que dio ese celular, no una cuenta propia.
