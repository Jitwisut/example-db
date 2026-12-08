import * as THREE from 'three'
import { buildBuildingMesh } from './builders/buildings'
import { buildDecorationMesh } from './builders/decorations'
import { makeLanternMesh } from './builders/lanterns'
import type { CatalogItem } from './catalog'
import { lightColor } from './colors'
import { disposeObject3D } from './dispose'
import { type MaterialBundle, createMaterials } from './materials'
import { type TextureBundle, createTextures } from './textures'

/**
 * Offscreen Three.js miniature renderer that generates crisp isometric 3D
 * previews for every building, decoration, and lantern in the Build Drawer.
 * Reuses a single small WebGLRenderer (176×176) and caches data URLs in memory.
 */
interface ThumbRuntime {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  TEX: TextureBundle
  mats: MaterialBundle
  stage: THREE.Group
}

const CACHE = new Map<string, string>()
let runtime: ThumbRuntime | null = null
let idleTimer: ReturnType<typeof setTimeout> | null = null
let webglUnavailable = false

export function disposeCatalogThumbnailRuntime(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer)
    idleTimer = null
  }
  if (!runtime) return
  const rt = runtime
  runtime = null
  rt.stage.clear()
  rt.mats.dispose()
  rt.TEX.dispose()
  rt.renderer.dispose()
}

function scheduleIdleRelease(): void {
  if (idleTimer !== null) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    idleTimer = null
    disposeCatalogThumbnailRuntime()
  }, 4000)
}

function ensureRuntime(): ThumbRuntime | null {
  if (runtime) return runtime
  if (webglUnavailable || typeof document === 'undefined') return null
  try {
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    })
    renderer.setPixelRatio(1)
    renderer.setSize(176, 176)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.28
    renderer.setClearColor(0x000000, 0)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200)

    // Warm medieval daylight studio rig matching parchment card surfaces
    const hemi = new THREE.HemisphereLight('#fff5e2', '#6a5b4e', 1.45)
    scene.add(hemi)

    const key = new THREE.DirectionalLight('#fff2d6', 2.2)
    key.position.set(10, 16, 12)
    scene.add(key)

    const fill = new THREE.DirectionalLight('#b7d2f2', 0.95)
    fill.position.set(-12, 8, -8)
    scene.add(fill)

    const rim = new THREE.DirectionalLight('#f4c884', 0.65)
    rim.position.set(0, 6, -14)
    scene.add(rim)

    const stage = new THREE.Group()
    scene.add(stage)

    const TEX = createTextures(1)
    const mats = createMaterials(TEX)

    runtime = { renderer, scene, camera, TEX, mats, stage }
    return runtime
  } catch {
    webglUnavailable = true
    return null
  }
}

export function getCatalogThumbKey(item: Pick<CatalogItem, 'category' | 'kind' | 'defaultColor'>, colorOverride?: string): string {
  const col = colorOverride || item.defaultColor || 'default'
  return `${item.category}:${item.kind}:${col}`
}

export function getCachedCatalogThumbnail(item: Pick<CatalogItem, 'category' | 'kind' | 'defaultColor'>, colorOverride?: string): string | null {
  return CACHE.get(getCatalogThumbKey(item, colorOverride)) ?? null
}

