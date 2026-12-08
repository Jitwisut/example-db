import * as THREE from 'three'
import type { IslandBiome, IslandRow } from '../../sql/types'
import { altY, box, cyl, marker, mesh } from '../geometry'
import type { MaterialBundle } from '../materials'
import { fbm, mulberry32, noise3 } from '../noise'

export interface IslandEntity {
  id: number
  row: IslandRow
  biome: IslandBiome
  group: THREE.Group
  capMesh: THREE.Mesh
  proxy: THREE.Mesh
  baseY: number
  phase: number
  rad: number[]
  depth: number
  anchor: THREE.Object3D
  heart: THREE.Object3D
  hang: THREE.Object3D[]
  rise: number
}

export function outline(r: number, seed: number, n = 128): number[] {
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    out.push(r * (0.86 + fbm(Math.cos(a) * 1.3 + 5, Math.sin(a) * 1.3, seed * 0.01, seed, 3) * 0.34))
  }
  return out
}

export function rimRadiusAt(rad: number[], angle: number): number {
  const N = rad.length
  const norm = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
  const idx = Math.round((norm / (Math.PI * 2)) * N) % N
  return rad[idx]
}

/** Texture repeats around the island; an integer keeps the wrap seamless. */
const BODY_U_REPEATS = 9

/**
 * Rocky underside of a floating island. The top ring sits at `cap` (the grass
 * cap's height) so there is no gap at the rim, the first rings under the rim
 * are kept clean before the rough cliff noise fades in, and the seam column is
 * duplicated so UVs wrap without a stretched stripe.
 */
export function islandBodyGeometry(depth: number, seed: number, rad: number[], cap = 0.02): THREE.BufferGeometry {
  const N = rad.length
  const M = 18
  const C = N + 1 // columns per ring, last one duplicates the first for the UV seam
  const verts: number[] = []
  const cols: number[] = []
  const uvs: number[] = []
  const idx: number[] = []

  for (let j = 0; j <= M; j++) {
    const t = j / M
    const prof =
      j === 0
        ? 1
        : Math.pow(1 - t, 0.78) * (1 + 0.1 * Math.sin(t * 8 + seed)) * (j === 1 ? 1.02 : 1)
    // 0 at the rim, 1 from the fourth ring down: clean edge, rough cliff below.
    const rough = Math.min(1, Math.max(0, (j - 1) / 3))
    for (let i = 0; i < C; i++) {
      const ii = i % N
      const a = (ii / N) * Math.PI * 2
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      const n = fbm(ca * 1.6 + 3, t * 2.6, sa * 1.6, seed, 4)
      const rr = j === 0 ? rad[ii] : rad[ii] * prof * (1 + (0.8 + n * 0.42 - 1) * rough)
      const y =
        j === 0
          ? cap
          : -depth * Math.pow(t, 1.12) +
            (j < M ? (noise3(ca * 2.4, t * 6, sa * 2.4, seed + 9) - 0.5) * depth * 0.1 * Math.max(0.35, rough) : 0) -
            (j === 1 ? 0.3 : 0)
      verts.push(ca * rr, y, sa * rr)
      uvs.push((i / N) * BODY_U_REPEATS, y * 0.35)
      let c = [0.36, 0.37, 0.41].map((v) => v * (0.72 + n * 0.55))
      if (t < 0.07) c = [0.32, 0.25, 0.19]
      else if (t < 0.5 && noise3(ca * 3, t * 4, sa * 3, seed + 3) > 0.58) c = [0.24, 0.31, 0.19]
      cols.push(...c)
    }
  }
  // One tip vertex per column so the bottom point has no smeared UV fan.
  const tip0 = verts.length / 3
  for (let i = 0; i < N; i++) {
    verts.push(0, -depth - 0.5, 0)
    cols.push(0.2, 0.2, 0.22)
    uvs.push(((i + 0.5) / N) * BODY_U_REPEATS, (-depth - 0.5) * 0.35)
  }

  const v = (j: number, i: number) => j * C + i
  for (let j = 0; j < M; j++) {
    for (let i = 0; i < N; i++) {
      const a = v(j, i)
      const b = v(j + 1, i)
      const c = v(j, i + 1)
      const d = v(j + 1, i + 1)
      idx.push(a, c, b, c, d, b)
    }
  }
  for (let i = 0; i < N; i++) idx.push(v(M, i), v(M, i + 1), tip0 + i)

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()

  // Weld normals across the duplicated seam column and the split tip so both
  // shade smoothly.
  const nrm = g.attributes.normal as THREE.BufferAttribute
  const tmp = new THREE.Vector3()
  const other = new THREE.Vector3()
  for (let j = 0; j <= M; j++) {
    tmp.fromBufferAttribute(nrm, v(j, 0)).add(other.fromBufferAttribute(nrm, v(j, N))).normalize()
    nrm.setXYZ(v(j, 0), tmp.x, tmp.y, tmp.z)
    nrm.setXYZ(v(j, N), tmp.x, tmp.y, tmp.z)
  }
  tmp.set(0, 0, 0)
  for (let i = 0; i < N; i++) tmp.add(other.fromBufferAttribute(nrm, tip0 + i))
  tmp.normalize()
  for (let i = 0; i < N; i++) nrm.setXYZ(tip0 + i, tmp.x, tmp.y, tmp.z)
  nrm.needsUpdate = true
  return g
}

