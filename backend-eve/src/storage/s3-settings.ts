import { S3Client } from '@aws-sdk/client-s3';

// Amazon S3 (en reemplazo de Cloudinary, por fases). Todo sale de las
// variables de Railway; aquí nunca se escribe ni se muestra una llave.
// S3_ENDPOINT es solo para pruebas locales con un S3 de mentira.
const REQUIRED = [
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_REGION',
  'S3_BUCKET_IMAGENES',
  'S3_BUCKET_RESPALDOS',
] as const;

export interface S3Settings {
  region: string;
  imagesBucket: string;
  backupsBucket: string;
  // Nombres de las variables que faltan (nunca sus valores)
  missing: string[];
}

export function s3Settings(env: NodeJS.ProcessEnv = process.env): S3Settings {
  return {
    region: env.AWS_REGION?.trim() ?? '',
    imagesBucket: env.S3_BUCKET_IMAGENES?.trim() ?? '',
    backupsBucket: env.S3_BUCKET_RESPALDOS?.trim() ?? '',
    missing: REQUIRED.filter((name) => !env[name]?.trim()),
  };
}

export function createS3Client(
  settings: S3Settings,
  env: NodeJS.ProcessEnv = process.env,
): S3Client {
  const endpoint = env.S3_ENDPOINT?.trim() || undefined;
  return new S3Client({
    region: settings.region,
    credentials: {
      accessKeyId: env.AWS_ACCESS_KEY_ID!.trim(),
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY!.trim(),
    },
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
  });
}