export function renderCatalogThumbnail(item: CatalogItem, colorOverride?: string): string | null {
  const key = getCatalogThumbKey(item, colorOverride)
  const hit = CACHE.get(key)
  if (hit) return hit

  const rt = ensureRuntime()
  if (!rt) return null
  scheduleIdleRelease()

  const color = colorOverride || item.defaultColor
  rt.stage.clear()

  let grp: THREE.Group | undefined
  const extraMats: THREE.Material[] = []

  try {
    if (item.category === 'building') {
      const roofMat = rt.mats.createRoofMaterial(color)
      extraMats.push(roofMat)
      const built = buildBuildingMesh(
        {
          id: 1,
          island_id: 1,
          name: item.label,
          type: item.kind,
          roof_color: color,
          occupied: 1,
          x: 0,
          z: 0,
          rot_y: 0,
          scale: 1,
        },
        {
          mats: rt.mats,
          getRoofMaterial: () => roofMat,
          registerFlag: () => {},
          registerAnimator: () => () => {},
        },
        () => true,
      )
      grp = built.group
      // Add warm parchment-friendly window panes
      const winMat = new THREE.MeshBasicMaterial({
        map: rt.TEX.window,
        color: '#ffcf7d',
        toneMapped: false,
      })
      extraMats.push(winMat)
      const markers: THREE.Object3D[] = []
      grp.traverse((o) => {
        if (o.userData.win) markers.push(o)
      })
      for (const m of markers) {
        const w = m.userData.win as { w: number; h: number }
        const quad = new THREE.Mesh(new THREE.PlaneGeometry(w.w, w.h), winMat)
        quad.position.copy(m.position)
        quad.rotation.copy(m.rotation)
        m.parent?.add(quad)
      }
      // Slight 3/4 showcase rotation
      grp.rotation.y = item.kind === 'wall' ? Math.PI * 0.22 : Math.PI * 0.16
    } else if (item.category === 'decoration') {
      const built = buildDecorationMesh(
        {
          id: 1,
          island_id: 1,
          kind: item.kind,
          color,
          x: 0,
          z: 0,
          y_offset: 0,
          rot_y: 0,
          scale: 1,
        },
        {
          mats: rt.mats,
          TEX: rt.TEX,
          registerAnimator: () => () => {},
        },
      )
      grp = built.group
      grp.rotation.y = Math.PI * 0.18
    } else {
      const made = makeLanternMesh('post', rt.mats, rt.TEX)
      const col = new THREE.Color(lightColor(color).hex)
      made.glass.color.copy(col).multiplyScalar(1.6)
      made.halo.material.color.copy(col)
      made.core.material.color.copy(col)
      extraMats.push(made.glass, made.halo.material, made.core.material)
      grp = new THREE.Group()
      grp.add(made.group)
    }

    rt.stage.add(grp)
    rt.stage.updateWorldMatrix(true, true)

    // Compute tight bounding box (ignoring invisible helper/anchor markers & huge sky beams)
    const box = new THREE.Box3()
    grp.traverse((obj) => {
      if (obj.userData?.ignoreThumbBounds) return
      const m = obj as THREE.Mesh
      if ((m.isMesh || (obj as THREE.Points).isPoints) && obj.visible) {
        box.expandByObject(obj)
      }
    })
    if (box.isEmpty()) {
      box.setFromObject(grp)
    }

    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    grp.position.sub(center)

    // Guard against huge ring/orbit radii overpowering the frame
    const maxDim = Math.max(size.x, size.y, size.z, 0.8)
    const fovRad = (rt.camera.fov * Math.PI) / 180
    const dist = (maxDim * 0.56) / Math.tan(fovRad / 2) * 1.18

    // Crisp isometric 3/4 view angle matching illustrated fantasy cards
    const dir = new THREE.Vector3(0.68, 0.52, 0.78).normalize()
    rt.camera.position.copy(dir.multiplyScalar(dist))
    rt.camera.lookAt(0, -maxDim * 0.03, 0)
    rt.camera.near = Math.max(0.05, dist * 0.05)
    rt.camera.far = Math.max(100, dist * 6)
    rt.camera.updateProjectionMatrix()

    rt.renderer.render(rt.scene, rt.camera)
    const url = rt.renderer.domElement.toDataURL('image/png')
    CACHE.set(key, url)
    return url
  } catch {
    return null
  } finally {
    rt.stage.clear()
    if (grp) {
      disposeObject3D(grp, {
        sharedMaterials: rt.mats.sharedSet,
        sharedTextures: rt.TEX.sharedSet,
        onDisposeMaterial: rt.mats.releaseRoofMaterial,
      })
    }
    for (const m of extraMats) {
      rt.mats.releaseRoofMaterial(m)
      m.dispose()
    }
  }
}