export function capShapeGeometry(rad: number[], scale = 1): THREE.BufferGeometry {
  const N = rad.length
  const pts: THREE.Vector2[] = []
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2
    pts.push(new THREE.Vector2(Math.cos(a) * rad[i] * scale, -Math.sin(a) * rad[i] * scale))
  }
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts), 2)
  g.rotateX(-Math.PI / 2)
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.22, uv.getY(i) * 0.22)
  return g
}

function addRimStonesAndBushes(
  group: THREE.Group,
  rad: number[],
  r: number,
  rnd: () => number,
  mats: MaterialBundle,
) {
  // Subtle natural stones & rim shrubs along edges so every island feels organic yet leaves center open
  const bushCount = Math.max(3, Math.round(r * 1.1))
  const bushInst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 4), mats.leaf, bushCount)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  for (let i = 0; i < bushCount; i++) {
    const a = (i / bushCount) * Math.PI * 2 + rnd() * 0.4
    const edge = rimRadiusAt(rad, a) * (0.82 + rnd() * 0.08)
    const s = 0.24 + rnd() * 0.18
    m.compose(new THREE.Vector3(Math.cos(a) * edge, s * 0.5, Math.sin(a) * edge), q, new THREE.Vector3(s, s * 0.72, s))
    bushInst.setMatrixAt(i, m)
  }
  bushInst.castShadow = true
  bushInst.receiveShadow = true
  group.add(bushInst)

  // Stepping stone path near center front
  const stoneCount = Math.max(3, Math.round(r * 0.7))
  const stoneInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.05, 28), mats.path, stoneCount)
  for (let i = 0; i < stoneCount; i++) {
    const s = 0.26 + rnd() * 0.14
    const t = i / Math.max(1, stoneCount - 1)
    const x = (rnd() - 0.5) * 0.45
    const z = r * 0.18 + t * (r * 0.52)
    m.compose(
      new THREE.Vector3(x, 0.04, z),
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 3),
      new THREE.Vector3(s, 1, s * (0.8 + rnd() * 0.3)),
    )
    stoneInst.setMatrixAt(i, m)
  }
  stoneInst.receiveShadow = true
  group.add(stoneInst)
}

const BIOME_TINTS: Record<IslandBiome, { cap: string; rock: string; emissive?: string } | null> = {
  meadow: null,
  crystal: { cap: '#52c6e8', rock: '#4b6b9c', emissive: '#103554' },
  sakura: { cap: '#e69ac2', rock: '#8b7489', emissive: '#261020' },
  glacier: { cap: '#d2eefc', rock: '#6b93b8', emissive: '#10293d' },
  obsidian: { cap: '#3a343b', rock: '#251c24', emissive: '#3d1206' },
}

