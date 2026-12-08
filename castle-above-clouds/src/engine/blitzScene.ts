import * as THREE from 'three'
import type { BlitzPlayer } from '../sql/types'
import { capShapeGeometry, islandBodyGeometry, outline } from './builders/islands'
import { lightColor } from './colors'
import { disposeObject3D } from './dispose'
import { box, cone, cyl, mesh } from './geometry'
import type { MaterialBundle } from './materials'
import type { TextureBundle } from './textures'

interface RivalVisual {
  playerId: string
  revision: number
  group: THREE.Group
  content: THREE.Group
  basePos: THREE.Vector3
  phase: number
  popT: number
}

const RIVAL_RING_RADIUS = 32

/**
 * Renders live opponent islands orbiting in a panoramic ring around the player's
 * editable island at (0, 0, 0) during 10-Minute Sky Blitz (/blitz).
 */
export class BlitzSceneManager {
  readonly root = new THREE.Group()
  private rivals = new Map<string, RivalVisual>()
  private arenaRing: THREE.Mesh | null = null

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
    this.root.clear()
    this.rivals.clear()
    this.arenaRing = null
    this.root.visible = false
  }

  dispose() {
    this.clear()
    this.scene.remove(this.root)
  }

  private ensureArenaRing() {
    if (this.arenaRing) return
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(RIVAL_RING_RADIUS, 0.09, 6, 96),
      new THREE.MeshBasicMaterial({
        color: '#7be8ff',
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    )
    ring.rotation.x = Math.PI / 2
    ring.position.y = -1.2
    this.root.add(ring)
    this.arenaRing = ring
  }

  private buildMiniIslandContent(player: BlitzPlayer): THREE.Group {
    const g = new THREE.Group()
    const snap = player.snapshot
    const finite = (v: unknown, fb: number) => {
      const n = Number(v)
      return Number.isFinite(n) ? n : fb
    }
    const clampScale = (v: unknown) => Math.max(0.2, Math.min(4.0, finite(v, 1)))
    const mainIsl = snap.islands[0] ?? { id: 1, radius: 6.2, seed: 303 }
    const r = Math.max(3.6, Math.min(7.0, finite(mainIsl.radius, 6.2) * 0.85))
    const seed = finite(mainIsl.seed, 303)
    const rad = outline(r, seed, 72)

    g.add(mesh(islandBodyGeometry(r * 1.12, seed, rad), this.mats.rock, false, false))
    const cap = mesh(capShapeGeometry(rad), this.mats.grass, false, false)
    cap.position.y = 0.02
    g.add(cap)

    // Render opponent's buildings live!
    snap.buildings.slice(0, 18).forEach((b, idx) => {
      const bx = b.x !== null && Number.isFinite(Number(b.x)) ? Number(b.x) * 0.82 : Math.cos(idx * 2.1) * r * 0.45
      const bz = b.z !== null && Number.isFinite(Number(b.z)) ? Number(b.z) * 0.82 : Math.sin(idx * 2.1) * r * 0.45
      const rMat = this.mats.createRoofMaterial(b.roof_color)
      const type = String(b.type).toLowerCase()
      const bg = new THREE.Group()
      bg.position.set(bx, 0, bz)
      bg.rotation.y = finite(b.rot_y, 0)
      bg.scale.setScalar(clampScale(b.scale))

      if (type === 'keep' || type === 'cathedral') {
        bg.add(box(2.2, 3.4, 2.2, this.mats.plaster, 0, 1.7, 0, false))
        bg.add(cone(1.75, 3.6, rMat, 0, 5.2, 0, 10))
      } else if (
        type === 'tower' ||
        type === 'observatory' ||
        type === 'windmill' ||
        type === 'clock_tower' ||
        type === 'wizard_tower' ||
        type === 'lighthouse' ||
        type === 'pagoda'
      ) {
        bg.add(cyl(0.58, 0.68, 3.3, this.mats.plaster, 0, 1.65, 0, 12, false))
        bg.add(cone(0.9, 1.7, rMat, 0, 4.1, 0, 12))
      } else if (
        type === 'gatehouse' ||
        type === 'hall' ||
        type === 'library' ||
        type === 'tavern' ||
        type === 'greenhouse' ||
        type === 'bastion'
      ) {
        bg.add(box(2.1, 1.9, 1.4, this.mats.plasterWarm, 0, 0.95, 0, false))
        bg.add(cone(1.55, 1.35, rMat, 0, 2.55, 0, 4).rotateY(Math.PI / 4))
      } else {
        bg.add(box(1.35, 1.25, 1.15, this.mats.plasterWarm, 0, 0.62, 0, false))
        bg.add(cone(1.1, 0.95, rMat, 0, 1.7, 0, 4).rotateY(Math.PI / 4))
      }
      g.add(bg)
    })

    // Render recognizable silhouettes for opponent's decorations
    snap.decorations.slice(0, 24).forEach((d, idx) => {
      const dx = d.x !== null && Number.isFinite(Number(d.x)) ? Number(d.x) * 0.82 : Math.cos(idx * 1.7 + 0.5) * r * 0.62
      const dz = d.z !== null && Number.isFinite(Number(d.z)) ? Number(d.z) * 0.82 : Math.sin(idx * 1.7 + 0.5) * r * 0.62
      const dy = finite(d.y_offset, 0)
      const colHex = lightColor(d.color).hex

      if (
        d.kind === 'sakura_tree' ||
        d.kind === 'glow_tree' ||
        d.kind === 'pine_tree' ||
        d.kind === 'willow_tree' ||
        d.kind === 'autumn_tree' ||
        d.kind === 'bamboo_grove'
      ) {
        const trunk = cyl(0.14, 0.2, 1.3, this.mats.wood, dx, dy + 0.65, dz, 6, false)
        const crownCol =
          d.kind === 'sakura_tree'
            ? '#f59abf'
            : d.kind === 'autumn_tree'
              ? '#e87a2e'
              : d.kind === 'glow_tree'
                ? colHex
                : '#3f724d'
        const foliage = new THREE.Mesh(
          d.kind === 'pine_tree' ? new THREE.ConeGeometry(0.85, 2.1, 24) : new THREE.SphereGeometry(0.85, 24, 16),
          new THREE.MeshStandardMaterial({
            color: crownCol,
            emissive: d.kind === 'glow_tree' ? crownCol : '#000000',
            emissiveIntensity: d.kind === 'glow_tree' ? 0.5 : 0,
            roughness: 0.75,
          }),
        )
        foliage.position.set(dx, dy + 1.65, dz)
        g.add(trunk, foliage)
      } else if (d.kind === 'waterfall') {
        const wf = new THREE.Mesh(
          new THREE.PlaneGeometry(0.95, 5.2),
          new THREE.MeshBasicMaterial({ color: '#7be8ff', transparent: true, opacity: 0.78, side: THREE.DoubleSide }),
        )
        wf.position.set(dx, -2.5, dz)
        wf.rotation.y = Math.atan2(dx, dz)
        g.add(wf)
      } else if (d.kind === 'airship' || d.kind === 'hot_air_balloon' || d.kind === 'cloud_manta') {
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.75, 24, 16),
          new THREE.MeshStandardMaterial({ color: colHex, roughness: 0.45, emissive: colHex, emissiveIntensity: 0.25 }),
        )
        orb.scale.set(d.kind === 'airship' ? 0.75 : 1, d.kind === 'cloud_manta' ? 0.35 : 0.9, d.kind === 'airship' ? 1.65 : 1)
        orb.position.set(dx, Math.max(4.2, dy), dz)
        g.add(orb)
      } else {
        const crystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.58, 0),
          new THREE.MeshStandardMaterial({
            color: colHex,
            emissive: colHex,
            emissiveIntensity: 0.45,
            roughness: 0.3,
          }),
        )
        crystal.position.set(dx, dy + 0.65, dz)
        g.add(crystal)
      }
    })

    // Ambient lantern aura matching their primary lantern
    const lCol = lightColor(snap.lanterns[0]?.color ?? 'warm').hex
    const aura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.TEX.glow,
        color: lCol,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    aura.position.set(0, 3.2, 0)
    aura.scale.setScalar(r * 2.1)
    g.add(aura)

    return g
  }

  syncPlayers(players: readonly BlitzPlayer[], selfId: string) {
    this.root.visible = true
    this.ensureArenaRing()

    const opponents = players.filter((p) => p.id !== selfId)
    const activeIds = new Set(opponents.map((p) => p.id))

    for (const [id, vis] of this.rivals) {
      if (!activeIds.has(id)) {
        this.root.remove(vis.group)
        this.disposeSubtree(vis.group)
        this.rivals.delete(id)
      }
    }

    const total = Math.max(1, opponents.length)
    opponents.forEach((opp, idx) => {
      // Arrange opponents in a front-back scenic semicircle/ring so player immediately sees them across the sky
      const angle = -Math.PI * 0.85 + (idx / Math.max(1, total)) * Math.PI * 2
      const bx = Math.cos(angle) * RIVAL_RING_RADIUS
      const bz = Math.sin(angle) * RIVAL_RING_RADIUS
      const by = 1.5 + (idx % 2) * 2.2

      const existing = this.rivals.get(opp.id)
      if (!existing) {
        const group = new THREE.Group()
        group.position.set(bx, by, bz)
        const content = this.buildMiniIslandContent(opp)
        group.add(content)
        this.root.add(group)
        this.rivals.set(opp.id, {
          playerId: opp.id,
          revision: opp.revision,
          group,
          content,
          basePos: new THREE.Vector3(bx, by, bz),
          phase: idx * 1.7,
          popT: 1,
        })
      } else {
        existing.basePos.set(bx, by, bz)
        existing.group.position.x = bx
        existing.group.position.z = bz
        if (existing.revision !== opp.revision) {
          existing.group.remove(existing.content)
          this.disposeSubtree(existing.content)
          existing.content = this.buildMiniIslandContent(opp)
          existing.group.add(existing.content)
          existing.revision = opp.revision
          existing.popT = 0 // subtle celebratory bounce when rival places a new piece
        }
      }
    })
  }

  getPlayerPosition(playerId: string, selfId: string): THREE.Vector3 {
    if (playerId === selfId) return new THREE.Vector3(0, 1.5, 0)
    const vis = this.rivals.get(playerId)
    return vis ? vis.group.position.clone() : new THREE.Vector3(0, 1.5, 0)
  }

  update(dt: number, elapsed: number) {
    if (!this.root.visible) return
    if (this.arenaRing) {
      this.arenaRing.rotation.z += dt * 0.03
    }
    for (const vis of this.rivals.values()) {
      vis.group.position.y = vis.basePos.y + Math.sin(elapsed * 0.45 + vis.phase) * 0.35
      if (vis.popT < 1) {
        vis.popT = Math.min(1, vis.popT + dt / 0.42)
        const bounce = 1 + Math.sin(vis.popT * Math.PI) * 0.08
        vis.content.scale.setScalar(bounce)
      } else {
        vis.content.scale.setScalar(1)
      }
    }
  }
}
