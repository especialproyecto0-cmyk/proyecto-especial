// Una señal que se aborta si quien pidió algo se va antes de recibir la respuesta (cerró la pantalla o se cortó la
// conexión): así no se le guarda el turno ni se arma lo que nadie va a recibir (hallazgos n.º 65 y 70). Se mira la
// respuesta y no el pedido: en Node, el «close» del pedido llega también cuando se termina de leer su cuerpo.
interface ResponseLike {
  writableFinished?: boolean;
  once(event: 'close', listener: () => void): unknown;
}

interface RequestLike {
  socket?: { destroyed?: boolean } | null;
  res?: ResponseLike;
}

export function leftSignal(req: RequestLike): AbortSignal | undefined {
  const res = req?.res;
  if (!res) return undefined;
  const left = new AbortController();
  // Puede que ya se haya ido antes de llegar aquí
  if (req.socket?.destroyed) left.abort();
  else
    res.once('close', () => {
      if (!res.writableFinished) left.abort();
    });
  return left.signal;
}
