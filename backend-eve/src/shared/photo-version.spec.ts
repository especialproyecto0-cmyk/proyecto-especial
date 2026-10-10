import { describe, it, expect } from 'vitest';
import { photoVersion } from './photo-version.js';

describe('photoVersion', () => {
  it('es el momento de la subida, en segundos: otra subida, otra URL', () => {
    expect(photoVersion(new Date('2026-10-10T12:00:00Z'))).toBe(1791633600);
    expect(photoVersion('2026-10-10T12:00:05Z')).toBe(1791633605);
  });

  it('sin fecha (o con una que no sirve), sin versión', () => {
    expect(photoVersion(null)).toBeUndefined();
    expect(photoVersion(undefined)).toBeUndefined();
    expect(photoVersion('no es fecha')).toBeUndefined();
  });
});
