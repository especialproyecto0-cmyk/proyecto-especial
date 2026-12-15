// Quita las barras del final de un camino («/affiliates///» → «/affiliates»), recorriéndolo una sola vez. La expresión
// que había (/\/+$/) tardaba con el cuadrado del largo en un camino con muchas barras seguidas que no van al final, y
// corre antes de revisar los permisos, en cada pedido (hallazgo n.º 174).
export function trimTrailingSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path.charCodeAt(end - 1) === 47) end--;
  return path.slice(0, end);
}
