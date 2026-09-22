import { v2 as cloudinary } from 'cloudinary';

// Lee una variable de entorno y falla con un mensaje claro si no existe —
// así, si el .env está mal armado, te enteras al arrancar el backend, con un
// error que dice exactamente qué falta, en vez de un error raro más adelante.
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Falta la variable de entorno ${name} — revisa tu archivo .env`);
  }
  return value;
}

export const CLOUDINARY_CLOUD_NAME = requireEnv('CLOUDINARY_CLOUD_NAME');
export const CLOUDINARY_API_KEY = requireEnv('CLOUDINARY_API_KEY');
export const CLOUDINARY_API_SECRET = requireEnv('CLOUDINARY_API_SECRET');

cloudinary.config({
  cloud_name: CLOUDINARY_CLOUD_NAME,
  api_key: CLOUDINARY_API_KEY,
  api_secret: CLOUDINARY_API_SECRET,
});

export { cloudinary };
