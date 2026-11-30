import * as THREE from 'three'
import type { SkyNode } from '../sql/types'
import { buildChampionCrownMesh } from './builders/decorations'
import { capShapeGeometry, islandBodyGeometry, outline } from './builders/islands'
import { lightColor, roofHex } from './colors'
import { box, cone, cyl, mesh } from './geometry'
import type { MaterialBundle } from './materials'
import { mulberry32 } from './noise'
import type { TextureBundle } from './textures'

export interface SharedSkyVisualItem {
  node: SkyNode
  group: THREE.Group
  proxy: THREE.Mesh
  baseY: number
  phase: number
  crown?: THREE.Group
}

/**
 * Build a lightweight 3-Tier LOD miniature/full silhouette for a player's world on the Shared Sky.
 * Keeps draw calls low so 20-30 floating castles render effortlessly at 60fps.
 */
function buildWorldLodGroup(
  node: SkyNode,
  mats: MaterialBundle,
  TEX: TextureBundle,
  horizonOnly: boolean,
): { lod: THREE.LOD; crown?: THREE.Group } {
  const lod = new THREE.LOD()
  const snap = node.world.snapshot
  const mainIsl = snap.islands[0] ?? { id: 1, radius: 6.5, seed: 101 }
  const r = Math.max(3.2, Math.min(7.5, (Number(mainIsl.radius) || 6.5) * 0.72))
  const seed = Number(mainIsl.seed) || node.rank * 73
  const rad = outline(r, seed, 24)

  const primaryRoof = snap.buildings[0]?.roof_color ?? 'red'
  const primaryRoofMat = mats.createRoofMaterial(primaryRoof)
  const primaryLanternColor = snap.lanterns[0]?.color ?? 'warm'
  const glowHex = lightColor(primaryLanternColor).hex

  const hasBeacon = snap.decorations.some((d) => d.kind === 'sky_beacon')
  const hasWaterfall = snap.decorations.some((d) => d.kind === 'waterfall')
  const hasRuneRing = snap.decorations.some((d) => d.kind === 'rune_ring')

  // ---------- TIER 0 (Near LOD < 48): Detailed recognizable castle cluster ----------
  if (!horizonOnly) {
    const near = new THREE.Group()
    near.add(mesh(islandBodyGeometry(r * 1.15, seed, rad), mats.rock, false, false))
    const cap = mesh(capShapeGeometry(rad), mats.grass, false, false)
    cap.position.y = 0.02
    near.add(cap)

    const buildings = snap.buildings.slice(0, 10)
    buildings.forEach((b, i) => {
      const bx = b.x !== null ? Number(b.x) * 0.65 : Math.cos(i * 2.1) * r * 0.45
      const bz = b.z !== null ? Number(b.z) * 0.65 : Math.sin(i * 2.1) * r * 0.45
      const rMat = mats.createRoofMaterial(b.roof_color)
      const type = String(b.type).toLowerCase()
      const bGrp = new THREE.Group()
      bGrp.position.set(bx, 0, bz)
      if (type === 'keep') {
        bGrp.add(box(2.1, 3.3, 2.1, mats.plaster, 0, 1.65, 0, false))
        bGrp.add(cone(1.65, 3.6, rMat, 0, 5.1, 0, 10))
      } else if (type === 'tower' || type === 'observatory' || type === 'windmill') {
        bGrp.add(cyl(0.55, 0.65, 3.1, mats.plaster, 0, 1.55, 0, 12, false))
        bGrp.add(cone(0.85, 1.6, rMat, 0, 3.9, 0, 12))
      } else {
        bGrp.add(box(1.4, 1.35, 1.15, mats.plasterWarm, 0, 0.68, 0, false))
        bGrp.add(cone(1.15, 0.95, rMat, 0, 1.82, 0, 4).rotateY(Math.PI / 4))
      }
      near.add(bGrp)
    })

    if (hasWaterfall) {
      const wf = new THREE.Mesh(
        new THREE.PlaneGeometry(0.85, 4.8),
        new THREE.MeshBasicMaterial({ color: '#7be8ff', transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
      )
      wf.position.set(r * 0.85, -2.3, 0)
      wf.rotation.y = Math.PI / 2
      near.add(wf)
    }

    if (hasRuneRing) {
      const rr = new THREE.Mesh(
        new THREE.TorusGeometry(r * 1.18, 0.06, 6, 36),
        new THREE.MeshBasicMaterial({ color: '#f2c27b', transparent: true, opacity: 0.7, toneMapped: false }),
      )
      rr.rotation.x = Math.PI / 2
      rr.position.y = 1.2
      near.add(rr)
    }

    const lanternHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: glowHex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    lanternHalo.position.set(0, 3.0, 0)
    lanternHalo.scale.setScalar(r * 2.2)
    near.add(lanternHalo)

    lod.addLevel(near, 0)
  }

  // ---------- TIER 1 (Mid LOD 48..95): Iconic spire silhouette + glow ----------
  const mid = new THREE.Group()
  const rockMid = new THREE.Mesh(
    new THREE.ConeGeometry(r, r * 1.25, 10),
    new THREE.MeshStandardMaterial({ color: '#555c6e', roughness: 0.95 }),
  )
  rockMid.rotation.x = Math.PI
  rockMid.position.y = -r * 0.62
  mid.add(rockMid)
  mid.add(box(r * 0.55, r * 0.72, r * 0.55, mats.plaster, 0, r * 0.36, 0, false))
  mid.add(cone(r * 0.45, r * 0.92, primaryRoofMat, 0, r * 1.18, 0, 8))
  const midGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: TEX.glow,
      color: glowHex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  midGlow.position.set(0, r * 0.55, 0)
  midGlow.scale.setScalar(r * 2.5)
  mid.add(midGlow)
  lod.addLevel(mid, horizonOnly ? 0 : 48)

  // ---------- TIER 2 (Far LOD > 95): Distant starlight castle spire ----------
  const far = new THREE.Group()
  const farSpire = new THREE.Mesh(
    new THREE.OctahedronGeometry(r * 0.75, 0),
    new THREE.MeshBasicMaterial({ color: roofHex(primaryRoof), transparent: true, opacity: 0.8 }),
  )
  far.add(farSpire)
  const farHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: TEX.glow,
      color: node.tier === 'crown' ? '#ffd878' : glowHex,
      transparent: true,
      opacity: node.tier === 'crown' ? 0.85 : 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  farHalo.scale.setScalar(r * 3.4)
  far.add(farHalo)
  lod.addLevel(far, horizonOnly ? 160 : 95)

  // Sky Beacon volumetric vertical beam visible at every LOD!
  if (hasBeacon || node.rank <= 3) {
    const beamCol = node.rank === 1 ? '#ffd85c' : hasBeacon ? '#7be8ff' : '#f2c27b'
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.55, node.rank === 1 ? 26 : 18, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: beamCol,
        transparent: true,
        opacity: node.rank === 1 ? 0.2 : 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    )
    beam.position.y = 14
    lod.add(beam)
  }

  let crown: THREE.Group | undefined
  if (node.rank <= 3) {
    crown = buildChampionCrownMesh(node.rank, TEX)
    crown.position.y = r * 1.85 + 2.5
    crown.scale.setScalar(node.rank === 1 ? 1.25 : 0.95)
    lod.add(crown)
  }

  return { lod, crown }
}

export class SharedSkyManager {
  readonly root = new THREE.Group()
  readonly items = new Map<string, SharedSkyVisualItem>()
  readonly pickables: THREE.Mesh[] = []
  private crownRingMesh: THREE.Mesh | null = null

  constructor(
    private scene: THREE.Scene,
    private mats: MaterialBundle,
    private TEX: TextureBundle,
  ) {
    this.root.visible = false
    this.scene.add(this.root)
  }

  clear() {
    this.root.clear()
    this.items.clear()
    this.pickables.length = 0
    this.crownRingMesh = null
    this.root.visible = false
  }

  /** Full Shared Sky Archipelago (/sky) with 20–30 floating player castles & Crown Ring Top 10 */
  loadArchipelago(nodes: SkyNode[]) {
    this.clear()
    this.root.visible = true

    // Luminous golden halo marking the Top 10 Crown Sky tier
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#f2c27b',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    this.crownRingMesh = new THREE.Mesh(new THREE.TorusGeometry(37.5, 0.12, 8, 96), ringMat)
    this.crownRingMesh.rotation.x = Math.PI / 2
    this.crownRingMesh.position.set(0, 18.5, -2)
    this.root.add(this.crownRingMesh)

    const rnd = mulberry32(2026)
    for (const node of nodes) {
      const grp = new THREE.Group()
      grp.position.set(node.skyX, node.skyY, node.skyZ)
      const { lod, crown } = buildWorldLodGroup(node, this.mats, this.TEX, false)
      grp.add(lod)

      const proxy = new THREE.Mesh(
        new THREE.SphereGeometry(6.8, 10, 8),
        new THREE.MeshBasicMaterial({ visible: false }),
      )
      proxy.position.y = 1.5
      proxy.userData.skyWorldId = node.world.id
      grp.add(proxy)
      this.pickables.push(proxy)

      this.root.add(grp)
      this.items.set(node.world.id, {
        node,
        group: grp,
        proxy,
        baseY: node.skyY,
        phase: rnd() * 6.28,
        crown,
      })
    }
  }

  /** Distant Top 3 Champion silhouettes floating high on the upper horizon inside /build */
  loadCrownHorizon(top3: SkyNode[]) {
    this.clear()
    if (!top3.length) return
    this.root.visible = true

    const spots: [number, number, number][] = [
      [-14, 30, -96],
      [-58, 25, -84],
      [42, 24, -88],
    ]

    top3.slice(0, 3).forEach((node, idx) => {
      const [x, y, z] = spots[idx]
      const grp = new THREE.Group()
      grp.position.set(x, y, z)
      const { lod, crown } = buildWorldLodGroup(node, this.mats, this.TEX, true)
      lod.scale.setScalar(1.35)
      grp.add(lod)

      const proxy = new THREE.Mesh(
        new THREE.SphereGeometry(10.5, 8, 6),
        new THREE.MeshBasicMaterial({ visible: false }),
      )
      proxy.userData.skyWorldId = node.world.id
      grp.add(proxy)
      this.pickables.push(proxy)

      this.root.add(grp)
      this.items.set(node.world.id, {
        node,
        group: grp,
        proxy,
        baseY: y,
        phase: idx * 2.1,
        crown,
      })
    })
  }

  update(dt: number, elapsed: number, camera: THREE.Camera) {
    if (!this.root.visible) return
    if (this.crownRingMesh) {
      this.crownRingMesh.rotation.z += dt * 0.04
    }
    for (const item of this.items.values()) {
      item.group.position.y = item.baseY + Math.sin(elapsed * 0.38 + item.phase) * 0.25
      if (item.crown) {
        item.crown.rotation.y += dt * 0.7
      }
      item.group.children.forEach((child) => {
        if ((child as THREE.LOD).isLOD) (child as THREE.LOD).update(camera)
      })
    }
  }
}
