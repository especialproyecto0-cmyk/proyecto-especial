// Lo que Amazon responde cuando algo falla, en palabras para quien
// configuró la cuenta (Super Admin): qué revisar y dónde.
export function explainS3Error(err: unknown, bucket?: string): string {
  const e = err as {
    name?: string;
    Code?: string;
    code?: string;
    message?: string;
    $metadata?: { httpStatusCode?: number };
  };
  // Los errores de Amazon traen su código en name; los de red, en code (y name = 'Error')
  const code =
    e?.Code ??
    (e?.name && e.name !== 'Error' ? e.name : undefined) ??
    e?.code ??
    '';
  const status = e?.$metadata?.httpStatusCode;
  const b = bucket ? `«${bucket}»` : 'el bucket';
  switch (code) {
    case 'InvalidAccessKeyId':
      return 'Amazon no reconoce la clave de acceso: revisa AWS_ACCESS_KEY_ID en Railway (que esté completa, sin espacios).';
    case 'SignatureDoesNotMatch':
      return 'La clave secreta no corresponde a la clave de acceso: vuelve a copiar AWS_SECRET_ACCESS_KEY en Railway (sin espacios).';
    case 'AccessDenied':
    case 'AllAccessDisabled':
      return `Amazon negó el permiso sobre ${b}: revisa que el usuario eve-app tenga la política eve-app-s3 y que el nombre del bucket esté bien escrito en ella.`;
    case 'NoSuchBucket':
      return `No existe ${b}: revisa el nombre en S3_BUCKET_IMAGENES / S3_BUCKET_RESPALDOS.`;
    case 'PermanentRedirect':
    case 'AuthorizationHeaderMalformed':
    case 'IllegalLocationConstraintException':
      return `${b} está en otra región: AWS_REGION debe ser la región del bucket (us-east-2 = Ohio).`;
    case 'InvalidRequest':
      return `Amazon rechazó la petición sobre ${b}: ${e?.message ?? 'petición inválida'}.`;
    case 'ENOTFOUND':
    case 'ECONNREFUSED':
    case 'ECONNRESET':
    case 'ETIMEDOUT':
    case 'TimeoutError':
      return 'No se pudo conectar con Amazon desde el servidor. Intenta de nuevo en unos minutos.';
  }
  if (status === 301)
    return `${b} está en otra región: AWS_REGION debe ser us-east-2 (Ohio).`;
  if (status === 403)
    return `Amazon negó el permiso sobre ${b}: revisa la política eve-app-s3 del usuario eve-app.`;
  if (status === 404)
    return `No existe ${b}: revisa el nombre en las variables de Railway.`;
  return `Amazon respondió un error${code ? ` (${code})` : ''}: ${e?.message ?? String(err)}`;
}
