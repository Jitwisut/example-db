import * as THREE from 'three'
import { fbm, hash3, mulberry32, noise3 } from './noise'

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
  t.anisotropy = 4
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
  dispose: () => void
}

export function createTextures(): TextureBundle {
  const plaster = canvasTex(256, (g, s) =>
    pixels(g, s, (x, y) => {
      const n = fbm(x / 34, y / 34, 0, 3, 4)
      const f = noise3(x / 3, y / 3, 1, 9)
      const v = 222 + (n - 0.5) * 34 + (f - 0.5) * 10
      return [v + 6, v + 2, v - 6]
    }),
  )

  const stone = canvasTex(256, (g, s) =>
    pixels(g, s, (x, y) => {
      const row = Math.floor(y / 32)
      const off = (row % 2) * 24
      const col = Math.floor((x + off) / 48)
      const bx = (x + off) % 48
      const by = y % 32
      if (bx < 2 || by < 2) return [96, 88, 78]
      const tone = hash3(row, col, 0, 5)
      const n = fbm(x / 12, y / 12, row, 7, 3)
      const v = 150 + tone * 45 + (n - 0.5) * 40
      return [v + 8, v, v - 14]
    }),
  )

  const roof = canvasTex(256, (g, s) =>
    pixels(g, s, (x, y) => {
      const row = Math.floor(y / 16)
      const off = (row % 2) * 10
      const bx = ((x + off) % 20) / 20
      const by = (y % 16) / 16
      const scallop = Math.pow(by, 1.4) * (1 - Math.pow(Math.abs(bx - 0.5) * 2, 3) * 0.35)
      const tone = hash3(row, Math.floor((x + off) / 20), 2, 11)
      const v = 120 + scallop * 110 + tone * 26 - (by > 0.9 ? 60 : 0)
      return [v, v, v]
    }),
  )

  const wood = canvasTex(256, (g, s) =>
    pixels(g, s, (x, y) => {
      const plank = Math.floor(y / 32)
      const grain = Math.sin(x / 5 + fbm(x / 60, y / 8, plank, 21, 3) * 9) * 0.5 + 0.5
      const v = 120 + grain * 38 + hash3(plank, 0, 0, 4) * 30 - (y % 32 < 1 ? 50 : 0)
      return [v + 38, v + 6, v - 30]
    }),
  )

  const grass = canvasTex(
    256,
    (g, s) =>
      pixels(g, s, (x, y) => {
        const n = fbm(x / 22, y / 22, 0, 31, 4)
        const f = noise3(x / 2.5, y / 2.5, 0, 33)
        const v = 0.65 + n * 0.5 + (f - 0.5) * 0.25
        return [74 * v, 104 * v, 58 * v]
      }),
    { repeat: 3 },
  )

  const rock = canvasTex(
    256,
    (g, s) =>
      pixels(g, s, (x, y) => {
        const n = fbm(x / 18, y / 18, 0, 41, 5)
        const c = noise3(x / 4, y / 4, 0, 43)
        const v = 110 + n * 120 + (c - 0.5) * 40
        return [v, v * 0.98, v * 0.95]
      }),
    { srgb: true, repeat: 2 },
  )

  const windowTex = canvasTex(64, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s * 0.55, 2, s / 2, s / 2, s * 0.7)
    grad.addColorStop(0, '#ffffff')
    grad.addColorStop(1, '#b7a28a')
    g.fillStyle = grad
    g.fillRect(0, 0, s, s)
    g.fillStyle = '#2a1a10'
    g.fillRect(s / 2 - 2, 0, 4, s)
    g.fillRect(0, s * 0.45, s, 4)
    g.strokeStyle = '#2a1a10'
    g.lineWidth = 6
    g.strokeRect(0, 0, s, s)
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
        const streak = fbm(x / 10, y / 34, 0, 81, 3)
        const foam = streak > 0.64 ? 75 : 0
        return [80 + streak * 70 + foam, 175 + streak * 55 + foam, 225 + streak * 30]
      }),
    { repeat: 1 },
  )

  const snow = canvasTex(
    128,
    (g, s) =>
      pixels(g, s, (x, y) => {
        const n = fbm(x / 18, y / 18, 0, 91, 3)
        const v = 224 + n * 28
        return [v * 0.95, v * 0.98, v]
      }),
    { repeat: 3 },
  )

  const all = [plaster, stone, roof, wood, grass, rock, windowTex, awning, cloud, glow, moon, water, snow]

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
    dispose: () => all.forEach((t) => t.dispose()),
  }
}
