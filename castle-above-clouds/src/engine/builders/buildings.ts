import * as THREE from 'three'
import type { BuildingRow } from '../../sql/types'
import { box, cone, cyl, marker, mesh, ringWindows, wallWindows, win } from '../geometry'
import type { MaterialBundle } from '../materials'

export interface AnimatedFlag {
  geo: THREE.PlaneGeometry
  base: Float32Array
  phase: number
  w: number
}

export interface BuildingBuildContext {
  mats: MaterialBundle
  getRoofMaterial: (buildingId: number, roofColor: string) => THREE.MeshPhysicalMaterial
  registerFlag: (flag: AnimatedFlag) => void
  registerAnimator: (fn: (dt: number, elapsed: number, wind: number) => void) => () => void
  isGhost?: boolean
}

function addFlag(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  ctx: BuildingBuildContext,
  mat?: THREE.Material,
) {
  const geo = new THREE.PlaneGeometry(w, h, 10, 3)
  geo.translate(w / 2, 0, 0)
  const m = mesh(geo, mat ?? ctx.mats.flag, !ctx.isGhost, false)
  m.position.set(x, y, z)
  parent.add(m)
  if (!ctx.isGhost) {
    ctx.registerFlag({
      geo,
      base: new Float32Array(geo.attributes.position.array),
      phase: Math.random() * 10,
      w,
    })
  }
}

function gableRoof(
  g: THREE.Group,
  mat: THREE.Material,
  mats: MaterialBundle,
  w: number,
  d: number,
  wallTop: number,
  pitch = 0.85,
  oh = 0.22,
): number {
  const rh = (pitch * d) / 2
  const half = d / 2 + oh
  const ang = Math.atan(rh / (d / 2))
  const len = half / Math.cos(ang)
  for (const s of [1, -1]) {
    const slab = box(w + oh * 2, 0.1, len + 0.04, mat, 0, 0, 0)
    slab.rotation.x = s * ang
    slab.position.set(
      0,
      wallTop + rh - (Math.sin(ang) * len) / 2 + 0.05,
      s * Math.cos(ang) * (len / 2),
    )
    g.add(slab)
    const gutter = cyl(
      0.035,
      0.035,
      w + oh * 2,
      mats.iron,
      0,
      wallTop + rh - Math.sin(ang) * len - 0.02,
      s * (half + 0.02),
      8,
    )
    gutter.rotation.z = Math.PI / 2
    g.add(gutter)
  }
  const ridge = cyl(0.07, 0.07, w + oh * 2 + 0.04, mat, 0, wallTop + rh + 0.07, 0, 10)
  ridge.rotation.z = Math.PI / 2
  g.add(ridge)
  const tri = new THREE.Shape([
    new THREE.Vector2(-d / 2, 0),
    new THREE.Vector2(d / 2, 0),
    new THREE.Vector2(0, rh),
  ])
  for (const s of [1, -1]) {
    const gm = mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.06, bevelEnabled: false }), mats.plaster)
    gm.rotation.y = Math.PI / 2
    gm.position.set((s * w) / 2 - (s > 0 ? 0.06 : 0), wallTop, 0)
    g.add(gm)
  }
  return rh
}

function flowerBox(g: THREE.Group, mats: MaterialBundle, x: number, y: number, z: number, ry: number) {
  const fb = box(0.42, 0.1, 0.12, mats.wood, 0, 0, 0)
  const holder = new THREE.Group()
  holder.position.set(x, y, z)
  holder.rotation.y = ry
  holder.add(fb)
  for (let i = 0; i < 4; i++) {
    const f = mesh(new THREE.IcosahedronGeometry(0.055, 2), i % 2 ? mats.flower : mats.leaf, false)
    f.position.set(-0.15 + i * 0.1, 0.08, 0)
    holder.add(f)
  }
  fb.position.z = 0.03
  g.add(holder)
}

function shutters(g: THREE.Group, mats: MaterialBundle, x: number, y: number, z: number, ry: number, w = 0.32, h = 0.46) {
  const holder = new THREE.Group()
  holder.position.set(x, y, z)
  holder.rotation.y = ry
  for (const s of [-1, 1]) holder.add(box(0.13, h, 0.03, mats.shutter, s * (w / 2 + 0.085), 0, 0.02, false))
  g.add(holder)
}

