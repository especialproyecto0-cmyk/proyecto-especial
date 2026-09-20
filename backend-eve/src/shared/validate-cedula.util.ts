// Una cédula colombiana es solo números y tiene máximo 10 dígitos. Elector
// rechaza en su import cualquier cédula que no cumpla esto (se confirmó
// comparando Personal.DBF: varias de las cédulas que a nosotros nos salían
// "sin censo" de más tenían 11 dígitos y Elector nunca las dejó entrar). EVE
// antes las aceptaba igual, así que terminábamos con gente en el sistema que
// nunca se iba a poder cruzar contra el censo por venir mal escrita desde el
// Excel — no es un error de EVE, es un dato de entrada inválido.
export function cedulaValidationError(cedula: string): string | null {
  const value = (cedula ?? '').trim();
  if (!value) return 'Falta la cédula';
  if (!/^\d{1,10}$/.test(value)) {
    return `Cédula inválida "${value}": debe tener solo números y máximo 10 dígitos`;
  }
  return null;
}
