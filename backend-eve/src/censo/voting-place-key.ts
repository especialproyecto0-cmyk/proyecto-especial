// Llave que une Censo.DBF (enteros: 3, 1, 90) con divipol.DBF (texto: '03', '001', '90').
const pad = (value: number | string, width: number) => String(value).trim().padStart(width, '0');

export function buildVotingPlaceKey(
  dep: number | string,
  mun: number | string,
  zon: number | string,
  pue: string,
): string {
  return `${pad(dep, 2)}-${pad(mun, 3)}-${pad(zon, 2)}-${pad(pue, 2)}`;
}
