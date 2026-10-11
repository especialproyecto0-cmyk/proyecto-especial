import { describe, it, expect } from 'vitest'
import { browserUploadError, corsHint } from './s3Check.js'

describe('s3Check', () => {
  it('explica los errores de Amazon al subir desde el navegador', () => {
    expect(browserUploadError({ status: 403, body: '<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>' })).toMatch(
      /política eve-app-s3/,
    )
    expect(
      browserUploadError({
        status: 403,
        body: '<Error><Code>AccessDenied</Code><Message>Invalid according to Policy: Policy expired.</Message></Error>',
      }),
    ).toMatch(/vencido o mal firmado/)
    expect(browserUploadError({ status: 400, body: '<Error><Code>EntityTooLarge</Code></Error>' })).toMatch(/tamaño/)
    expect(browserUploadError({ status: 500, body: '', origin: 'https://x.app' })).toBe(
      'Amazon respondió 500 al subir desde el navegador (https://x.app).',
    )
  })

  it('el aviso de CORS dice la dirección exacta', () => {
    expect(corsHint('https://eve-sigma-five.vercel.app')).toContain('"https://eve-sigma-five.vercel.app"')
  })
})