export function buildIslandEntity(
  row: IslandRow,
  pos: { x: number; z: number },
  mats: MaterialBundle,
  animate: boolean,
  biome: IslandBiome = 'meadow',
): IslandEntity {
  const rawR = Number(row.radius)
  const r = Math.max(2.0, Math.min(12.0, Number.isFinite(rawR) && rawR > 0 ? rawR : 5.2))
  const depth = Math.max(4.4, r * 1.25)
  const rawSeed = Number(row.seed)
  const seed = Number.isFinite(rawSeed) ? Math.floor(rawSeed) : 100 + row.id * 37
  const rnd = mulberry32(seed)

  const g = new THREE.Group()
  const rawAlt = Number(row.altitude)
  const baseY = Math.max(-10, Math.min(20, altY(Number.isFinite(rawAlt) ? rawAlt : 1200)))
  g.position.set(Number.isFinite(pos.x) ? pos.x : 0, baseY, Number.isFinite(pos.z) ? pos.z : 0)

  const tint = BIOME_TINTS[biome] ?? null
  let rockMat: THREE.Material = mats.rock
  let capMat: THREE.Material = mats.grass
  if (tint) {
    const rClone = mats.rock.clone()
    rClone.color.set(tint.rock)
    if (tint.emissive) rClone.emissive.set(tint.emissive)
    rockMat = rClone
    const cClone = mats.grass.clone()
    cClone.color.set(tint.cap)
    if (tint.emissive) cClone.emissive.set(tint.emissive)
    capMat = cClone
  }

  const rad = outline(r, seed)
  const body = mesh(islandBodyGeometry(depth, seed, rad), rockMat, r > 7, true)
  g.add(body)

  const capMesh = mesh(capShapeGeometry(rad), capMat, false, true)
  capMesh.position.y = 0.02
  capMesh.userData.islandCapId = row.id
  g.add(capMesh)

  // The hanging roots were removed; they used 13 random draws each. Consume the
  // same draws so bushes and stepping stones keep the layout players know.
  for (let k = 0, n = Math.min(16, Math.max(4, Math.round(r * 1.4))) * 13; k < n; k++) rnd()
  addRimStonesAndBushes(g, rad, r, rnd, mats)

  // Rim lantern hanger post for island-attached lanterns without explicit coordinates
  const postA = -0.68
  const postR = rimRadiusAt(rad, postA) * 0.78
  const px = Math.cos(postA) * postR
  const pz = Math.sin(postA) * postR
  g.add(cyl(0.05, 0.06, 1.65, mats.woodDark, px, 0.82, pz, 7))
  g.add(box(0.85, 0.06, 0.06, mats.woodDark, px - 0.38, 1.58, pz))
  const hangSlot = marker(g, 'hang', px - 0.72, 1.28, pz, { style: 'hang' })

  const proxy = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.94, r * 0.42, depth * 0.72, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  )
  proxy.position.y = -depth * 0.34
  proxy.userData.pick = { table: 'islands', id: row.id }
  g.add(proxy)

  return {
    id: row.id,
    row: { ...row },
    biome,
    group: g,
    capMesh,
    proxy,
    baseY,
    phase: rnd() * 6.28,
    rad,
    depth,
    anchor: marker(g, 'anchor', 0, Math.max(4.5, r * 1.2), 0),
    heart: marker(g, 'heart', 0, 0.35, 0),
    hang: [hangSlot],
    rise: animate ? 0 : 1,
  }
}

export function findFreeIslandSpot(
  id: number,
  existing: IslandEntity[],
  radius: number,
): { x: number; z: number } {
  if (existing.length === 0) return { x: 0, z: 0 }
  const taken = existing.map((e) => ({
    x: e.group.position.x,
    z: e.group.position.z,
    r: Number(e.row.radius) || 5.2,
  }))
  for (let k = 0; k < 400; k++) {
    const a = (id + k) * 2.39996
    const d = 17 + (k % 8) * 5.2
    const x = Math.cos(a) * d
    const z = Math.sin(a) * d
    if (taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + radius + 5.0)) {
      return { x: +x.toFixed(2), z: +z.toFixed(2) }
    }
  }
  return { x: -32, z: 22 + id * 10 }
}
