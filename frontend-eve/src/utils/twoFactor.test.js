import { describe, expect, it } from 'vitest'
import {
  cleanAppCode,
  cleanBackupCode,
  codeError,
  isAppCode,
  isBackupCode,
  recoveryFileName,
  recoveryFileText,
  recoveryLeftText,
  recoveryLow,
  showBackupCode,
} from './twoFactor.js'

describe('lo que se escribe', () => {
  it('el código de la app: solo los 6 números', () => {
    expect(cleanAppCode(' 123 456 ')).toBe('123456')
    expect(cleanAppCode('1234567')).toBe('123456')
    expect(isAppCode('123456')).toBe(true)
    expect(isAppCode('12345')).toBe(false)
  })

  it('uno de respaldo: en mayúsculas, con el guion solo para verlo', () => {
    expect(cleanBackupCode('k7pm-3qxd')).toBe('K7PM3QXD')
    expect(showBackupCode('K7PM3QXD')).toBe('K7PM-3QXD')
    expect(showBackupCode('K7P')).toBe('K7P')
    expect(isBackupCode('K7PM3QXD')).toBe(true)
    expect(isBackupCode('K7PM3QX')).toBe(false)
  })
})

describe('los códigos de respaldo', () => {
  it('el archivo trae los 10, quién y cuándo', () => {
    const date = new Date('2026-10-31T15:00:00Z')
    const text = recoveryFileText(['AAAA-BBBB', 'CCCC-DDDD'], 'jorge.super', date)
    expect(text).toContain('Usuario: jorge.super')
    expect(text).toContain(' 1. AAAA-BBBB\r\n 2. CCCC-DDDD')
    expect(text).toContain('sirve una sola vez')
    expect(recoveryFileName(date)).toBe('eve-codigos-de-respaldo-2026-10-31.txt')
  })

  it('avisa cuando quedan 3 o menos', () => {
    expect(recoveryLow(3)).toBe(true)
    expect(recoveryLow(4)).toBe(false)
    expect(recoveryLow(undefined)).toBe(false)
    expect(recoveryLeftText(1)).toBe('Te queda 1 código de respaldo')
    expect(recoveryLeftText(0)).toBe('Ya no te quedan códigos de respaldo')
    expect(recoveryLeftText(7)).toBe('Te quedan 7 códigos de respaldo')
  })
})

describe('un código que no pasó', () => {
  const fail = (status, data) => ({ response: { status, data } })

  it('malo: el texto del servidor y, si quedan pocos, cuántos intentos', () => {
    expect(codeError(fail(401, { message: 'Ese código no es correcto', attemptsLeft: 4 }))).toEqual({
      text: 'Ese código no es correcto',
      warning: '',
    })
    expect(codeError(fail(400, { message: 'Ese código no es correcto', attemptsLeft: 2, pauseMinutes: 15 })).warning).toBe(
      'Te quedan 2 intentos. Después tendrás que esperar 15 minutos.',
    )
  })

  it('demasiados intentos: la pausa; el pase vencido: volver a empezar; sin señal', () => {
    expect(codeError(fail(429, { retryAfterSeconds: 600 })).pause.text).toContain('espera 10 minutos')
    expect(codeError(fail(401, { message: 'Pasaron más de 10 minutos.' }))).toEqual({ text: 'Pasaron más de 10 minutos.', restart: true })
    expect(codeError(new Error('Network Error')).text).toContain('Sin señal')
  })
})
