import * as THREE from 'three'
import type { SkyBridge, SkyGuild, SkyNode } from '../sql/types'
import { buildChampionCrownMesh } from './builders/decorations'
import { capShapeGeometry, islandBodyGeometry, outline } from './builders/islands'
import { lightColor, roofHex } from './colors'
import { disposeObject3D } from './dispose'
import { box, cone, cyl, mesh } from './geometry'
import type { MaterialBundle } from './materials'
import { mulberry32 } from './noise'
import type { TextureBundle } from './textures'

interface BridgeShuttle {
  mesh: THREE.Group
  curve: THREE.QuadraticBezierCurve3
  speed: number
  phase: number
}

function buildMiniSkyShuttle(accentColor: string, TEX: TextureBundle): THREE.Group {
  const g = new THREE.Group()
  const hullMat = new THREE.MeshStandardMaterial({ color: '#7d5334', roughness: 0.72 })
  const balloonMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.45,
    emissive: accentColor,
    emissiveIntensity: 0.35,
  })
  // Gondola
  g.add(box(0.45, 0.22, 1.0, hullMat, 0, -0.35, 0, false))
  // Dirigible envelope
  const env = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16), balloonMat)
  env.scale.set(0.75, 0.65, 1.75)
  env.position.y = 0.25
  g.add(env)
  // Tail glow
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: TEX.glow,
      color: '#ffd685',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  glow.position.set(0, -0.2, -0.65)
  glow.scale.setScalar(1.3)
  g.add(glow)
  return g
}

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
  const rawR = Number(mainIsl.radius)
  const r = Math.max(3.2, Math.min(7.5, (Number.isFinite(rawR) && rawR > 0 ? rawR : 6.5) * 0.72))
  const rawSeed = Number(mainIsl.seed)
  const seed = Number.isFinite(rawSeed) ? rawSeed : node.rank * 73
  const rad = outline(r, seed, 72)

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
      const bx = b.x !== null && Number.isFinite(Number(b.x)) ? Number(b.x) * 0.65 : Math.cos(i * 2.1) * r * 0.45
      const bz = b.z !== null && Number.isFinite(Number(b.z)) ? Number(b.z) * 0.65 : Math.sin(i * 2.1) * r * 0.45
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
        new THREE.TorusGeometry(r * 1.18, 0.06, 8, 72),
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
    new THREE.ConeGeometry(r, r * 1.25, 32),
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
  private socialGroup = new THREE.Group()
  private shuttles: BridgeShuttle[] = []
  private guildRings: THREE.Mesh[] = []

  constructor(
    private scene: THREE.Scene,
    private mats: MaterialBundle,
    private TEX: TextureBundle,
  ) {
    this.root.visible = false
    this.scene.add(this.root)
  }

  private disposeSubtree(obj: THREE.Object3D) {
    disposeObject3D(obj, {
      sharedMaterials: this.mats.sharedSet,
      sharedTextures: this.TEX.sharedSet,
      onDisposeMaterial: this.mats.releaseRoofMaterial,
    })
  }

  clear() {
    this.disposeSubtree(this.root)
    this.disposeSubtree(this.socialGroup)
    this.root.clear()
    this.socialGroup.clear()
    this.items.clear()
    this.pickables.length = 0
    this.shuttles.length = 0
    this.guildRings.length = 0
    this.crownRingMesh = null
    this.root.visible = false
  }

  dispose() {
    this.clear()
    this.scene.remove(this.root)
  }

  /** Render 3D Sky Bridges (timber, lantern_chain, sky_ferry + airship shuttles) & Guild Crest Halos */
  syncSocialLinks(bridges: SkyBridge[], guilds: SkyGuild[], highlightGuildId?: string | null) {
    this.disposeSubtree(this.socialGroup)
    this.socialGroup.clear()
    this.shuttles.length = 0
    this.guildRings.length = 0
    if (!this.socialGroup.parent) {
      this.root.add(this.socialGroup)
    }

    // 1. Guild Crest Halos around member worlds
    const activeGuild = highlightGuildId ? guilds.find((g) => g.id === highlightGuildId) : null
    for (const guild of guilds) {
      const col = guild.crest_color || '#7be8ff'
      const isHighlighted = !activeGuild || activeGuild.id === guild.id
      for (const worldId of guild.member_world_ids) {
        const item = this.items.get(worldId)
        if (!item) continue
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(6.4, isHighlighted ? 0.14 : 0.08, 8, 96),
          new THREE.MeshBasicMaterial({
            color: col,
            transparent: true,
            opacity: isHighlighted ? 0.72 : 0.18,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          }),
        )
        ring.rotation.x = Math.PI / 2
        ring.position.set(item.node.skyX, item.baseY - 0.6, item.node.skyZ)
        this.socialGroup.add(ring)
        this.guildRings.push(ring)
      }
    }

    // Dim non-guild islands subtly if filtering by guild
    for (const item of this.items.values()) {
      const keep = !activeGuild || activeGuild.member_world_ids.includes(item.node.world.id)
      item.group.scale.setScalar(keep ? 1.0 : 0.62)
    }

    // 2. Accepted Sky Bridges connecting worlds
    const accepted = bridges.filter((b) => b.status === 'accepted')
    accepted.forEach((bridge, idx) => {
      const fromItem = this.items.get(bridge.from_world_id)
      const toItem = this.items.get(bridge.to_world_id)
      if (!fromItem || !toItem) return

      const p0 = new THREE.Vector3(fromItem.node.skyX, fromItem.baseY + 0.5, fromItem.node.skyZ)
      const p2 = new THREE.Vector3(toItem.node.skyX, toItem.baseY + 0.5, toItem.node.skyZ)
      const dist = p0.distanceTo(p2)
      const sag = bridge.bridge_type === 'sky_ferry' ? Math.min(8, dist * 0.16) : -Math.min(4.2, dist * 0.08)
      const mid = p0.clone().add(p2).multiplyScalar(0.5)
      mid.y += sag
      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2)

      const lineColor =
        bridge.bridge_type === 'sky_ferry'
          ? '#7be8ff'
          : bridge.bridge_type === 'lantern_chain'
            ? '#ffd27a'
            : '#d99e63'

      // Glowing suspension arc
      const arcPts = curve.getPoints(28)
      const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts)
      const arcMat = new THREE.LineBasicMaterial({
        color: lineColor,
        transparent: true,
        opacity: bridge.bridge_type === 'sky_ferry' ? 0.52 : 0.85,
      })
      this.socialGroup.add(new THREE.Line(arcGeo, arcMat))

      if (bridge.bridge_type === 'timber') {
        const planks = Math.min(22, Math.max(8, Math.floor(dist / 2.2)))
        const plankMat = new THREE.MeshStandardMaterial({ color: '#8f623e', roughness: 0.85 })
        for (let i = 1; i < planks; i++) {
          const t = i / planks
          const pt = curve.getPoint(t)
          const tan = curve.getTangent(t)
          const plank = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.16, 0.55), plankMat)
          plank.position.copy(pt)
          plank.lookAt(pt.clone().add(tan))
          this.socialGroup.add(plank)
        }
      } else if (bridge.bridge_type === 'lantern_chain') {
        const count = Math.min(16, Math.max(6, Math.floor(dist / 3.2)))
        for (let i = 1; i < count; i++) {
          const pt = curve.getPoint(i / count)
          const orb = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: this.TEX.glow,
              color: i % 2 === 0 ? '#ffd878' : '#7be8ff',
              transparent: true,
              opacity: 0.9,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          )
          orb.position.copy(pt)
          orb.scale.setScalar(1.65)
          this.socialGroup.add(orb)
        }
      }

      // Sky Ferry & Lantern Chain both get an animated mini shuttle airship patrolling between the two worlds!
      if (bridge.bridge_type === 'sky_ferry' || bridge.bridge_type === 'lantern_chain') {
        const shuttle = buildMiniSkyShuttle(bridge.bridge_type === 'sky_ferry' ? '#58c9ff' : '#f2c27b', this.TEX)
        shuttle.scale.setScalar(bridge.bridge_type === 'sky_ferry' ? 1.35 : 0.95)
        this.socialGroup.add(shuttle)
        this.shuttles.push({
          mesh: shuttle,
          curve,
          speed: bridge.bridge_type === 'sky_ferry' ? 0.11 : 0.075,
          phase: idx * 0.37,
        })
      }
    })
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
    for (const ring of this.guildRings) {
      ring.rotation.z -= dt * 0.25
    }
    for (const s of this.shuttles) {
      // Smooth ping-pong travel along the Bezier sky bridge
      const cycle = (elapsed * s.speed + s.phase) % 2
      const forward = cycle < 1
      const t = forward ? cycle : 2 - cycle
      const pos = s.curve.getPoint(t)
      const nextT = Math.max(0, Math.min(1, t + (forward ? 0.02 : -0.02)))
      const ahead = s.curve.getPoint(nextT)
      s.mesh.position.set(pos.x, pos.y + Math.sin(elapsed * 2.4 + s.phase * 6) * 0.28, pos.z)
      s.mesh.lookAt(ahead.x, ahead.y, ahead.z)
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