function attachChimneySmoke(
  g: THREE.Group,
  x: number,
  y: number,
  z: number,
  ctx: BuildingBuildContext,
  isOccupied: () => boolean,
): (() => void) | null {
  if (ctx.isGhost) return null
  const puffs: THREE.Mesh[] = []
  const geo = new THREE.IcosahedronGeometry(0.14, 3)
  for (let i = 0; i < 5; i++) {
    const puffMat = new THREE.MeshBasicMaterial({
      color: '#d8dfeb',
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    })
    const p = new THREE.Mesh(geo, puffMat)
    p.position.set(x, y + i * 0.4, z)
    g.add(p)
    puffs.push(p)
  }
  const phases = puffs.map((_, i) => i / puffs.length)
  return ctx.registerAnimator((dt, elapsed, wind) => {
    const on = isOccupied()
    for (let i = 0; i < puffs.length; i++) {
      phases[i] = (phases[i] + dt * 0.28) % 1
      const t = phases[i]
      const p = puffs[i]
      p.visible = on
      if (!on) continue
      p.position.set(
        x + Math.sin(elapsed * 1.1 + i * 2) * 0.14 + t * 0.55 * wind,
        y + t * 2.2,
        z + Math.cos(elapsed * 0.9 + i) * 0.1,
      )
      const sc = 0.5 + t * 1.4
      p.scale.setScalar(sc)
      ;(p.material as THREE.MeshBasicMaterial).opacity = Math.sin(t * Math.PI) * 0.24
    }
  })
}

export interface BuiltBuilding {
  group: THREE.Group
  cleanupAnimators: (() => void)[]
}

