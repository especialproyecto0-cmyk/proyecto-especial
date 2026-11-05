// «1 líder», «2 líderes», «1.250 afiliados»: el número con puntos de mil y la palabra en singular o plural
export const plural = (n, one, many) => {
  const value = Number(n) || 0
  return `${value.toLocaleString('es-CO')} ${value === 1 ? one : many}`
}
