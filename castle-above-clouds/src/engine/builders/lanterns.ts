import * as THREE from 'three'
import type { GuestLantern, LanternRow } from '../../sql/types'
import { lightColor } from '../colors'
import { disposeObject3D } from '../dispose'
import { mesh } from '../geometry'
import type { MaterialBundle } from '../materials'
import type { TextureBundle } from '../textures'

export function makeLanternMesh(
  style: string,
  mats: MaterialBundle,
  TEX: TextureBundle,
): { group: THREE.Group; glass: THREE.MeshBasicMaterial; halo: THREE.Sprite; core: THREE.Sprite } {
  const g = new THREE.Group()
  const glass = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })
  const body = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.17, 24), glass, false, false)
  g.add(body)

  const cap = mesh(new THREE.ConeGeometry(0.12, 0.11, 24), mats.iron, true, false)
  cap.position.y = 0.14
  g.add(cap)

  const foot = mesh(new THREE.CylinderGeometry(0.095, 0.08, 0.035, 24), mats.iron, false, false)
  foot.position.y = -0.1
  g.add(foot)

  if (style === 'hang') {
    const ch = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 4), mats.iron, false, false)
    ch.position.y = 0.44
    g.add(ch)
  } else if (style === 'wall') {
    const arm = mesh(new THREE.BoxGeometry(0.03, 0.03, 0.22), mats.iron, false, false)
    arm.position.set(0, 0.2, -0.11)
    g.add(arm)
  } else if (style === 'post') {
    const p = mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.1, 16), mats.woodDark)
    p.position.y = -0.65
    g.add(p)
  }

  const core = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: TEX.glow,
      color: '#ffffff',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  )
  core.scale.setScalar(0.34)
  g.add(core)

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: TEX.glow,
      color: '#ffb46a',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  halo.scale.setScalar(1.15)
  g.add(halo)

  g.traverse((o) => {
    o.userData.lampPart = true
  })

  return { group: g, glass, halo, core }
}

export interface DataLanternEntity {
  id: number
  row: LanternRow
  group: THREE.Group
  glass: THREE.MeshBasicMaterial
  halo: THREE.Sprite
  core: THREE.Sprite
  col: THREE.Color
  colFrom?: THREE.Color
  colTo?: THREE.Color | null
  colT?: number
  slot: THREE.Object3D
  island: THREE.Group
  proxy: THREE.Mesh
  cur: number
  spawn: number
  dying: boolean
  dieT: number
  burstDone: boolean
  phase: number
  boost: number
  dim: boolean
  lightSlot: { light: THREE.PointLight; owner: DataLanternEntity | null } | null
}

export interface GuestLanternMeshItem {
  data: GuestLantern
  group: THREE.Group
  proxy: THREE.Mesh
  halo: THREE.Sprite
  tierScale: number
  baseRadius: number
  baseHeight: number
  angle: number
  spawn: number
}

export class GuestLanternSystem {
  readonly group = new THREE.Group()
  readonly items = new Map<string, GuestLanternMeshItem>()
  readonly pickables: THREE.Mesh[] = []

  constructor(
    scene: THREE.Scene,
    private TEX: TextureBundle,
  ) {
    scene.add(this.group)
  }

