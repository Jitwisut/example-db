import * as THREE from 'three'
import { fbm, hash3, mulberry32, tileFbm, tileNoise } from './noise'

let maxAniso = 4

function canvasTex(
  size: number,
  painter: (g: CanvasRenderingContext2D, s: number) => void,
  { srgb = true, repeat = 1 }: { srgb?: boolean; repeat?: number } = {},
): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  painter(g, size)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat, repeat)
  t.anisotropy = maxAniso
  return t
}

function pixels(
  g: CanvasRenderingContext2D,
  size: number,
  fn: (x: number, y: number) => [number, number, number],
) {
  const img = g.createImageData(size, size)
  const d = img.data
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, gg, b] = fn(x, y)
      const i = (y * size + x) * 4
      d[i] = Math.max(0, Math.min(255, r))
      d[i + 1] = Math.max(0, Math.min(255, gg))
      d[i + 2] = Math.max(0, Math.min(255, b))
      d[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
}

export interface TextureBundle {
  plaster: THREE.CanvasTexture
  stone: THREE.CanvasTexture
  roof: THREE.CanvasTexture
  wood: THREE.CanvasTexture
  grass: THREE.CanvasTexture
  rock: THREE.CanvasTexture
  window: THREE.CanvasTexture
  awning: THREE.CanvasTexture
  cloud: THREE.CanvasTexture
  glow: THREE.CanvasTexture
  moon: THREE.CanvasTexture
  water: THREE.CanvasTexture
  snow: THREE.CanvasTexture
  sharedSet: ReadonlySet<THREE.Texture>
  dispose: () => void
}

