// Procesa una lista de elementos con un número FIJO de "trabajadores" corriendo
// en paralelo (ej. 20), en vez de uno por uno. Cada trabajador toma el siguiente
// elemento disponible apenas termina el anterior, así siempre hay 20 peticiones
// "en vuelo" al mismo tiempo contra la base de datos — esto es lo que realmente
// ayuda cuando la base está en la nube (Railway) y cada consulta tarda por la red,
// no por la base en sí.
export async function processConcurrently<T, R>(
    items: T[],
    concurrency: number,
    worker: (item: T) => Promise<R>,
): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let nextIndex = 0;

    async function runWorker(): Promise<void> {
        while (nextIndex < items.length) {
            const currentIndex = nextIndex++;
            results[currentIndex] = await worker(items[currentIndex]);
        }
    }

    const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker());
    await Promise.all(workers);

    return results;
}