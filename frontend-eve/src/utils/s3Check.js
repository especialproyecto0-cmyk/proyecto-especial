// Prueba de conexión con Amazon S3 (Super Admin › Respaldos): la parte del
// navegador. Subir directo a Amazon desde la app depende del CORS del bucket
// de fotos; si el navegador no puede, se explica qué revisar.

// Respuesta de error de Amazon (XML) → texto para quien configuró la cuenta.
export function browserUploadError({ status, body, origin }) {
  const code = /<Code>([^<]+)<\/Code>/.exec(body ?? '')?.[1] ?? ''
  const message = /<Message>([^<]+)<\/Message>/.exec(body ?? '')?.[1] ?? ''
  if (code === 'AccessDenied' && /policy|expired/i.test(message))
    return 'Amazon rechazó el permiso de subida (vencido o mal firmado). Vuelve a probar; si se repite, revisa la hora del servidor.'
  if (code === 'AccessDenied')
    return 'Amazon negó la subida: revisa que el usuario eve-app tenga la política eve-app-s3 con el bucket de fotos.'
  if (code === 'EntityTooLarge') return 'Amazon rechazó la imagen de prueba por tamaño.'
  if (code) return `Amazon respondió un error (${code})${message ? `: ${message}` : ''}.`
  return `Amazon respondió ${status} al subir desde el navegador${origin ? ` (${origin})` : ''}.`
}

// El navegador bloquea la subida (no llega ni la respuesta) cuando el CORS
// del bucket no incluye esta dirección.
export const corsHint = (origin) =>
  `El navegador no pudo subir a Amazon: revisa el CORS del bucket de fotos. Debe tener exactamente "${origin}" (con https y sin / al final).`

// Una imagen PNG chiquita, hecha en el navegador, para la prueba.
export async function tinyPng() {
  const canvas = document.createElement('canvas')
  canvas.width = 8
  canvas.height = 8
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#0066cc'
  ctx.fillRect(0, 0, 8, 8)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}
