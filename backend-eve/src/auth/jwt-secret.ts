// JWT_SECRET (opcional): en producción, cada instalación debe tener la suya
// propia en Railway, generada al azar — sin esto, cualquiera que vea el código
// podría fabricarse un token válido. Sin la variable (como en desarrollo
// local), sigue funcionando con esta clave fija de siempre. Es una función (y
// no una constante) para leer la variable cuando ya se cargó el .env.
export function jwtSecret(): string {
  return process.env.JWT_SECRET ?? 'eve-dev-secret-cambiar-en-produccion';
}
