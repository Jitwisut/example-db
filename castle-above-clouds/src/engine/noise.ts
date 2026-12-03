export function mulberry32(a: number): () => number {
  let state = a | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hash3(x: number, y: number, z: number, s: number): number {
  let h =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(z | 0, 1274126177) ^
    Math.imul(s | 0, 1103515245)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

export function noise3(x: number, y: number, z: number, s = 0): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const xf = x - xi
  const yf = y - yi
  const zf = z - zi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const w = zf * zf * (3 - 2 * zf)
  const L = (a: number, b: number, t: number) => a + (b - a) * t
  const h = (i: number, j: number, k: number) => hash3(xi + i, yi + j, zi + k, s)
  return L(
    L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v),
    L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v),
    w,
  )
}

export function fbm(x: number, y: number, z: number, s = 0, oct = 4): number {
  let a = 0
  let f = 1
  let amp = 0.5
  let n = 0
  for (let i = 0; i < oct; i++) {
    a += amp * noise3(x * f, y * f, z * f, s + i * 17)
    n += amp
    f *= 2.03
    amp *= 0.5
  }
  return a / n
}

/**
 * Value noise whose lattice wraps every `px` × `py` cells in x/y, so a texture
 * painted with it repeats without visible seams.
 */
export function tileNoise(x: number, y: number, z: number, s: number, px: number, py: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const xf = x - xi
  const yf = y - yi
  const zf = z - zi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const w = zf * zf * (3 - 2 * zf)
  const L = (a: number, b: number, t: number) => a + (b - a) * t
  const wx = (i: number) => (((xi + i) % px) + px) % px
  const wy = (j: number) => (((yi + j) % py) + py) % py
  const h = (i: number, j: number, k: number) => hash3(wx(i), wy(j), zi + k, s)
  return L(
    L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v),
    L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v),
    w,
  )
}

/** Fractal sum of `tileNoise`; each octave doubles frequency and period exactly. */
export function tileFbm(x: number, y: number, z: number, s: number, oct: number, px: number, py: number): number {
  let a = 0
  let f = 1
  let amp = 0.5
  let n = 0
  for (let i = 0; i < oct; i++) {
    a += amp * tileNoise(x * f, y * f, z * f, s + i * 17, px * f, py * f)
    n += amp
    f *= 2
    amp *= 0.5
  }
  return a / n
}

export const ease = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

export const clamp01 = (t: number): number => Math.min(1, Math.max(0, t))
