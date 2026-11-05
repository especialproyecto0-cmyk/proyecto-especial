// Para ordenar por cédula como número y no como texto: «1, 2, 10» y no «1, 10, 2». Con ceros a la
// izquierda, la más corta va primero y las del mismo largo quedan en su orden (igual que el servidor:
// primero el largo y después la cédula, ver orderByFor en backend-eve/src/affiliates/affiliate-page.ts).
export const cedulaSortKey = (cedula) => String(cedula ?? '').padStart(15, '0')
