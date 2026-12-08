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
  } else if (type === 'cathedral') {
    const g = new THREE.Group()
    const base = 0.55
    const W = 2.6
    const D = 3.8
    const H = 3.3
    // Stepped stone foundation + main vaulted nave
    g.add(box(W + 0.5, base, D + 0.5, mats.stoneDark, 0, base / 2, 0))
    g.add(box(W, H, D, mats.stone, 0, base + H / 2, 0))
    // Flying buttresses along nave sides
    for (const s of [-1, 1]) {
      for (const z of [-1.05, 0, 1.05]) {
        g.add(box(0.28, H * 0.78, 0.24, mats.stoneDark, s * (W / 2 + 0.14), base + H * 0.39, z))
      }
    }
    // Steep nave gable roof (runs along Z, rotated 90 deg)
    const naveRoof = new THREE.Group()
    naveRoof.rotation.y = Math.PI / 2
    const rh = gableRoof(naveRoof, roofMat, mats, D - 0.1, W, base + H, 1.05, 0.18)
    g.add(naveRoof)
    // Twin Gothic front bell spires
    for (const s of [-1, 1]) {
      const tx = s * 1.18
      const tz = D / 2 - 0.38
      g.add(box(0.88, H + 1.55, 0.88, mats.stone, tx, base + (H + 1.55) / 2, tz))
      g.add(box(0.98, 0.2, 0.98, mats.stoneDark, tx, base + H + 1.58, tz))
      const spire = cone(0.68, 2.55, roofMat, tx, base + H + 1.68 + 1.27, tz, 4)
      spire.rotation.y = Math.PI / 4
      g.add(spire)
      g.add(cyl(0.025, 0.025, 0.65, mats.brass, tx, base + H + 4.45, tz, 8))
      if (!ctx.isGhost) {
        win(g, b.id, tx, base + H + 0.72, tz + 0.45, 0, 0.24, 0.55)
      }
    }
    // Brass cross atop main ridge
    const peakY = base + H + rh + 0.55
    g.add(cyl(0.03, 0.03, 0.95, mats.brass, 0, peakY, D / 2 - 0.5, 8))
    g.add(box(0.42, 0.055, 0.055, mats.brass, 0, peakY + 0.22, D / 2 - 0.5))
    // Arched cathedral portal + glowing rose window
    g.add(box(0.82, 1.25, 0.12, mats.door, 0, base + 0.62, D / 2 + 0.06))
    const roseFrame = mesh(new THREE.TorusGeometry(0.46, 0.06, 10, 32), mats.brass, false, false)
    roseFrame.position.set(0, base + 2.35, D / 2 + 0.06)
    g.add(roseFrame)
    const roseGlass = mesh(
      new THREE.CircleGeometry(0.42, 28),
      new THREE.MeshBasicMaterial({ color: '#ffcf7d', toneMapped: false }),
      false,
      false,
    )
    roseGlass.position.set(0, base + 2.35, D / 2 + 0.05)
    g.add(roseGlass)
    if (!ctx.isGhost) {
      wallWindows(g, b.id, W, D, [base + 1.45, base + 2.55], [0, 1, 3, 3], [0.28, 0.68])
    }
    marker(g, 'slot', -0.68, base + 1.15, D / 2 + 0.22, { style: 'wall' })
    marker(g, 'slot', 0.68, base + 1.15, D / 2 + 0.22, { style: 'wall' })
    marker(g, 'anchor', 0, base + H + 5.1, 0)
    group = g
  } else if (type === 'clock_tower') {
    const g = new THREE.Group()
    const base = 0.75
    const W = 1.65
    const H = 5.4
    g.add(box(W + 0.34, base, W + 0.34, mats.stoneDark, 0, base / 2, 0))
    g.add(box(W, H, W, mats.stone, 0, base + H / 2, 0))
    // Decorative stone cornice + belfry tier
    g.add(box(W + 0.26, 0.22, W + 0.26, mats.stoneDark, 0, base + H - 1.55, 0))
    g.add(box(W + 0.26, 0.24, W + 0.26, mats.stoneDark, 0, base + H + 0.08, 0))
    // Steep pyramidal roof + flag
    const spire = cone(W * 0.92, 2.65, roofMat, 0, base + H + 0.2 + 1.32, 0, 4)
    spire.rotation.y = Math.PI / 4
    g.add(spire)
    const topY = base + H + 2.85
    g.add(cyl(0.025, 0.025, 0.9, mats.iron, 0, topY + 0.4, 0, 8))
    addFlag(g, 0, topY + 0.78, 0, 0.6, 0.32, ctx)
    // 4 Illuminated brass clock faces with animated hands
    const clockY = base + H - 0.72
    const dialMat = new THREE.MeshBasicMaterial({ color: '#fff3d4', toneMapped: false })
    const handMat = new THREE.MeshBasicMaterial({ color: '#2b241d' })
    const minuteHands: THREE.Group[] = []
    const hourHands: THREE.Group[] = []
    for (let f = 0; f < 4; f++) {
      const face = new THREE.Group()
      face.position.y = clockY
      face.rotation.y = (f * Math.PI) / 2
      const rim = mesh(new THREE.TorusGeometry(0.5, 0.06, 10, 32), mats.brass, false, false)
      rim.position.z = W / 2 + 0.05
      face.add(rim)
      const dial = mesh(new THREE.CircleGeometry(0.46, 32), dialMat, false, false)
      dial.position.z = W / 2 + 0.04
      face.add(dial)
      const mPivot = new THREE.Group()
      mPivot.position.z = W / 2 + 0.06
      mPivot.add(box(0.035, 0.34, 0.02, handMat, 0, 0.14, 0, false))
      const hPivot = new THREE.Group()
      hPivot.position.z = W / 2 + 0.07
      hPivot.add(box(0.048, 0.22, 0.02, handMat, 0, 0.09, 0, false))
      hPivot.rotation.z = -Math.PI / 3
      face.add(mPivot, hPivot)
      g.add(face)
      minuteHands.push(mPivot)
      hourHands.push(hPivot)
    }
    if (!ctx.isGhost) {
      wallWindows(g, b.id, W, W, [base + 1.35, base + 2.7], [1, 1, 1, 1], [0.28, 0.56])
      addCleanup(
        ctx.registerAnimator((dt) => {
          for (const mh of minuteHands) mh.rotation.z -= dt * 0.45
          for (const hh of hourHands) hh.rotation.z -= dt * 0.038
        }),
      )
    }
    g.add(box(0.54, 0.96, 0.08, mats.door, 0, base + 0.48, W / 2 + 0.04))
    marker(g, 'slot', -0.52, base + 1.0, W / 2 + 0.18, { style: 'wall' })
    marker(g, 'slot', 0.52, base + 1.0, W / 2 + 0.18, { style: 'wall' })
    marker(g, 'anchor', 0, topY + 1.15, 0)
    group = g
  } else if (type === 'wizard_tower') {
    const g = new THREE.Group()
    const base = 0.72
    // Stacked slightly crooked whimsical stone tiers
    g.add(cyl(0.92, 1.08, base, mats.stoneDark, 0, base / 2, 0, 16))
    const tier1 = cyl(0.76, 0.88, 2.5, mats.stone, 0, base + 1.25, 0, 18)
    tier1.rotation.z = 0.04
    g.add(tier1)
    const tier2 = cyl(0.95, 0.78, 2.1, mats.plaster, -0.08, base + 3.45, 0.04, 18)
    tier2.rotation.z = -0.05
    g.add(tier2)
    // Cantilevered wooden balcony ring + corbels
    g.add(cyl(1.12, 0.96, 0.22, mats.woodDark, -0.08, base + 2.48, 0.04, 18))
    // Crooked witch/wizard pointed spire in two segments
    const spire1 = cone(1.32, 2.25, roofMat, -0.1, base + 5.55, 0.04, 20)
    spire1.rotation.z = 0.09
    g.add(spire1)
    const spire2 = cone(0.52, 1.65, roofMat, -0.32, base + 7.15, 0.08, 16)
    spire2.rotation.z = -0.22
    g.add(spire2)
    // Orbiting glowing arcane crystals around the tower crown
    const crystalRing = new THREE.Group()
    crystalRing.position.set(-0.08, base + 4.9, 0.04)
    const runeMat = new THREE.MeshBasicMaterial({ color: '#b47aff', toneMapped: false })
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2
      const shard = mesh(new THREE.OctahedronGeometry(0.16, 0), runeMat, false, false)
      shard.scale.set(0.75, 1.55, 0.75)
      shard.position.set(Math.cos(a) * 1.48, Math.sin(i * 1.4) * 0.18, Math.sin(a) * 1.48)
      crystalRing.add(shard)
    }
    g.add(crystalRing)
    if (!ctx.isGhost) {
      ringWindows(g, b.id, 0.86, [base + 1.2, base + 3.5], 4, 0.3)
      addCleanup(
        ctx.registerAnimator((dt, elapsed) => {
          crystalRing.rotation.y += dt * 0.75
          crystalRing.position.y = base + 4.9 + Math.sin(elapsed * 2.1 + b.id) * 0.14
        }),
      )
    }
    g.add(box(0.5, 0.9, 0.08, mats.door, 0, base + 0.45, 0.92))
    marker(g, 'slot', 0, base + 1.05, 1.05, { style: 'wall', ry: 0 })
    marker(g, 'anchor', 0, base + 8.35, 0)
    group = g
  } else if (type === 'library') {
    const g = new THREE.Group()
    const base = 0.55
    const r = 1.65
    const h = 2.65
    // Octagonal stone scholar rotunda
    g.add(cyl(r + 0.25, r + 0.35, base, mats.stoneDark, 0, base / 2, 0, 8))
    g.add(cyl(r, r, h, mats.plasterWarm, 0, base + h / 2, 0, 8))
    g.add(cyl(r + 0.16, r + 0.08, 0.24, mats.stone, 0, base + h + 0.12, 0, 8))
    // Domed octagonal roof
    const dome = mesh(
      new THREE.SphereGeometry(r * 0.98, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
      roofMat,
      !ctx.isGhost,
      true,
    )
    dome.position.y = base + h + 0.22
    g.add(dome)
    // Classical front colonnade porch
    g.add(box(1.7, 0.16, 0.95, mats.stone, 0, base + 0.08, r + 0.32))
    for (const s of [-0.65, 0.65]) {
      g.add(cyl(0.09, 0.11, 1.85, mats.stone, s, base + 1.0, r + 0.62, 12))
    }
    const porchRoof = cone(1.25, 0.65, roofMat, 0, base + 2.22, r + 0.36, 4)
    porchRoof.rotation.y = Math.PI / 4
    g.add(porchRoof)
    g.add(box(0.62, 1.15, 0.08, mats.door, 0, base + 0.58, r + 0.02))
    // Rotating brass armillary finial atop dome
    const astrolabe = new THREE.Group()
    astrolabe.position.y = base + h + r + 0.68
    astrolabe.add(mesh(new THREE.TorusGeometry(0.42, 0.035, 10, 32), mats.brass, false, false))
    const ring2 = mesh(new THREE.TorusGeometry(0.32, 0.03, 10, 28), mats.brass, false, false)
    ring2.rotation.y = Math.PI / 2
    astrolabe.add(ring2)
    astrolabe.add(
      mesh(
        new THREE.SphereGeometry(0.11, 16, 12),
        new THREE.MeshBasicMaterial({ color: '#ffd978', toneMapped: false }),
        false,
        false,
      ),
    )
    g.add(astrolabe)
    if (!ctx.isGhost) {
      ringWindows(g, b.id, r - 0.05, [base + 1.35], 7, Math.PI / 4, [0.34, 0.72])
      addCleanup(
        ctx.registerAnimator((dt) => {
          astrolabe.rotation.y += dt * 0.55
        }),
      )
    }
    marker(g, 'slot', -0.78, base + 1.3, r + 0.76, { style: 'wall' })
    marker(g, 'slot', 0.78, base + 1.3, r + 0.76, { style: 'wall' })
    marker(g, 'anchor', 0, base + h + r + 1.4, 0)
    group = g
  } else if (type === 'tavern') {
    const g = new THREE.Group()
    const base = 0.35
    const w1 = 2.6
    const d1 = 2.0
    const h1 = 1.35
    const w2 = 2.9
    const d2 = 2.28
    const h2 = 1.25
    g.add(box(w1 + 0.14, base, d1 + 0.14, mats.stoneDark, 0, base / 2, 0))
    g.add(box(w1, h1, d1, mats.stone, 0, base + h1 / 2, 0))
    // Overhanging medieval half-timbered upper storey
    g.add(box(w2, h2, d2, mats.plasterWarm, 0, base + h1 + h2 / 2, 0))
    // Timber beams framing corners & floor band
    g.add(box(w2 + 0.08, 0.14, d2 + 0.08, mats.woodDark, 0, base + h1, 0))
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        g.add(box(0.14, h2, 0.14, mats.woodDark, sx * (w2 / 2 - 0.04), base + h1 + h2 / 2, sz * (d2 / 2 - 0.04)))
      }
    }
    const top = base + h1 + h2
    const rh = gableRoof(g, roofMat, mats, w2, d2, top, 0.85, 0.24)
    // Stone chimney + warm rising smoke
    g.add(box(0.42, 1.5, 0.42, mats.stoneDark, -w2 * 0.3, top + rh * 0.55, -d2 * 0.2))
    addCleanup(attachChimneySmoke(g, -w2 * 0.3, top + rh * 0.55 + 0.85, -d2 * 0.2, ctx, isOccupied))
    // Tavern front door, wooden barrels & glowing hanging inn sign
    g.add(box(0.62, 1.0, 0.08, mats.door, -0.35, base + 0.5, d1 / 2 + 0.04))
    for (const bx of [0.75, 1.08]) {
      g.add(cyl(0.16, 0.16, 0.46, mats.woodDark, bx, base + 0.23, d1 / 2 + 0.26, 12))
    }
    g.add(box(0.65, 0.06, 0.06, mats.iron, -w2 / 2 - 0.3, base + h1 + 0.45, d2 / 2 - 0.1))
    g.add(
      box(
        0.46,
        0.34,
        0.05,
        new THREE.MeshBasicMaterial({ color: '#ffd070', toneMapped: false }),
        -w2 / 2 - 0.36,
        base + h1 + 0.18,
        d2 / 2 - 0.1,
        false,
      ),
    )
    if (!ctx.isGhost) {
      wallWindows(g, b.id, w1, d1, [base + h1 * 0.58], [1, 2, 1, 1])
      wallWindows(g, b.id, w2, d2, [base + h1 + h2 * 0.52], [3, 3, 2, 2])
    }
    marker(g, 'slot', 0.35, base + 1.05, d1 / 2 + 0.2, { style: 'wall' })
    marker(g, 'slot', -w2 / 2 - 0.18, base + h1 + 0.4, 0, { style: 'wall', ry: -Math.PI / 2 })
    marker(g, 'anchor', 0, top + rh + 0.7, 0)
    group = g
  } else if (type === 'blacksmith') {
    const g = new THREE.Group()
    const base = 0.32
    const w = 2.6
    const d = 1.9
    const h = 1.6
    g.add(box(w + 0.25, base, d + 0.35, mats.stoneDark, 0, base / 2, 0.1))
    // Enclosed stone workshop on left half + open forge porch on right half
    g.add(box(w * 0.56, h, d, mats.stone, -w * 0.22, base + h / 2, 0))
    for (const sz of [-d / 2 + 0.12, d / 2 - 0.12]) {
      g.add(cyl(0.08, 0.09, h, mats.woodDark, w * 0.44, base + h / 2, sz, 8))
    }
    const top = base + h
    const rh = gableRoof(g, roofMat, mats, w, d, top, 0.78, 0.22)
    // Heavy forge chimney + hearth fire
    g.add(box(0.68, h + rh + 1.0, 0.68, mats.stoneDark, w * 0.12, base + (h + rh + 1.0) / 2, -d * 0.22))
    addCleanup(attachChimneySmoke(g, w * 0.12, base + h + rh + 1.1, -d * 0.22, ctx, isOccupied))
    // Glowing forge hearth fire
    const fireMat = new THREE.MeshBasicMaterial({ color: '#ff6d1f', toneMapped: false })
    const fire = mesh(new THREE.ConeGeometry(0.24, 0.5, 16), fireMat, false, false)
    fire.position.set(w * 0.16, base + 0.68, -d * 0.02)
    g.add(fire)
    g.add(box(0.62, 0.45, 0.52, mats.stone, w * 0.16, base + 0.22, -d * 0.04))
    // Iron anvil + quenching barrel under forge canopy
    g.add(box(0.32, 0.22, 0.22, mats.iron, w * 0.22, base + 0.11, d * 0.24))
    g.add(box(0.52, 0.14, 0.24, mats.iron, w * 0.22, base + 0.3, d * 0.24))
    g.add(cyl(0.18, 0.18, 0.42, mats.woodDark, -w * 0.05, base + 0.21, d * 0.32, 12))
    g.add(box(0.5, 0.88, 0.08, mats.door, -w * 0.32, base + 0.44, d / 2 + 0.04))
    if (!ctx.isGhost) {
      wallWindows(g, b.id, w * 0.56, d, [base + h * 0.58], [0, 1, 0, 1])
      addCleanup(
        ctx.registerAnimator((_dt, elapsed) => {
          const fl = 1 + Math.sin(elapsed * 14 + b.id) * 0.16
          fire.scale.set(1, fl, 1)
        }),
      )
    }
    marker(g, 'slot', w * 0.44, base + h - 0.12, d / 2 + 0.05, { style: 'hang' })
    marker(g, 'anchor', 0, top + rh + 1.2, 0)
    group = g
  } else if (type === 'greenhouse') {
    const g = new THREE.Group()
    const base = 0.45
    const w = 2.7
    const d = 1.95
    const h = 1.35
    g.add(box(w + 0.18, base, d + 0.18, mats.stone, 0, base / 2, 0))
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#b8f2ff',
      emissive: '#3ca8cc',
      emissiveIntensity: 0.35,
      roughness: 0.15,
      metalness: 0.08,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    })
    g.add(box(w, h, d, glassMat, 0, base + h / 2, 0, false))
    // Arched glass barrel roof
    const vault = mesh(
      new THREE.CylinderGeometry(d / 2, d / 2, w, 24, 1, false, 0, Math.PI),
      glassMat,
      false,
      false,
    )
    vault.rotation.z = Math.PI / 2
    vault.position.y = base + h
    g.add(vault)
    // Wrought-iron framing ribs + roofMat cupola crown
    for (const rx of [-w / 2, -w / 6, w / 6, w / 2]) {
      const rib = mesh(new THREE.TorusGeometry(d / 2 + 0.02, 0.04, 8, 24, Math.PI), mats.iron, false, false)
      rib.rotation.y = Math.PI / 2
      rib.position.set(rx, base + h, 0)
      g.add(rib)
      for (const sz of [-d / 2, d / 2]) {
        g.add(cyl(0.035, 0.035, h, mats.iron, rx, base + h / 2, sz, 8, false))
      }
    }
    // Ornate roof-colored cupola crest along the top ridge
    g.add(box(w + 0.08, 0.12, 0.18, roofMat, 0, base + h + d / 2 + 0.04, 0))
    g.add(cone(0.45, 0.65, roofMat, 0, base + h + d / 2 + 0.42, 0, 8))
    // Lush plants & flowers glowing inside conservatory
    for (const [px, pz, r] of [
      [-0.7, 0.1, 0.46],
      [0, -0.1, 0.55],
      [0.72, 0.12, 0.42],
    ] as [number, number, number][]) {
      g.add(cyl(0.06, 0.09, 0.6, mats.woodDark, px, base + 0.3, pz, 8, false))
      const foliage = mesh(new THREE.IcosahedronGeometry(r, 3), mats.leaf, false, false)
      foliage.position.set(px, base + 0.85, pz)
      g.add(foliage)
    }
    for (const fx of [-0.95, -0.32, 0.35, 0.92]) {
      const fl = mesh(new THREE.IcosahedronGeometry(0.14, 2), mats.flower, false, false)
      fl.position.set(fx, base + 0.35, 0.55)
      g.add(fl)
    }
    marker(g, 'slot', 0, base + 1.15, d / 2 + 0.16, { style: 'wall' })
    marker(g, 'anchor', 0, base + h + d / 2 + 1.0, 0)
    group = g
  } else if (type === 'pagoda') {
    const g = new THREE.Group()
    const base = 0.52
    g.add(box(2.75, base, 2.75, mats.stone, 0, base / 2, 0))
    const tiers = [
      { w: 2.25, h: 1.35, eave: 2.95, eaveH: 0.62 },
      { w: 1.72, h: 1.15, eave: 2.38, eaveH: 0.55 },
      { w: 1.24, h: 1.02, eave: 1.85, eaveH: 0.72 },
    ]
    let curY = base
    const lanternMat = new THREE.MeshBasicMaterial({ color: '#ffcf6b', toneMapped: false })
    tiers.forEach((t, idx) => {
      g.add(box(t.w, t.h, t.w, mats.plasterWarm, 0, curY + t.h / 2, 0))
      // Corner timber columns
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          g.add(cyl(0.065, 0.075, t.h, mats.woodDark, sx * (t.w / 2 + 0.04), curY + t.h / 2, sz * (t.w / 2 + 0.04), 8))
        }
      }
      // Sweeping pyramidal curved eave roof
      const eave = cone(t.eave * 0.74, t.eaveH, roofMat, 0, curY + t.h + t.eaveH * 0.45, 0, 4)
      eave.rotation.y = Math.PI / 4
      g.add(eave)
      // Hanging glowing corner charms on lower 2 tiers
      if (idx < 2) {
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const c = mesh(new THREE.SphereGeometry(0.08, 12, 10), lanternMat, false, false)
            c.position.set(sx * (t.eave * 0.46), curY + t.h - 0.05, sz * (t.eave * 0.46))
            g.add(c)
          }
        }
      }
      if (!ctx.isGhost) {
        wallWindows(g, b.id, t.w, t.w, [curY + t.h * 0.55], [1, 1, 1, 1], [0.26, 0.36])
      }
      curY += t.h + t.eaveH * 0.65
    })
    // Golden lotus spire finial
    g.add(cyl(0.04, 0.09, 1.05, mats.brass, 0, curY + 0.55, 0, 12))
    g.add(mesh(new THREE.SphereGeometry(0.14, 16, 12), mats.brass, false, false).translateY(curY + 0.38))
    g.add(box(0.56, 0.92, 0.08, mats.door, 0, base + 0.46, 1.15))
    marker(g, 'slot', -0.68, base + 1.0, 1.24, { style: 'wall' })
    marker(g, 'slot', 0.68, base + 1.0, 1.24, { style: 'wall' })
    marker(g, 'anchor', 0, curY + 1.35, 0)
    group = g
  } else if (type === 'pavilion') {
    const g = new THREE.Group()
    const base = 0.42
    const r = 1.48
    const h = 2.05
    // Stepped octagonal marble plinth
    g.add(cyl(r + 0.25, r + 0.35, base * 0.55, mats.stoneDark, 0, base * 0.275, 0, 8))
    g.add(cyl(r + 0.08, r + 0.14, base * 0.45, mats.stone, 0, base * 0.775, 0, 8))
    // 8 Slender perimeter columns + balustrade rail
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8
      const px = Math.cos(a) * (r - 0.12)
      const pz = Math.sin(a) * (r - 0.12)
      g.add(cyl(0.075, 0.09, h, mats.plaster, px, base + h / 2, pz, 12))
    }
    const rail = mesh(new THREE.TorusGeometry(r - 0.12, 0.045, 8, 8), mats.brass, false, false)
    rail.rotation.x = Math.PI / 2
    rail.rotation.z = Math.PI / 8
    rail.position.y = base + 0.58
    g.add(rail)
    // Domed roof + brass finial
    g.add(cyl(r + 0.16, r + 0.04, 0.18, mats.brass, 0, base + h + 0.06, 0, 8))
    const roof = cone(r + 0.22, 1.45, roofMat, 0, base + h + 0.85, 0, 8)
    g.add(roof)
    g.add(cyl(0.03, 0.06, 0.55, mats.brass, 0, base + h + 1.8, 0, 10))
    // Hanging warm chandelier orb in center
    g.add(cyl(0.02, 0.02, 0.65, mats.brass, 0, base + h - 0.3, 0, 8, false))
    const bulb = mesh(
      new THREE.OctahedronGeometry(0.2, 1),
      new THREE.MeshBasicMaterial({ color: '#ffd980', toneMapped: false }),
      false,
      false,
    )
    bulb.position.y = base + h - 0.68
    g.add(bulb)
    marker(g, 'slot', 0, base + h - 0.1, r, { style: 'hang' })
    marker(g, 'anchor', 0, base + h + 2.35, 0)
    group = g
  } else if (type === 'lighthouse') {
    const g = new THREE.Group()
    const base = 0.72
    const h = 5.4
    g.add(cyl(1.08, 1.24, base, mats.stoneDark, 0, base / 2, 0, 20))
    // Tapered lighthouse shaft with bold roof-colored stripe band
    g.add(cyl(0.84, 1.02, h * 0.36, mats.plaster, 0, base + h * 0.18, 0, 24))
    g.add(cyl(0.72, 0.85, h * 0.32, roofMat, 0, base + h * 0.52, 0, 24))
    g.add(cyl(0.62, 0.73, h * 0.32, mats.plaster, 0, base + h * 0.84, 0, 24))
    // Iron gallery walkway
    const top = base + h
    g.add(cyl(0.95, 0.72, 0.22, mats.iron, 0, top + 0.1, 0, 24))
    const rail = mesh(new THREE.TorusGeometry(0.9, 0.035, 8, 28), mats.iron, false, false)
    rail.rotation.x = Math.PI / 2
    rail.position.y = top + 0.42
    g.add(rail)
    // Glowing lantern glass room + domed roof
    const lampRoom = mesh(
      new THREE.CylinderGeometry(0.52, 0.56, 0.92, 20),
      new THREE.MeshBasicMaterial({ color: '#ffe494', toneMapped: false }),
      false,
      false,
    )
    lampRoom.position.y = top + 0.66
    g.add(lampRoom)
    g.add(cone(0.76, 1.05, roofMat, 0, top + 1.62, 0, 20))
    g.add(cyl(0.025, 0.04, 0.48, mats.brass, 0, top + 2.32, 0, 8))
    // Rotating golden volumetric searchlight beam (skipped in ghost/thumb so bounding box stays tight)
    if (!ctx.isGhost) {
      ringWindows(g, b.id, 0.86, [base + 1.5, base + 3.6], 3, 0)
      const beamPivot = new THREE.Group()
      beamPivot.position.y = top + 0.68
      const beamMat = new THREE.MeshBasicMaterial({
        color: '#ffe082',
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
      for (const s of [-1, 1]) {
        const coneGeo = new THREE.ConeGeometry(1.4, 7.5, 18, 1, true)
        coneGeo.translate(0, -3.75, 0)
        const beam = new THREE.Mesh(coneGeo, beamMat)
        beam.rotation.z = s * (Math.PI / 2 - 0.14)
        beam.userData.ignoreThumbBounds = true
        beamPivot.add(beam)
      }
      g.add(beamPivot)
      addCleanup(
        ctx.registerAnimator((dt) => {
          beamPivot.rotation.y += dt * 0.72
        }),
      )
    }
    g.add(box(0.48, 0.88, 0.08, mats.door, 0, base + 0.44, 1.02))
    marker(g, 'slot', 0, base + 1.0, 1.18, { style: 'wall' })
    marker(g, 'anchor', 0, top + 2.8, 0)
    group = g
  } else if (type === 'dock') {
    const g = new THREE.Group()
    // Stone cliff abutment anchored at island rim, wooden skyship pier jutting outward (+Z)
    g.add(box(2.2, 0.6, 1.15, mats.stone, 0, 0.3, -0.55))
    // Timber deck planks extending out over the clouds
    for (let i = 0; i < 8; i++) {
      g.add(box(1.9, 0.12, 0.36, mats.wood, 0, 0.42, -0.15 + i * 0.42))
    }
    // Under-pier diagonal support struts bracing against the cliff
    for (const sx of [-0.78, 0.78]) {
      const strut = cyl(0.08, 0.09, 2.2, mats.woodDark, sx, -0.25, 0.75, 8)
      strut.rotation.x = 0.72
      g.add(strut)
      // Mooring bollards along pier edges
      for (const bz of [0.3, 1.5, 2.65]) {
        g.add(cyl(0.09, 0.11, 0.65, mats.woodDark, sx, 0.74, bz, 10))
      }
    }
    // Cargo canopy awning using roofMat + wooden crane boom + crates
    for (const [cx, cz] of [
      [-0.78, -0.1],
      [0.78, -0.1],
      [-0.78, 1.0],
      [0.78, 1.0],
    ]) {
      g.add(cyl(0.055, 0.06, 1.75, mats.woodDark, cx, 1.28, cz, 8))
    }
    const canopy = box(1.95, 0.1, 1.38, roofMat, 0, 2.2, 0.45)
    canopy.rotation.x = 0.08
    g.add(canopy)
    // Wooden jib crane at pier tip
    g.add(cyl(0.07, 0.09, 1.8, mats.woodDark, 0.72, 1.32, 2.3, 8))
    const jib = box(0.08, 0.08, 1.35, mats.woodDark, 0.72, 2.18, 2.75)
    jib.rotation.x = -0.35
    g.add(jib)
    // Cargo crates & glowing docking beacon
    g.add(box(0.45, 0.42, 0.45, mats.wood, -0.42, 0.68, 0.35))
    g.add(box(0.36, 0.34, 0.36, mats.woodDark, -0.36, 0.64, 0.88))
    const beacon = mesh(
      new THREE.SphereGeometry(0.14, 16, 12),
      new THREE.MeshBasicMaterial({ color: '#7be8ff', toneMapped: false }),
      false,
      false,
    )
    beacon.position.set(-0.78, 1.18, 2.65)
    g.add(beacon)
    marker(g, 'slot', -0.78, 1.45, 1.5, { style: 'hang' })
    marker(g, 'anchor', 0, 2.75, 1.1)
    group = g
  } else if (type === 'bastion') {
    const g = new THREE.Group()
    const W = 2.05
    const H = 2.85
    g.add(box(W + 0.25, 0.48, W + 0.25, mats.stoneDark, 0, 0.24, 0))
    g.add(box(W, H, W, mats.stone, 0, 0.48 + H / 2, 0))
    // Overhanging machicolation cornice + parapet battlements
    const deckY = 0.48 + H
    g.add(box(W + 0.28, 0.22, W + 0.28, mats.stoneDark, 0, deckY + 0.08, 0))
    g.add(box(W, 0.08, W, mats.wood, 0, deckY + 0.22, 0))
    for (const s of [-1, 1]) {
      for (const o of [-0.72, 0, 0.72]) {
        g.add(box(0.34, 0.42, 0.22, mats.stoneDark, o, deckY + 0.38, s * (W / 2 + 0.04)))
        g.add(box(0.22, 0.42, 0.34, mats.stoneDark, s * (W / 2 + 0.04), deckY + 0.38, o))
      }
    }
    // Corner watch turret capped with roofMat + royal flag
    g.add(box(0.92, 0.95, 0.92, mats.plasterWarm, -0.32, deckY + 0.68, -0.32))
    const capRoof = cone(0.84, 1.1, roofMat, -0.32, deckY + 1.7, -0.32, 4)
    capRoof.rotation.y = Math.PI / 4
    g.add(capRoof)
    g.add(cyl(0.025, 0.025, 0.82, mats.iron, -0.32, deckY + 2.55, -0.32, 8))
    addFlag(g, -0.32, deckY + 2.9, -0.32, 0.56, 0.3, ctx)
    if (!ctx.isGhost) {
      wallWindows(g, b.id, W, W, [0.48 + H * 0.56], [1, 1, 1, 1], [0.18, 0.52])
    }
    marker(g, 'slot', 0.62, deckY - 0.5, W / 2 + 0.16, { style: 'wall' })
    marker(g, 'slot', W / 2 + 0.16, deckY - 0.5, 0.62, { style: 'wall', ry: Math.PI / 2 })
    marker(g, 'anchor', 0, deckY + 3.2, 0)
    group = g
  } else {
    group = buildCottage()
  }

  return { group, cleanupAnimators }
}