  sync(lanterns: GuestLantern[], animateNew = true) {
    const nextIds = new Set(lanterns.map((l) => l.id))
    for (const [id, item] of this.items) {
      if (!nextIds.has(id)) {
        this.group.remove(item.group)
        disposeObject3D(item.group, { sharedTextures: this.TEX.sharedSet })
        const idx = this.pickables.indexOf(item.proxy)
        if (idx >= 0) this.pickables.splice(idx, 1)
        this.items.delete(id)
      }
    }

    lanterns.forEach((data, idx) => {
      if (this.items.has(data.id)) return
      const tier = data.tier ?? 'standard'
      const tierScale = tier === 'dragon' ? 1.48 : tier === 'fireworks' ? 1.24 : tier === 'golden' ? 1.15 : 1.0
      const colHex =
        tier === 'golden'
          ? '#ffd966'
          : tier === 'fireworks'
            ? '#ff7be5'
            : tier === 'dragon'
              ? '#b48cff'
              : lightColor(data.color).hex
      const col = new THREE.Color(colHex)
      const g = new THREE.Group()

      // Traditional floating sky paper lantern silhouette (enhanced for paid tiers)
      const paper = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24 * tierScale, 0.18 * tierScale, 0.44 * tierScale, 32),
        new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(tier === 'standard' ? 1.35 : 1.65), toneMapped: false }),
      )
      g.add(paper)

      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.18 * tierScale, 0.018 * tierScale, 8, 36),
        new THREE.MeshBasicMaterial({ color: tier === 'standard' ? '#3b2416' : '#ffd86b' }),
      )
      rim.rotation.x = Math.PI / 2
      rim.position.y = -0.22 * tierScale
      g.add(rim)

      if (tier !== 'standard') {
        const crownRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.38 * tierScale, 0.018, 10, 42),
          new THREE.MeshBasicMaterial({ color: colHex, toneMapped: false }),
        )
        crownRing.rotation.x = Math.PI / 2.6
        g.add(crownRing)
      }
      if (tier === 'fireworks' || tier === 'dragon') {
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2
          const spark = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.06 * tierScale, 0),
            new THREE.MeshBasicMaterial({ color: '#fff3a8', toneMapped: false }),
          )
          spark.position.set(Math.cos(a) * 0.52 * tierScale, Math.sin(k * 1.3) * 0.25, Math.sin(a) * 0.52 * tierScale)
          g.add(spark)
        }
      }

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.TEX.glow,
          color: colHex,
          transparent: true,
          opacity: tier === 'standard' ? 0.72 : 0.9,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      )
      halo.scale.setScalar(1.85 * tierScale)
      g.add(halo)

      const proxy = new THREE.Mesh(
        new THREE.SphereGeometry(0.45, 8, 6),
        new THREE.MeshBasicMaterial({ visible: false }),
      )
      proxy.userData.guestLanternId = data.id
      g.add(proxy)
      this.pickables.push(proxy)

      const baseRadius = 11.5 + (idx % 5) * 1.75
      const rawHeight = Number(data.orbit_height)
      const baseHeight = Number.isFinite(rawHeight) && rawHeight > 0 ? Math.min(30, rawHeight) : 5.2 + (idx % 4) * 1.4
      const rawAngle = Number(data.orbit_angle)
      const angle = Number.isFinite(rawAngle) ? rawAngle : idx * 1.35

      g.position.set(Math.cos(angle) * baseRadius, animateNew ? -2 : baseHeight, Math.sin(angle) * baseRadius)
      this.group.add(g)

      this.items.set(data.id, {
        data,
        group: g,
        proxy,
        halo,
        tierScale,
        baseRadius,
        baseHeight,
        angle,
        spawn: animateNew ? 0 : 1,
      })
    })
  }

  update(dt: number, elapsed: number) {
    for (const item of this.items.values()) {
      if (item.spawn < 1) item.spawn = Math.min(1, item.spawn + dt * 0.45)
      item.angle += dt * 0.08
      const riseY = -2 + (item.baseHeight + 2) * (1 - Math.pow(1 - item.spawn, 3))
      const bob = Math.sin(elapsed * 1.2 + item.angle * 3) * 0.35
      item.group.position.set(
        Math.cos(item.angle) * item.baseRadius,
        riseY + bob,
        Math.sin(item.angle) * item.baseRadius,
      )
      item.group.rotation.y = -item.angle
      const pulse = 1 + Math.sin(elapsed * 4.2 + item.angle * 5) * 0.08
      item.halo.scale.setScalar(1.85 * item.tierScale * pulse)
    }
  }

  dispose() {
    for (const item of this.items.values()) {
      this.group.remove(item.group)
      disposeObject3D(item.group, { sharedTextures: this.TEX.sharedSet })
    }
    this.items.clear()
    this.pickables.length = 0
    this.group.parent?.remove(this.group)
  }
}
