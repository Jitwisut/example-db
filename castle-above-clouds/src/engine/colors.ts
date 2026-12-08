export const ROOF_HEX: Record<string, string> = {
  red: '#a2362b',
  green: '#56713f',
  slate: '#4d5d72',
  brown: '#6e4a31',
  cream: '#d8c7a0',
  blue: '#345d96',
  purple: '#67468c',
  gold: '#b88b3a',
  pink: '#b5567b',
  cyan: '#2d7b8c',
  crystal: '#5be4ff',
  aurora_roof: '#49e2b6',
}

export const LIGHT_COLORS: Record<string, string> = {
  warm: '#ffa64d',
  red: '#ff2a1f',
  orange: '#ff7a12',
  yellow: '#ffd21a',
  gold: '#ffca4a',
  green: '#2bdc4f',
  emerald: '#20c98a',
  blue: '#2a6bff',
  cyan: '#1fe0ff',
  purple: '#9b4dff',
  violet: '#a864ff',
  pink: '#ff3fa0',
  magenta: '#ff38c7',
  white: '#f4f1ea',
  default: '#ffa64d',
}

export const THAI_COLORS: Record<string, string> = {
  อุ่น: 'warm',
  แดง: 'red',
  ส้ม: 'orange',
  เหลือง: 'yellow',
  ทอง: 'gold',
  เขียว: 'green',
  น้ำเงิน: 'blue',
  ฟ้า: 'cyan',
  ม่วง: 'purple',
  ชมพู: 'pink',
  ขาว: 'white',
}

export const COLOR_PALETTE = [
  { id: 'warm', label: 'Warm', hex: LIGHT_COLORS.warm },
  { id: 'gold', label: 'Gold', hex: LIGHT_COLORS.gold },
  { id: 'red', label: 'Red', hex: LIGHT_COLORS.red },
  { id: 'pink', label: 'Pink', hex: LIGHT_COLORS.pink },
  { id: 'purple', label: 'Purple', hex: LIGHT_COLORS.purple },
  { id: 'blue', label: 'Blue', hex: LIGHT_COLORS.blue },
  { id: 'cyan', label: 'Cyan', hex: LIGHT_COLORS.cyan },
  { id: 'green', label: 'Green', hex: LIGHT_COLORS.green },
  { id: 'white', label: 'White', hex: LIGHT_COLORS.white },
] as const

export interface RoofSwatch {
  id: string
  label: string
  hex: string
  lockedKey?: string
}

export const ROOF_PALETTE: readonly RoofSwatch[] = [
  { id: 'red', label: 'Crimson', hex: ROOF_HEX.red },
  { id: 'slate', label: 'Slate', hex: ROOF_HEX.slate },
  { id: 'blue', label: 'Royal Blue', hex: ROOF_HEX.blue },
  { id: 'green', label: 'Moss', hex: ROOF_HEX.green },
  { id: 'purple', label: 'Amethyst', hex: ROOF_HEX.purple },
  { id: 'gold', label: 'Gilded', hex: ROOF_HEX.gold },
  { id: 'pink', label: 'Sakura', hex: ROOF_HEX.pink },
  { id: 'brown', label: 'Timber', hex: ROOF_HEX.brown },
  { id: 'cream', label: 'Ivory', hex: ROOF_HEX.cream },
  { id: 'crystal', label: 'Crystal ✨', hex: ROOF_HEX.crystal, lockedKey: 'roof:crystal' },
  { id: 'aurora_roof', label: 'Aurora ✨', hex: ROOF_HEX.aurora_roof, lockedKey: 'roof:aurora_roof' },
] as const

let cssProbe: CanvasRenderingContext2D | null = null
const cache = new Map<string, { ok: boolean; hex: string }>()

function probeCssColor(key: string): string | null {
  if (typeof document === 'undefined') return null
  if (!cssProbe) {
    const c = document.createElement('canvas')
    cssProbe = c.getContext('2d')
  }
  if (!cssProbe) return null
  let parsed: string | null = null
  for (const probe of ['#010203', '#040506']) {
    cssProbe.fillStyle = probe
    cssProbe.fillStyle = key
    if (cssProbe.fillStyle !== probe) parsed = cssProbe.fillStyle
  }
  return parsed && /^#[0-9a-f]{6}$/i.test(parsed) ? parsed : null
}

const hasOwn = (obj: Record<string, string>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key)

export function lightColor(value: string | null | undefined): { ok: boolean; hex: string } {
  const raw = String(value ?? '').trim()
  const key = raw.toLowerCase()
  const hit = cache.get(key)
  if (hit) return hit

  let out: { ok: boolean; hex: string }
  const mapped = hasOwn(THAI_COLORS, raw) ? THAI_COLORS[raw] : key
  if (hasOwn(LIGHT_COLORS, mapped)) {
    out = { ok: true, hex: LIGHT_COLORS[mapped] }
  } else if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(key)) {
    const hex =
      key.length === 4
        ? '#' +
          [...key.slice(1)]
            .map((c) => c + c)
            .join('')
        : key
    out = { ok: true, hex: hex.toLowerCase() }
  } else {
    const probed = probeCssColor(key)
    out = probed ? { ok: true, hex: probed.toLowerCase() } : { ok: false, hex: LIGHT_COLORS.warm }
  }

  cache.set(key, out)
  return out
}

function darkenHex(hex: string, factor = 0.65): string {
  const clean = hex.replace('#', '')
  const r = Math.round(parseInt(clean.slice(0, 2), 16) * factor)
  const g = Math.round(parseInt(clean.slice(2, 4), 16) * factor)
  const b = Math.round(parseInt(clean.slice(4, 6), 16) * factor)
  return '#' + [r, g, b].map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')).join('')
}

export function roofHex(color: string | null | undefined): string {
  const raw = String(color ?? '').trim()
  const key = raw.toLowerCase()
  if (hasOwn(ROOF_HEX, key)) return ROOF_HEX[key]
  const mapped = hasOwn(THAI_COLORS, raw) ? THAI_COLORS[raw] : undefined
  if (mapped && hasOwn(ROOF_HEX, mapped)) return ROOF_HEX[mapped]
  const c = lightColor(raw)
  return c.ok ? darkenHex(c.hex, 0.65) : '#8a7a6a'
}
