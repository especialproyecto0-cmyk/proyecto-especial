# EVE

## Investigar el código: primero Graphify

Antes de buscar o leer archivos para entender el código (dónde está algo, qué lo llama, qué toca un cambio), consulta el grafo de Graphify: gasta muchos menos tokens que recorrer archivos. Abre un archivo solo cuando ya sepas cuál y qué líneas necesitas.

- Instalar si falta: `uv tool install graphifyy` (o `pip install graphifyy`). El comando es `graphify`.
- Armar o refrescar el grafo, desde la raíz: `graphify update .` (unos 15 s; lee el código y los títulos de los `.md`, todo local y sin IA). Hacerlo al empezar a investigar y después de cambiar código.
- Consultar con los nombres del código, en inglés (las frases en español no encuentran nada):
  - `graphify explain "<archivo>::<símbolo>"`: quién lo llama y qué llama, con archivo y línea. Ej.: `graphify explain "backend-eve/src/census/census.service.ts::.crossAffiliates()"`.
  - `graphify query "<nombres de funciones o clases>" --budget 1500`: lo que rodea a esas piezas.
  - `graphify path "A" "B" --undirected`: cómo se conectan dos piezas.
  - Si un nombre está en dos archivos, Graphify lo dice: repetir con `"<archivo>::<símbolo>"`.
  - `graphify-out/GRAPH_REPORT.md`: los grupos del código y las piezas centrales.
- Solo análisis local: no usar `graphify extract` sin `--code-only`, `graphify label`, `graphify add` ni `graphify clone`, que mandan contenido a un modelo de IA o a internet.
- `graphify-out/` no se sube al repositorio (está en `.gitignore`).
- Si el grafo no alcanza (código recién escrito sin refrescar, textos de pantalla, SQL dentro de strings), buscar con grep como siempre.
