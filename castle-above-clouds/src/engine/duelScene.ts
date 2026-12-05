import * as THREE from 'three'
import type { WorldSnapshot } from '../sql/types'
import { buildBuildingMesh } from './builders/buildings'
import { buildDecorationMesh } from './builders/decorations'
import { buildIslandEntity, findFreeIslandSpot, rimRadiusAt } from './builders/islands'
import { makeLanternMesh } from './builders/lanterns'
import { findCatalogItem } from './catalog'
import { lightColor } from './colors'
import type { MaterialBundle } from './materials'
import type { TextureBundle } from './textures'

export const DUEL_OFFSET_X = 28

/**
 * Renders two full-detail player worlds side-by-side inside a single WebGL scene
 * for the Anonymous Blind 1v1 Cloud Duel (/duel).
 */
export class DuelSceneManager {
  readonly root = new THREE.Group()
  private cleanups: (() => void)[] = []
  private animators = new Set<(dt: number, elapsed: number, wind: number) => void>()

  constructor(
    private scene: THREE.Scene,
    private mats: MaterialBundle,
    private TEX: TextureBundle,
  ) {
    this.root.visible = false
    this.scene.add(this.root)
  }

  clear() {
    this.cleanups.forEach((fn) => fn())
    this.cleanups = []
    this.animators.clear()
    this.root.clear()
    this.root.visible = false
  }

  loadPair(snapA: WorldSnapshot, snapB: WorldSnapshot) {
    this.clear()
    this.root.visible = true
    this.mountContender(snapA, -DUEL_OFFSET_X)
    this.mountContender(snapB, DUEL_OFFSET_X)
  }

  private mountContender(snap: WorldSnapshot, offsetX: number) {
    const container = new THREE.Group()
    container.position.set(offsetX, 0, 0)
    this.root.add(container)

    const activeBiome = snap.meta.biome ?? 'meadow'
    const islandMap = new Map<number, ReturnType<typeof buildIslandEntity>>()
    const rawIslands = snap.islands.slice(0, 6)
    for (const isl of rawIslands) {
      const pos =
        isl.x !== null && isl.z !== null
          ? { x: Number(isl.x) * 0.85, z: Number(isl.z) * 0.85 }
          : findFreeIslandSpot(isl.id, [...islandMap.values()], Number(isl.radius) || 5.2)
      const ent = buildIslandEntity(isl, pos, this.mats, false, activeBiome)
      container.add(ent.group)
      islandMap.set(isl.id, ent)
    }
    // Normalize vertical offset around y = 0 so high-Elo and low-Elo contenders sit dead-center side-by-side
    const builtIslands = [...islandMap.values()]
    if (builtIslands.length > 0) {
      const avgY = builtIslands.reduce((acc, e) => acc + e.baseY, 0) / builtIslands.length
      for (const ent of builtIslands) {
        ent.group.position.y = Math.max(-5, Math.min(5, ent.baseY - avgY))
      }
    }

    const bPositions = new Map<number, { group: THREE.Group; islandGroup: THREE.Group; slots: THREE.Object3D[] }>()
    for (const b of snap.buildings) {
      const isl = islandMap.get(b.island_id)
      if (!isl) continue
      const roofMat = this.mats.createRoofMaterial(b.roof_color)
      const built = buildBuildingMesh(
        b,
        {
          mats: this.mats,
          getRoofMaterial: () => roofMat,
          registerFlag: () => {},
          registerAnimator: (fn) => {
            this.animators.add(fn)
            return () => this.animators.delete(fn)
          },
        },
        () => Boolean(b.occupied),
      )
      this.cleanups.push(...built.cleanupAnimators)
      const x = b.x !== null ? Number(b.x) : Math.cos(b.id * 2.1) * 2.4
      const z = b.z !== null ? Number(b.z) : Math.sin(b.id * 2.1) * 2.4
      built.group.position.set(x, 0, z)
      built.group.rotation.y = Number(b.rot_y) || 0
      built.group.scale.setScalar(Number(b.scale) || 1)
      isl.group.add(built.group)

      // Light up window quads simply for crisp glow in duel view
      const winMat = new THREE.MeshBasicMaterial({
        map: this.TEX.window,
        color: b.occupied ? '#ffca7a' : '#2a221d',
        toneMapped: false,
      })
      const slots: THREE.Object3D[] = []
      const winMarkers: THREE.Object3D[] = []
      built.group.traverse((o) => {
        if (o.userData.slot) slots.push(o)
        if (o.userData.win) winMarkers.push(o)
      })
      for (const o of winMarkers) {
        const w = o.userData.win as { w: number; h: number }
        const quad = new THREE.Mesh(new THREE.PlaneGeometry(w.w, w.h), winMat)
        quad.position.copy(o.position)
        quad.rotation.copy(o.rotation)
        o.parent?.add(quad)
      }
      bPositions.set(b.id, { group: built.group, islandGroup: isl.group, slots })
    }

    for (const d of snap.decorations) {
      const isl = islandMap.get(d.island_id)
      if (!isl) continue
      const built = buildDecorationMesh(d, {
        mats: this.mats,
        TEX: this.TEX,
        registerAnimator: (fn) => {
          this.animators.add(fn)
          return () => this.animators.delete(fn)
        },
      })
      this.cleanups.push(...built.cleanupAnimators)
      const cat = findCatalogItem('decoration', d.kind)
      let x = d.x
      let z = d.z
      let rotY = Number(d.rot_y) || 0
      let yOffset = Number(d.y_offset) || 0
      if (x === null || z === null) {
        if (cat?.edgeSnap) {
          const a = (d.id * 2.1) % (Math.PI * 2)
          const rim = rimRadiusAt(isl.rad, a) * 0.88
          x = Math.cos(a) * rim
          z = Math.sin(a) * rim
          rotY = Math.atan2(x, z)
        } else if (cat?.airborne) {
          x = 0
          z = 0
          if (!yOffset) yOffset = 8.5
        } else {
          x = Math.cos(d.id * 1.9) * 3.2
          z = Math.sin(d.id * 1.9) * 3.2
        }
      }
      built.group.position.set(Number(x), yOffset, Number(z))
      built.group.rotation.y = rotY
      built.group.scale.setScalar(Number(d.scale) || 1)
      isl.group.add(built.group)
    }

    for (const l of snap.lanterns) {
      if (!l.active) continue
      const bEnt = l.building_id !== null ? bPositions.get(l.building_id) : null
      const isl = l.island_id !== null ? islandMap.get(l.island_id) : null
      const hostGroup = bEnt?.islandGroup ?? isl?.group
      if (!hostGroup) continue
      const made = makeLanternMesh(bEnt ? 'wall' : 'post', this.mats, this.TEX)
      const col = new THREE.Color(lightColor(l.color).hex)
      made.glass.color.copy(col).multiplyScalar(1.8)
      made.halo.material.color.copy(col)
      made.group.scale.setScalar(1.3)
      if (bEnt && bEnt.slots[0]) {
        bEnt.islandGroup.updateWorldMatrix(true, true)
        made.group.position.copy(
          bEnt.islandGroup.worldToLocal(bEnt.slots[0].getWorldPosition(new THREE.Vector3())),
        )
      } else {
        made.group.position.set(Number(l.x ?? 1.8), 1.2, Number(l.z ?? 1.2))
      }
      hostGroup.add(made.group)
    }
  }

  update(dt: number, elapsed: number, wind: number) {
    if (!this.root.visible) return
    for (const fn of this.animators) fn(dt, elapsed, wind)
  }
}