export function createTextures(anisotropy = 4): TextureBundle {
  // Sharper surfaces at grazing angles (roofs, walls seen edge-on).
  maxAniso = Math.max(1, Math.min(16, anisotropy))
  const plaster = canvasTex(256, (g, s) =>
    pixels(g, s, (x, y) => {
      const n = tileFbm((x * 8) / s, (y * 8) / s, 0, 3, 4, 8, 8)
      const f = tileNoise((x * 85) / s, (y * 85) / s, 1, 9, 85, 85)
      const v = 222 + (n - 0.5) * 34 + (f - 0.5) * 10
      return [v + 6, v + 2, v - 6]
    }),
  )

  const stone = canvasTex(256, (g, s) =>
    pixels(g, s, (x, y) => {
      // Block grid divides the tile evenly so the pattern repeats without a seam.
      const bw = s / 5
      const bh = s / 8
      const row = Math.floor(y / bh)
      const off = (row % 2) * (bw / 2)
      const col = Math.floor((x + off) / bw) % 5
      const bx = (x + off) % bw
      const by = y % bh
      // No dark mortar lines: blocks read through tone variation and a soft bevel.
      const edge = Math.min(bx, bw - 1 - bx, by, bh - 1 - by)
      const bevel = 0.94 + 0.06 * Math.min(1, edge / 5)
      const tone = hash3(row, col, 0, 5)
      const n = tileFbm((x * 21) / s, (y * 21) / s, row, 7, 3, 21, 21)
      const v = (150 + tone * 45 + (n - 0.5) * 34) * bevel
      return [v + 8, v, v - 14]
    }),
  )

  const roof = canvasTex(256, (g, s) =>
    pixels(g, s, (x, y) => {
      // Shingle grid divides the tile evenly so it repeats seamlessly; the shading
      // is a soft gradient per shingle with no hard dark line between rows.
      const sw = s / 12
      const row = Math.floor(y / 16)
      const off = (row % 2) * (sw / 2)
      const bx = ((x + off) % sw) / sw
      const by = (y % 16) / 16
      const scallop = Math.pow(by, 1.2) * (1 - Math.pow(Math.abs(bx - 0.5) * 2, 4) * 0.18)
      const tone = hash3(row, Math.floor((x + off) / sw) % 12, 2, 11)
      const v = 138 + scallop * 82 + tone * 22
      return [v, v, v]
    }),
  )

  const wood = canvasTex(256, (g, s) =>
    pixels(g, s, (x, y) => {
      const plank = Math.floor(y / 32)
      // Grain period divides the tile; planks are separated by tone only (no dark seam).
      const grain = Math.sin((x / s) * Math.PI * 16 + tileFbm((x * 4) / s, (y * 32) / s, plank, 21, 3, 4, 32) * 9) * 0.5 + 0.5
      const v = 122 + grain * 34 + hash3(plank, 0, 0, 4) * 30
      return [v + 38, v + 6, v - 30]
    }),
  )

  const grass = canvasTex(
    256,
    (g, s) =>
      pixels(g, s, (x, y) => {
        const n = tileFbm((x * 12) / s, (y * 12) / s, 0, 31, 4, 12, 12)
        const f = tileNoise((x * 102) / s, (y * 102) / s, 0, 33, 102, 102)
        const v = 0.65 + n * 0.5 + (f - 0.5) * 0.25
        return [74 * v, 104 * v, 58 * v]
      }),
    { repeat: 3 },
  )

  const rock = canvasTex(
    256,
    (g, s) =>
      pixels(g, s, (x, y) => {
        const n = tileFbm((x * 14) / s, (y * 14) / s, 0, 41, 5, 14, 14)
        const c = tileNoise((x * 64) / s, (y * 64) / s, 0, 43, 64, 64)
        const v = 110 + n * 120 + (c - 0.5) * 40
        return [v, v * 0.98, v * 0.95]
      }),
    { srgb: true, repeat: 2 },
  )

  // Warm glowing pane: no dark frame or mullions, just a soft light cross so it
  // still reads as a window.
  const windowTex = canvasTex(128, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s * 0.55, 2, s / 2, s / 2, s * 0.72)
    grad.addColorStop(0, '#fffaf0')
    grad.addColorStop(0.6, '#f3dcb8')
    grad.addColorStop(1, '#d9b98f')
    g.fillStyle = grad
    g.fillRect(0, 0, s, s)
    g.fillStyle = 'rgba(214, 178, 132, 0.55)'
    g.fillRect(s / 2 - 2.5, 0, 5, s)
    g.fillRect(0, s * 0.45 - 2.5, s, 5)
  })

  const awning = canvasTex(128, (g, s) => {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#e9dcc2' : '#a8392e'
      g.fillRect((i * s) / 8, 0, s / 8, s)
    }
  })

  const cloud = canvasTex(
    256,
    (g, s) => {
      const rnd = mulberry32(77)
      for (let i = 0; i < 26; i++) {
        const x = s * (0.22 + rnd() * 0.56)
        const y = s * (0.38 + rnd() * 0.3)
        const r = s * (0.1 + rnd() * 0.2)
        const gr = g.createRadialGradient(x, y, 0, x, y, r)
        gr.addColorStop(0, 'rgba(255,255,255,.55)')
        gr.addColorStop(0.6, 'rgba(255,255,255,.18)')
        gr.addColorStop(1, 'rgba(255,255,255,0)')
        g.fillStyle = gr
        g.beginPath()
        g.arc(x, y, r, 0, Math.PI * 2)
        g.fill()
      }
    },
    { srgb: true },
  )
  cloud.wrapS = cloud.wrapT = THREE.ClampToEdgeWrapping

  const glow = canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
    gr.addColorStop(0, 'rgba(255,255,255,1)')
    gr.addColorStop(0.25, 'rgba(255,255,255,.45)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.fillRect(0, 0, s, s)
  })
  glow.wrapS = glow.wrapT = THREE.ClampToEdgeWrapping

  const moon = canvasTex(256, (g, s) =>
    pixels(g, s, (x, y) => {
      const n = fbm(x / 40, y / 40, 0, 61, 5)
      const m = fbm(x / 14, y / 14, 0, 63, 3)
      const v = 214 + (n - 0.5) * 70 - (m > 0.62 ? 28 : 0)
      return [v, v, v * 0.97]
    }),
  )

  const water = canvasTex(
    128,
    (g, s) =>
      pixels(g, s, (x, y) => {
        const streak = tileFbm((x * 13) / s, (y * 4) / s, 0, 81, 3, 13, 4)
        const foam = streak > 0.64 ? 75 : 0
        return [80 + streak * 70 + foam, 175 + streak * 55 + foam, 225 + streak * 30]
      }),
    { repeat: 1 },
  )

  const snow = canvasTex(
    128,
    (g, s) =>
      pixels(g, s, (x, y) => {
        const n = tileFbm((x * 7) / s, (y * 7) / s, 0, 91, 3, 7, 7)
        const v = 224 + n * 28
        return [v * 0.95, v * 0.98, v]
      }),
    { repeat: 3 },
  )

  const all = [plaster, stone, roof, wood, grass, rock, windowTex, awning, cloud, glow, moon, water, snow]
  const sharedSet = new Set<THREE.Texture>(all)

  return {
    plaster,
    stone,
    roof,
    wood,
    grass,
    rock,
    window: windowTex,
    awning,
    cloud,
    glow,
    moon,
    water,
    snow,
    sharedSet,
    dispose: () => all.forEach((t) => t.dispose()),
  }
}
