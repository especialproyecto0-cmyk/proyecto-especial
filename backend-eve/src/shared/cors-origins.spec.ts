import { describe, it, expect } from 'vitest';
import { corsOrigins } from './cors-origins.js';

describe('CORS_ORIGIN', () => {
  it('acepta la dirección tal cual, con "/" al final, con comillas o con espacios', () => {
    for (const value of [
      'https://eve-sigma-five.vercel.app',
      'https://eve-sigma-five.vercel.app/',
      '"https://eve-sigma-five.vercel.app"',
      " 'https://eve-sigma-five.vercel.app/' ",
      '\u200Bhttps://eve-sigma-five.vercel.app\uFEFF',
      'https://eve-sigma-five.vercel.app\u00A0',
    ])
      expect(corsOrigins(value)).toEqual(['https://eve-sigma-five.vercel.app']);
  });

  it('varias separadas por comas; vacía o sin definir: la de Vite en el computador', () => {
    expect(
      corsOrigins('http://localhost:5173, http://192.168.1.5:5173/'),
    ).toEqual(['http://localhost:5173', 'http://192.168.1.5:5173']);
    expect(corsOrigins(undefined)).toEqual(['http://localhost:5173']);
    expect(corsOrigins(' ')).toEqual(['http://localhost:5173']);
  });
});
