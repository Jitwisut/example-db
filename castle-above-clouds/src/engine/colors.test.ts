import { describe, expect, it } from 'vitest'
import { LIGHT_COLORS, lightColor, roofHex } from './colors'

describe('Color parser (Thai, English, Hex, Fallback)', () => {
  it('parses Thai, English, short hex, and long hex colors accurately', () => {
    expect(lightColor('แดง')).toEqual({ ok: true, hex: LIGHT_COLORS.red })
    expect(lightColor('ฟ้า')).toEqual({ ok: true, hex: LIGHT_COLORS.cyan })
    expect(lightColor('ม่วง')).toEqual({ ok: true, hex: LIGHT_COLORS.purple })
    expect(lightColor('blue')).toEqual({ ok: true, hex: LIGHT_COLORS.blue })
    expect(lightColor('#0f0')).toEqual({ ok: true, hex: '#00ff00' })
    expect(lightColor('#00E0FF')).toEqual({ ok: true, hex: '#00e0ff' })
  })

  it('falls back gracefully to warm for unknown values', () => {
    expect(lightColor('not-a-real-color')).toEqual({ ok: false, hex: LIGHT_COLORS.warm })
  })

  it('computes roofHex for both preset names and custom colors', () => {
    expect(roofHex('red')).toBe('#a2362b')
    expect(roofHex('น้ำเงิน')).toBe('#345d96')
    expect(roofHex('#ffffff')).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('does not leak Object.prototype properties for keys like constructor or toString', () => {
    expect(lightColor('constructor')).toEqual({ ok: false, hex: LIGHT_COLORS.warm })
    expect(lightColor('toString')).toEqual({ ok: false, hex: LIGHT_COLORS.warm })
    expect(lightColor('__proto__')).toEqual({ ok: false, hex: LIGHT_COLORS.warm })
    expect(typeof roofHex('constructor')).toBe('string')
    expect(roofHex('constructor')).toMatch(/^#[0-9a-f]{6}$/)
    expect(roofHex('toString')).toMatch(/^#[0-9a-f]{6}$/)
  })
})
