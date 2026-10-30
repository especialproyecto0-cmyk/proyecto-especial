import { describe, expect, it } from 'vitest'
import { deflateRawSync } from 'node:zlib'
import { zipEntries } from './zipReader.js'

// Arma un .zip de verdad, a mano: una guardada tal cual y otra comprimida
function makeZip(files) {
  const enc = new TextEncoder()
  const locals = []
  const centrals = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const data = f.deflate ? deflateRawSync(f.data) : f.data
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(6, 0x800, true)
    local.setUint16(8, f.deflate ? 8 : 0, true)
    local.setUint32(18, data.length, true)
    local.setUint32(22, f.data.length, true)
    local.setUint16(26, name.length, true)
    locals.push(new Uint8Array(local.buffer), name, data)
    const central = new DataView(new ArrayBuffer(46))
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(8, 0x800, true)
    central.setUint16(10, f.deflate ? 8 : 0, true)
    central.setUint32(20, data.length, true)
    central.setUint32(24, f.data.length, true)
    central.setUint16(28, name.length, true)
    central.setUint32(42, offset, true)
    centrals.push(new Uint8Array(central.buffer), name)
    offset += 30 + name.length + data.length
  }
  const size = centrals.reduce((s, b) => s + b.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, size, true)
  end.setUint32(16, offset, true)
  return new Blob([...locals, ...centrals, new Uint8Array(end.buffer)])
}

const bytes = (text) => new TextEncoder().encode(text)

describe('El lector de .zip', () => {
  it('saca cada archivo, guardado tal cual o comprimido, sin las carpetas', async () => {
    const big = 'foto '.repeat(2000)
    const zip = makeZip([
      { name: 'fotos/', data: bytes('') },
      { name: 'fotos/1045000000.jpg', data: bytes('uno') },
      { name: 'fotos/CC 1.050.000.001.jpg', data: bytes(big), deflate: true },
    ])
    const entries = await zipEntries(zip)
    expect(entries.map((e) => e.name)).toEqual(['fotos/1045000000.jpg', 'fotos/CC 1.050.000.001.jpg'])
    expect(await (await entries[0].read()).text()).toBe('uno')
    expect(await (await entries[1].read()).text()).toBe(big)
    expect(entries[1].size).toBe(big.length)
  })
  it('avisa si no es un .zip', async () => {
    await expect(zipEntries(new Blob([bytes('esto no es un zip')]))).rejects.toThrow('No es un .zip')
  })
})