export function buildBuildingMesh(
  b: BuildingRow,
  ctx: BuildingBuildContext,
  isOccupied: () => boolean = () => Boolean(b.occupied),
): BuiltBuilding {
  const { mats } = ctx
  const roofMat = ctx.getRoofMaterial(b.id, b.roof_color)
  const type = String(b.type ?? 'cottage').trim().toLowerCase()
  const cleanupAnimators: (() => void)[] = []

  const addCleanup = (fn: (() => void) | null) => {
    if (fn) cleanupAnimators.push(fn)
  }

  const buildCottage = (o: {
    w?: number
    d?: number
    h?: number
    pitch?: number
    chimney?: boolean
    flowers?: boolean
    door?: boolean
    walls?: THREE.Material
    rows?: number
  } = {}) => {
    const {
      w = 2.0,
      d = 1.65,
      h = 1.45,
      pitch = 0.9,
      chimney = true,
      flowers = true,
      door = true,
      walls = mats.plaster,
      rows = 1,
    } = o
    const g = new THREE.Group()
    const base = 0.32
    const top = base + h
    g.add(box(w + 0.12, base, d + 0.12, mats.stone, 0, base / 2, 0))
    g.add(box(w, h, d, walls, 0, base + h / 2, 0))
    const rh = gableRoof(g, roofMat, mats, w, d, top, pitch)
    if (chimney) {
      const chH = 1.0 + rh * 0.5
      const cy = top + rh * 0.45
      g.add(box(0.34, chH, 0.34, mats.stone, w * 0.28, cy, -d * 0.2))
      g.add(box(0.42, 0.1, 0.42, mats.stoneDark, w * 0.28, cy + chH / 2, -d * 0.2))
      addCleanup(attachChimneySmoke(g, w * 0.28, cy + chH / 2 + 0.15, -d * 0.2, ctx, isOccupied))
    }
    if (door) {
      g.add(box(0.46, 0.82, 0.06, mats.door, -w * 0.18, base + 0.41, d / 2 + 0.03))
      g.add(box(0.6, 0.06, 0.2, mats.stone, -w * 0.18, base + 0.86, d / 2 + 0.08))
    }
    const ys: number[] = []
    for (let r = 0; r < rows; r++) ys.push(base + h * (rows === 1 ? 0.56 : 0.32 + r * 0.42))
    const nf = w > 2 ? 2 : 1
    if (!ctx.isGhost) {
      wallWindows(g, b.id, w, d, ys, [nf, nf, 1, 1])
      win(g, b.id, -w / 2 - 0.014, top + rh * 0.3, 0, -Math.PI / 2, 0.24, 0.3)
    }
    for (const y of ys) {
      for (let i = 0; i < nf; i++) {
        const x = ((i + 1) / (nf + 1)) * w - w / 2
        if (Math.abs(x - -w * 0.18) < 0.4 && y < base + 0.9) continue
        shutters(g, mats, x, y, d / 2 + 0.014, 0)
        if (flowers && y === ys[0]) flowerBox(g, mats, x, y - 0.3, d / 2 + 0.02, 0)
      }
    }
    const sy = base + Math.min(1.05, h - 0.48)
    marker(g, 'slot', w * 0.1, sy, d / 2 + 0.16, { style: 'wall' })
    marker(g, 'slot', -w / 2 - 0.16, sy, d * 0.2, { style: 'wall', ry: -Math.PI / 2 })
    marker(g, 'slot', w / 2 + 0.16, sy, -d * 0.2, { style: 'wall', ry: Math.PI / 2 })
    marker(g, 'anchor', 0, top + rh + 0.6, 0)
    return g
  }

  let group: THREE.Group

  if (type === 'keep') {
    const g = new THREE.Group()
    const W = 3.2
    const H = 5.0
    const base = 0.95
    g.add(box(W + 0.4, base, W + 0.4, mats.stone, 0, base / 2, 0))
    g.add(box(W, H, W, mats.plaster, 0, base + H / 2, 0))
    g.add(box(W + 0.3, 0.24, W + 0.3, mats.stone, 0, base + H + 0.02, 0))
    const hip = cone(W * 0.82, 1.45, roofMat, 0, base + H + 0.14 + 0.72, 0, 4)
    hip.rotation.y = Math.PI / 4
    g.add(hip)
    g.add(cyl(0.6, 0.68, 1.15, mats.plaster, 0, base + H + 1.35, 0, 16))
    g.add(cone(0.9, 4.7, roofMat, 0, base + H + 1.9 + 2.35, 0, 16))
    g.add(cyl(0.025, 0.025, 1.0, mats.iron, 0, base + H + 6.6 + 0.45, 0, 6))
    addFlag(g, 0, base + H + 7.0, 0, 0.7, 0.38, ctx)
    if (!ctx.isGhost) {
      wallWindows(g, b.id, W, W, [base + 1.4, base + 2.8, base + 4.1], [2, 2, 2, 2], [0.34, 0.5])
      win(g, b.id, 0, base + H + 1.4, 0.62, 0, 0.22, 0.36)
    }
    g.add(box(0.88, 1.35, 0.1, mats.door, 0, base + 0.68, W / 2 + 0.05))
    const arch = cyl(0.44, 0.44, 0.1, mats.door, 0, base + 1.35, W / 2 + 0.05, 16, false)
    arch.rotation.x = Math.PI / 2
    g.add(arch)
    marker(g, 'slot', -W * 0.42, base + 1.0, W / 2 + 0.2, { style: 'wall' })
    marker(g, 'slot', W * 0.42, base + 1.0, W / 2 + 0.2, { style: 'wall' })
    marker(g, 'slot', W / 2 + 0.2, base + 1.0, W * 0.3, { style: 'wall', ry: Math.PI / 2 })
    marker(g, 'anchor', 0, base + H + 7.9, 0)
    group = g
  } else if (type === 'tower') {
    const g = new THREE.Group()
    const r = 0.78
    const h = 4.6
    const roofH = 2.2
    const base = 0.75
    g.add(cyl(r * 1.1, r * 1.18, base, mats.stone, 0, base / 2, 0, 24))
    g.add(cyl(r, r, h, mats.plaster, 0, base + h / 2, 0, 28))
    g.add(cyl(r * 1.14, r * 1.02, 0.22, mats.stone, 0, base + h + 0.05, 0, 28))
    g.add(cone(r * 1.34, roofH, roofMat, 0, base + h + 0.16 + roofH / 2, 0, 28))
    const peak = base + h + 0.16 + roofH
    g.add(cyl(0.025, 0.025, 0.85, mats.iron, 0, peak + 0.38, 0, 6))
    addFlag(g, 0, peak + 0.76, 0, 0.55, 0.3, ctx)
    if (!ctx.isGhost) {
      ringWindows(g, b.id, r, [base + h * 0.32, base + h * 0.74], 4, 0)
    }
    marker(g, 'slot', 0, base + 0.65, r * 1.18 + 0.15, { style: 'wall', ry: 0 })
    marker(g, 'slot', Math.sin(1.2) * (r * 1.18 + 0.15), base + 0.65, Math.cos(1.2) * (r * 1.18 + 0.15), {
      style: 'wall',
      ry: 1.2,
    })
    marker(g, 'anchor', 0, peak + 1.1, 0)
    group = g
  } else if (type === 'observatory') {
    const g = new THREE.Group()
    const r = 1.05
    const h = 3.4
    const base = 0.7
    g.add(cyl(r * 1.14, r * 1.24, base, mats.stone, 0, base / 2, 0, 24))
    g.add(cyl(r, r * 1.04, h, mats.stone, 0, base + h / 2, 0, 28))
    g.add(cyl(r * 1.18, r * 1.1, 0.24, mats.brass, 0, base + h + 0.12, 0, 28))
    // Rotating dome + brass telescope
    const turret = new THREE.Group()
    turret.position.y = base + h + 0.22
    const domeGeo = new THREE.SphereGeometry(r * 1.06, 56, 24, 0, Math.PI * 2, 0, Math.PI * 0.54)
    const dome = mesh(domeGeo, roofMat, !ctx.isGhost, true)
    turret.add(dome)
    // Brass meridian arch + telescope barrel sticking out
    const slitArc = mesh(new THREE.TorusGeometry(r * 1.07, 0.06, 10, 48, Math.PI), mats.brass, false, false)
    turret.add(slitArc)
    const scope = new THREE.Group()
    scope.position.set(0, r * 0.42, r * 0.35)
    scope.rotation.x = -0.52
    scope.add(cyl(0.11, 0.16, 1.55, mats.brass, 0, 0.4, 0.45, 14))
    scope.add(cyl(0.13, 0.13, 0.08, mats.iron, 0, 1.15, 0.45, 14))
    const lens = mesh(
      new THREE.CircleGeometry(0.1, 28),
      new THREE.MeshBasicMaterial({ color: '#7be8ff', toneMapped: false }),
      false,
      false,
    )
    lens.position.set(0, 1.2, 0.45)
    lens.rotation.x = -Math.PI / 2
    scope.add(lens)
    turret.add(scope)
    g.add(turret)

    if (!ctx.isGhost) {
      ringWindows(g, b.id, r * 1.02, [base + h * 0.4, base + h * 0.78], 5, 0.2)
      addCleanup(
        ctx.registerAnimator((dt, elapsed) => {
          turret.rotation.y += dt * 0.22
          scope.rotation.x = -0.52 + Math.sin(elapsed * 0.4) * 0.12
        }),
      )
    }
    marker(g, 'slot', 0, base + 0.9, r * 1.22 + 0.14, { style: 'wall', ry: 0 })
    marker(g, 'slot', r * 1.22 + 0.14, base + 0.9, 0, { style: 'wall', ry: Math.PI / 2 })
    marker(g, 'anchor', 0, base + h + r + 1.0, 0)
    group = g
  } else if (type === 'windmill') {
    const g = new THREE.Group()
    const base = 0.75
    const h = 4.1
    g.add(cyl(0.95, 1.18, base, mats.stone, 0, base / 2, 0, 16))
    g.add(cyl(0.68, 0.96, h, mats.plasterWarm, 0, base + h / 2, 0, 16))
    g.add(cone(0.92, 1.45, roofMat, 0, base + h + 0.72, 0, 16))
    // Wooden cross beams
    g.add(box(0.45, 0.85, 0.08, mats.door, 0, base + 0.42, 0.96))
    // Hub + 4 spinning canvas sails
    const hub = new THREE.Group()
    hub.position.set(0, base + h - 0.35, 0.78)
    hub.add(cyl(0.14, 0.16, 0.38, mats.woodDark, 0, 0, 0, 10).rotateX(Math.PI / 2))
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group()
      arm.rotation.z = (i * Math.PI) / 2
      arm.add(box(0.08, 2.35, 0.06, mats.woodDark, 0, 1.18, 0.08))
      arm.add(box(0.56, 1.85, 0.025, mats.sail, 0.3, 1.32, 0.1))
      hub.add(arm)
    }
    g.add(hub)
    if (!ctx.isGhost) {
      ringWindows(g, b.id, 0.84, [base + h * 0.35, base + h * 0.68], 3, Math.PI / 3)
      addCleanup(
        ctx.registerAnimator((dt, _elapsed, wind) => {
          hub.rotation.z -= dt * 0.95 * wind
        }),
      )
    }
    marker(g, 'slot', 0.65, base + 0.95, 0.9, { style: 'wall', ry: 0.4 })
    marker(g, 'anchor', 0, base + h + 2.2, 0)
    group = g
  } else if (type === 'gatehouse') {
    const g = new THREE.Group()
    // Twin stone turrets + central arched gateway + portcullis
    for (const s of [-1, 1]) {
      const tx = s * 1.25
      g.add(cyl(0.62, 0.7, 3.6, mats.stone, tx, 1.8, 0, 16))
      g.add(cyl(0.7, 0.64, 0.24, mats.stoneDark, tx, 3.68, 0, 16))
      g.add(cone(0.84, 1.5, roofMat, tx, 4.5, 0, 16))
      addFlag(g, tx, 5.45, 0, 0.45, 0.24, ctx)
      g.add(cyl(0.02, 0.02, 0.5, mats.iron, tx, 5.3, 0, 6))
      if (!ctx.isGhost) {
        win(g, b.id, tx, 2.4, 0.66, 0, 0.22, 0.44)
        win(g, b.id, tx, 2.4, -0.66, Math.PI, 0.22, 0.44)
      }
    }
    // Bridge lintel between turrets
    g.add(box(2.0, 1.15, 1.0, mats.stone, 0, 2.85, 0))
    for (let i = -2; i <= 2; i++) {
      g.add(box(0.28, 0.32, 0.22, mats.stoneDark, i * 0.44, 3.58, 0.42))
      g.add(box(0.28, 0.32, 0.22, mats.stoneDark, i * 0.44, 3.58, -0.42))
    }
    // Iron portcullis grate under archway
    for (let i = -2; i <= 2; i++) {
      g.add(cyl(0.025, 0.025, 1.2, mats.iron, i * 0.26, 1.72, 0, 6))
    }
    g.add(box(1.25, 0.05, 0.05, mats.iron, 0, 1.35, 0))
    g.add(box(1.25, 0.05, 0.05, mats.iron, 0, 1.95, 0))
    marker(g, 'slot', -0.92, 1.65, 0.7, { style: 'wall', ry: 0 })
    marker(g, 'slot', 0.92, 1.65, 0.7, { style: 'wall', ry: 0 })
    marker(g, 'anchor', 0, 5.9, 0)
    group = g
  } else if (type === 'wall') {
    const g = new THREE.Group()
    const W = 2.8
    const H = 2.15
    g.add(box(W, H, 0.72, mats.stone, 0, H / 2, 0))
    // Wooden parapet walkway
    g.add(box(W - 0.1, 0.08, 0.52, mats.wood, 0, H + 0.04, -0.08))
    // Stone crenellations (battlements)
    for (let i = -3; i <= 3; i++) {
      if (i % 2 === 0) g.add(box(0.34, 0.42, 0.24, mats.stoneDark, i * 0.4, H + 0.21, 0.26))
    }
    // End buttress pillars
    for (const s of [-1, 1]) {
      g.add(box(0.36, H + 0.36, 0.88, mats.stoneDark, (s * W) / 2, (H + 0.36) / 2, 0))
    }
    marker(g, 'slot', 0, H * 0.65, 0.46, { style: 'wall', ry: 0 })
    marker(g, 'anchor', 0, H + 0.95, 0)
    group = g
  } else if (type === 'hall') {
    const g = new THREE.Group()
    const w = 3.2
    const d = 2.1
    const h = 2.4
    const base = 0.3
    const top = base + h
    g.add(box(w + 0.12, base, d + 0.12, mats.stone, 0, base / 2, 0))
    g.add(box(w, h, d, mats.plasterWarm, 0, base + h / 2, 0))
    const rh = gableRoof(g, roofMat, mats, w, d, top, 0.8)
    g.add(box(0.36, 1.3, 0.36, mats.stone, -w * 0.3, top + rh * 0.5, -d * 0.15))
    g.add(box(0.44, 0.1, 0.44, mats.stoneDark, -w * 0.3, top + rh * 0.5 + 0.65, -d * 0.15))
    addCleanup(attachChimneySmoke(g, -w * 0.3, top + rh * 0.5 + 0.8, -d * 0.15, ctx, isOccupied))
    if (!ctx.isGhost) wallWindows(g, b.id, w, d, [base + h * 0.3, base + h * 0.72], [3, 3, 1, 1])
    g.add(box(0.6, 1.0, 0.06, mats.door, 0, base + 0.5, d / 2 + 0.03))
    // Balcony
    const by = base + h * 0.54
    g.add(box(w * 0.65, 0.1, 0.7, mats.wood, 0, by, d / 2 + 0.35))
    for (let i = 0; i <= 5; i++) {
      g.add(cyl(0.025, 0.025, 0.52, mats.woodDark, -w * 0.32 + (i * w * 0.64) / 5, by + 0.28, d / 2 + 0.68, 6, false))
    }
    g.add(box(w * 0.65, 0.05, 0.05, mats.wood, 0, by + 0.54, d / 2 + 0.68))
    marker(g, 'slot', w * 0.3, base + 1.05, d / 2 + 0.16, { style: 'wall' })
    marker(g, 'slot', -w * 0.3, base + 1.05, d / 2 + 0.16, { style: 'wall' })
    marker(g, 'anchor', 0, top + rh + 0.65, 0)
    group = g
  } else if (type === 'house') {
    const g = buildCottage({ rows: 2, h: 2.2, w: 2.1, d: 1.75 })
    g.add(box(1.65, 0.14, 0.85, mats.wood, -0.08, 0.32, 1.3))
    for (const s of [-1, 1]) g.add(cyl(0.05, 0.05, 1.15, mats.woodDark, -0.08 + s * 0.72, 0.9, 1.66, 8))
    const lean = box(1.75, 0.07, 1.0, roofMat, -0.08, 1.56, 1.35)
    lean.rotation.x = 0.28
    g.add(lean)
    marker(g, 'slot', 0.64, 1.25, 1.75, { style: 'hang' })
    group = g
  } else if (type === 'barn') {
    const g = buildCottage({
      w: 2.5,
      d: 1.9,
      h: 1.95,
      pitch: 1.02,
      chimney: false,
      flowers: false,
      door: false,
      walls: mats.woodDark,
    })
    g.add(box(0.9, 1.25, 0.06, mats.door, 0, 0.32 + 0.62, 0.98))
    group = g
  } else if (type === 'stall') {
    const g = new THREE.Group()
    g.add(box(1.8, 0.75, 0.7, mats.wood, 0, 0.375, 0))
    for (const [x, z] of [
      [-0.9, -0.4],
      [0.9, -0.4],
      [-0.9, 0.45],
      [0.9, 0.45],
    ]) {
      g.add(cyl(0.04, 0.04, 1.9, mats.woodDark, x, 0.95, z, 8))
    }
    const aw = mesh(new THREE.PlaneGeometry(2.2, 1.3), mats.awning)
    aw.rotation.x = -Math.PI / 2 + 0.42
    aw.position.set(0, 1.9, 0.15)
    g.add(aw)
    for (let i = 0; i < 5; i++) g.add(box(0.3, 0.22, 0.3, mats.wood, -0.6 + i * 0.3, 0.86, -0.05 + (i % 2) * 0.08))
    for (let i = 0; i < 3; i++) {
      const fruit = mesh(new THREE.IcosahedronGeometry(0.08, 3), i === 1 ? mats.leaf : mats.flower)
      fruit.position.set(-0.5 + i * 0.5, 1.02, 0.02)
      g.add(fruit)
    }
    marker(g, 'slot', 0.75, 1.55, 0.78, { style: 'hang' })
    marker(g, 'slot', -0.75, 1.55, 0.78, { style: 'hang' })
    marker(g, 'anchor', 0, 2.6, 0)
    group = g
  } else {
    group = buildCottage()
  }

  return { group, cleanupAnimators }
}
