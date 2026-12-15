import { BadRequestException, CallHandler, ExecutionContext, Injectable, mixin, NestInterceptor, PayloadTooLargeException, Type } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Observable, finalize } from 'rxjs';

// Los archivos que se suben (Excel de cargas, cruce externo, censo extra, digitar sin internet) llegan
// a un temporal en el disco, no a la memoria del servidor, y con un tope de tamaño. Antes se recibían
// enteros en memoria y sin tope: unas pocas subidas grandes dejaban al servidor (uno para todas las
// campañas) sin memoria (hallazgo n.º 19 de docs/seguridad/hallazgos.md). El temporal se borra al
// terminar, salga bien o mal; los que hayan quedado de un servidor que se cayó, en la primera carga después.

// 500 MB: más de lo que el lector de Excel alcanza a leer (300 mil filas, ~275 MB, ya usan casi todo su
// tope de memoria), así que no frena ningún archivo que hoy funcione.
export const UPLOAD_MAX_MB = 500;

export const UPLOAD_DIR = join(tmpdir(), 'eve-cargas');

// Mismo texto en las pantallas (frontend-eve/src/utils/uploadLimit.js)
export function tooBigText(maxMb: number): string {
  return `El archivo pesa más de ${maxMb} MB. Pártelo en varios y súbelos por separado.`;
}

// Un temporal que quedó de antes (el servidor se cayó o se reinició a mitad de una subida)
const STALE_MS = 60 * 60 * 1000;
let ready = false;
function uploadDir(): string {
  if (ready) return UPLOAD_DIR;
  mkdirSync(UPLOAD_DIR, { recursive: true, mode: 0o700 });
  const now = Date.now();
  for (const name of readdirSync(UPLOAD_DIR)) {
    const path = join(UPLOAD_DIR, name);
    try {
      if (now - statSync(path).mtimeMs > STALE_MS) rmSync(path, { force: true });
    } catch {
      // Otro lo borró primero
    }
  }
  ready = true;
  return UPLOAD_DIR;
}

const storage = diskStorage({
  destination: (_req, _file, done) => {
    try {
      done(null, uploadDir());
    } catch (err) {
      done(err as Error, '');
    }
  },
  // Un nombre al azar: nunca el del archivo que mandaron
  filename: (_req, _file, done) => done(null, `${randomUUID()}.carga`),
});

// Con el archivo llegan unos pocos campos de texto (la hoja, las ciudades y el líder, coordinador o grupo; las
// pantallas mandan como mucho 3). Sin tope, un pedido con cientos de campos de 1 MB llenaba la memoria del servidor,
// uno para todas las campañas (hallazgo n.º 107). Pasado el tope, multer deja de guardar y se responde 400.
export const UPLOAD_MAX_FIELDS = 5;
const UPLOAD_FIELD_MAX_BYTES = 1024 * 1024;
export const TOO_MANY_FIELDS_TEXT = 'El formulario trae más datos de los esperados. Vuelve a subir el archivo desde la pantalla.';

// @UseInterceptors(UploadFile()) en vez de FileInterceptor('file', { storage: memoryStorage() }).
// El archivo queda en req.file.path (y req.file.size); se lee con readSheet(file).
export function UploadFile(field = 'file', maxMb = UPLOAD_MAX_MB): Type<NestInterceptor> {
  const Multer = FileInterceptor(field, {
    storage,
    limits: {
      fileSize: maxMb * 1024 * 1024,
      files: 1,
      fields: UPLOAD_MAX_FIELDS,
      fieldSize: UPLOAD_FIELD_MAX_BYTES,
      parts: UPLOAD_MAX_FIELDS + 1,
    },
  });

  @Injectable()
  class UploadFileInterceptor implements NestInterceptor {
    private readonly multer = new Multer();

    async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
      const req = context.switchToHttp().getRequest<{ file?: { path?: string } }>();
      let handled: Observable<unknown>;
      try {
        handled = await this.multer.intercept(context, next);
      } catch (err) {
        // Multer ya borró lo que alcanzó a escribir
        if (err instanceof PayloadTooLargeException) throw new PayloadTooLargeException(tooBigText(maxMb));
        // Los topes de campos de multer (en inglés): «Too many fields», «Too many parts», «Field value too long»
        if (err instanceof BadRequestException && /too many (fields|parts)|field value too long/i.test(err.message))
          throw new BadRequestException(TOO_MANY_FIELDS_TEXT);
        throw err;
      }
      return handled.pipe(
        finalize(() => {
          const path = req.file?.path;
          if (path) void rm(path, { force: true }).catch(() => undefined);
        }),
      );
    }
  }
  return mixin(UploadFileInterceptor);
}
