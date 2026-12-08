import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { catalogDescription, catalogName } from '../i18n/content'
import { buildBuildingMesh } from './builders/buildings'
import { buildDecorationMesh } from './builders/decorations'
import {
  ALL_CATALOG_ITEMS,
  BUILDING_CATALOG,
  CASTLE_DECOR_CATALOG,
  LIVING_CATALOG,
  NATURE_CATALOG,
  findCatalogItem,
} from './catalog'
import type { MaterialBundle } from './materials'
import type { TextureBundle } from './textures'

function createMockMaterials(): MaterialBundle {
  const std = new THREE.MeshStandardMaterial()
  const phys = new THREE.MeshPhysicalMaterial()
  const basic = new THREE.MeshBasicMaterial()
  const line = new THREE.LineBasicMaterial()
  const sharedSet = new Set<THREE.Material>([std, phys, basic, line])
  return {
    plaster: std,
    plasterWarm: std,
    stone: std,
    stoneDark: std,
    wood: std,
    woodDark: std,
    iron: std,
    brass: std,
    grass: std,
    path: std,
    rock: std,
    root: std,
    flag: std,
    awning: std,
    flower: std,
    sakura: std,
    leaf: std,
    pine: std,
    door: std,
    shutter: std,
    sail: std,
    water: phys,
    glass: std,
    stringBulb: basic,
    wire: line,
    windowMat: basic,
    sharedSet,
    createRoofMaterial: () => new THREE.MeshPhysicalMaterial(),
    updateRoofMaterial: () => {},
    releaseRoofMaterial: () => {},
    updateDynamicMaterials: () => {},
    setSnowFactor: () => {},
    dispose: () => {},
  }
}

function createMockTextures(): TextureBundle {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1) as unknown as THREE.CanvasTexture
  return {
    plaster: tex,
    stone: tex,
    wood: tex,
    grass: tex,
    rock: tex,
    roof: tex,
    window: tex,
    water: tex,
    awning: tex,
    glow: tex,
    cloud: tex,
    moon: tex,
    snow: tex,
    sharedSet: new Set([tex]),
    dispose: () => {},
  }
}

describe('Expanded Building & Decoration Catalog', () => {
  it('exposes unique keys, TH/EN copy, and expanded item counts across all categories', () => {
    expect(BUILDING_CATALOG.length).toBeGreaterThanOrEqual(23)
    expect(NATURE_CATALOG.length).toBeGreaterThanOrEqual(13)
    expect(CASTLE_DECOR_CATALOG.length).toBeGreaterThanOrEqual(14)
    expect(LIVING_CATALOG.length).toBeGreaterThanOrEqual(7)
    expect(ALL_CATALOG_ITEMS.length).toBeGreaterThanOrEqual(65)

    const seen = new Set<string>()
    for (const item of ALL_CATALOG_ITEMS) {
      const key = `${item.category}:${item.kind}`
      expect(seen.has(key)).toBe(false)
      seen.add(key)
      expect(findCatalogItem(item.category, item.kind)).toBe(item)
      expect(catalogName(item, 'th').length).toBeGreaterThan(0)
      expect(catalogName(item, 'en').length).toBeGreaterThan(0)
      expect(catalogDescription(item, 'th').length).toBeGreaterThan(0)
      expect(catalogDescription(item, 'en').length).toBeGreaterThan(0)
    }
  })

  it('builds valid 3D meshes and animators for every building and decoration without throwing', () => {
    const mats = createMockMaterials()
    const TEX = createMockTextures()

    for (const item of BUILDING_CATALOG) {
      const roofMat = mats.createRoofMaterial(item.defaultColor)
      const built = buildBuildingMesh(
        {
          id: 1,
          island_id: 1,
          name: item.label,
          type: item.kind,
          roof_color: item.defaultColor,
          occupied: 1,
          x: 0,
          z: 0,
          rot_y: 0,
          scale: 1,
        },
        {
          mats,
          getRoofMaterial: () => roofMat,
          registerFlag: () => {},
          registerAnimator: (fn) => {
            fn(0.016, 1.5, 1.0)
            return () => {}
          },
        },
        () => true,
      )
      expect(built.group.children.length).toBeGreaterThan(0)
      built.cleanupAnimators.forEach((fn) => fn())
    }

    for (const item of ALL_CATALOG_ITEMS.filter((i) => i.category === 'decoration')) {
      const built = buildDecorationMesh(
        {
          id: 2,
          island_id: 1,
          kind: item.kind,
          color: item.defaultColor,
          x: 0,
          z: 0,
          y_offset: 0,
          rot_y: 0,
          scale: 1,
        },
        {
          mats,
          TEX,
          registerAnimator: (fn) => {
            fn(0.016, 1.5, 1.0)
            return () => {}
          },
        },
      )
      expect(built.group.children.length).toBeGreaterThan(0)
      built.cleanupAnimators.forEach((fn) => fn())
    }
  })
})
