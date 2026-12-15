import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Cada candado de Postgres (pg_advisory_lock) tiene su propio número. El del índice de búsqueda tenía el mismo del
// respaldo de la noche: mientras se armaba un índice, el respaldo de todas las campañas no se hacía (tanda A4, n.º 176)
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('los candados de la base', () => {
  it('cada uno tiene un número distinto', () => {
    const seen = new Map<number, string>();
    const repeated: string[] = [];
    for (const file of sources(join(__dirname, '..'))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/(?:const|export const) ([A-Z_]+_LOCK) = ([\d_]+);/g)) {
        const n = Number(m[2].replace(/_/g, ''));
        const where = `${m[1]} (${file.split('/src/')[1]})`;
        if (seen.has(n)) repeated.push(`${n}: ${seen.get(n)} y ${where}`);
        else seen.set(n, where);
      }
    }
    expect(seen.size).toBeGreaterThan(8);
    expect(repeated).toEqual([]);
  });
});
