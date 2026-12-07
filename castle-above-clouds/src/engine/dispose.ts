import * as THREE from 'three'

export interface DisposeObjectOptions {
  sharedMaterials?: ReadonlySet<THREE.Material>
  sharedTextures?: ReadonlySet<THREE.Texture>
  onDisposeMaterial?: (material: THREE.Material) => void
}

const TEXTURE_SLOTS = [
  'map',
  'emissiveMap',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'lightMap',
  'specularMap',
] as const

/**
 * Recursively disposes geometries, non-shared materials, and non-shared textures
 * belonging to a Three.js Object3D subtree. Safe against shared geometries/materials
 * within the same subtree via deduplication sets.
 */
export function disposeObject3D(root: THREE.Object3D, opts: DisposeObjectOptions = {}): void {
  const seenGeo = new Set<THREE.BufferGeometry>()
  const seenMat = new Set<THREE.Material>()
  const seenTex = new Set<THREE.Texture>()

  const disposeMat = (m: THREE.Material) => {
    if (!m || seenMat.has(m) || opts.sharedMaterials?.has(m)) return
    seenMat.add(m)
    const rec = m as unknown as Record<string, unknown>
    for (const slot of TEXTURE_SLOTS) {
      const tex = rec[slot]
      if (tex instanceof THREE.Texture && !seenTex.has(tex) && !opts.sharedTextures?.has(tex)) {
        seenTex.add(tex)
        tex.dispose()
      }
    }
    opts.onDisposeMaterial?.(m)
    m.dispose()
  }

  root.traverse((obj) => {
    const anyObj = obj as unknown as {
      isSprite?: boolean
      geometry?: THREE.BufferGeometry
      material?: THREE.Material | THREE.Material[]
    }
    // THREE.Sprite instances share one global module-scoped BufferGeometry in three.js;
    // disposing it would evict GPU buffers/VAOs for every active sprite (clouds, halos, etc.).
    if (!anyObj.isSprite && anyObj.geometry && typeof anyObj.geometry.dispose === 'function' && !seenGeo.has(anyObj.geometry)) {
      seenGeo.add(anyObj.geometry)
      anyObj.geometry.dispose()
    }
    if (anyObj.material) {
      if (Array.isArray(anyObj.material)) {
        for (const m of anyObj.material) disposeMat(m)
      } else {
        disposeMat(anyObj.material)
      }
    }
  })
}
