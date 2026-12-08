import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import type { QueryPlan } from '../sql/queryPlanner'
import {
  type BlitzPlayer,
  type BuildingRow,
  type DecorationRow,
  type EntitySelection,
  type GuestLantern,
  type IslandRow,
  type LanternRow,
  type MappedTable,
  type QueryResult,
  type RouteRow,
  type SkyBridge,
  type SkyGuild,
  type SkyNode,
  type WeatherPreset,
  type WorldSnapshot,
} from '../sql/types'
import { BlitzSceneManager } from './blitzScene'
import { type AnimatedFlag, buildBuildingMesh } from './builders/buildings'
import { buildChampionCrownMesh, buildDecorationMesh } from './builders/decorations'
import {
  type IslandEntity,
  buildIslandEntity,
  capShapeGeometry,
  findFreeIslandSpot,
  islandBodyGeometry,
  outline,
  rimRadiusAt,
} from './builders/islands'
import { type DataLanternEntity, GuestLanternSystem, makeLanternMesh } from './builders/lanterns'
import { type CatalogItem, findCatalogItem } from './catalog'
import { lightColor, roofHex } from './colors'
import { disposeObject3D } from './dispose'
import { DUEL_OFFSET_X, DuelSceneManager } from './duelScene'
import { altY, mesh } from './geometry'
import { type MaterialBundle, createMaterials } from './materials'
import { clamp01, ease, mulberry32, noise3 } from './noise'
import { SharedSkyManager } from './sharedSky'
import { type TextureBundle, createTextures } from './textures'
import { WeatherSystem } from './weather'
import { type PostcardOptions, recordCanvasReel, renderPostcardDataUrl, renderThumbnailDataUrl } from './capture'

export interface SceneLabelText {
  blitzStats: (buildings: number, decorations: number) => string
  skyMeta: (altitude: number, elo: number) => string
}

const svgIcon = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
const ICON_CROWN = svgIcon(
  '<path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z"/><path d="M5 21h14"/>',
)
const EMOTE_ICONS: Record<string, string> = {
  '✨': svgIcon(
    '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  ),
  '🔥': svgIcon(
    '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  ),
  '🏰': svgIcon(
    '<path d="M22 20v-9H2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2Z"/><path d="M18 11V4H6v7"/><path d="M15 22v-4a3 3 0 0 0-3-3a3 3 0 0 0-3 3v4"/><path d="M22 11V9"/><path d="M2 11V9"/><path d="M6 4V2"/><path d="M18 4V2"/><path d="M10 4V2"/><path d="M14 4V2"/>',
  ),
}
const ICON_SWORDS = svgIcon(
  '<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" x2="19" y1="19" y2="13"/><line x1="16" x2="20" y1="16" y2="20"/><line x1="19" x2="21" y1="21" y2="19"/><polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/><line x1="5" x2="9" y1="14" y2="18"/><line x1="7" x2="4" y1="17" y2="20"/><line x1="3" x2="5" y1="19" y2="21"/>',
)

interface WindowItem {
  batch: WindowBatch
  index: number
  b: number
  base: number
  flick: number
  phase: number
  cur: number
  marker: THREE.Object3D
}

interface WindowBatch {
  inst: THREE.InstancedMesh
  items: WindowItem[]
}

interface BuildingEntity {
  id: number
  row: BuildingRow
  group: THREE.Group
  islandId: number
  islandGroup: THREE.Group
  proxy: THREE.Mesh
  anchor: THREE.Object3D
  slots: THREE.Object3D[]
  windows: WindowItem[]
  winBatch: WindowBatch | null
  flags: AnimatedFlag[]
  cleanupAnimators: (() => void)[]
  size: THREE.Vector3
  spawn: number
}

interface DecorationEntity {
  id: number
  row: DecorationRow
  group: THREE.Group
  islandId: number
  islandGroup: THREE.Group
  proxy: THREE.Mesh
  anchor: THREE.Object3D
  cleanupAnimators: (() => void)[]
  spawn: number
}

interface RouteEntity {
  id: number
  row: RouteRow
  dots: THREE.Points
  anchor: THREE.Vector3
  fromKey: string
  toKey: string
}

export interface PlacementCommitPayload {
  item: CatalogItem
  islandId: number
  x: number
  z: number
  yOffset: number
  rotY: number
  scale: number
  color: string
  movingEntity?: EntitySelection | null
}

export interface SceneCallbacks {
  onSelectEntity?: (selection: EntitySelection | null) => void
  onSelectGuestLantern?: (lantern: GuestLantern | null) => void
  onSelectSkyNode?: (node: SkyNode | null) => void
  onCommitPlacement?: (payload: PlacementCommitPayload) => void
  onPlacementStateChange?: (active: boolean) => void
}

interface ProjectedLabel {
  el: HTMLDivElement
  get: (v: THREE.Vector3) => THREE.Vector3 | null
  cls: string
}

const WARM_WIN = new THREE.Color('#ffbe6b')
const WHITE = new THREE.Color(1, 1, 1)
const LANTERN_SIZE = 1.35
const JOIN_COLORS = ['#f2c27b', '#8fd0e8', '#c7a3d9', '#9bd38a', '#f08f7a', '#e8a6d0', '#a9b9ff', '#e6d96f']

export class CastleSceneController {
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private composer: EffectComposer
  private bloom: UnrealBloomPass
  private TEX: TextureBundle
  private mats: MaterialBundle
  private weather: WeatherSystem
  private guestLanterns: GuestLanternSystem
  private sharedSky: SharedSkyManager
  private duelScene: DuelSceneManager
  private blitzScene: BlitzSceneManager
  private singleRoot = new THREE.Group()
  private championCrown: THREE.Group | null = null
  private sceneMode: 'single' | 'shared_sky' | 'duel' | 'blitz' = 'single'

  private islands = new Map<number, IslandEntity>()
  private buildings = new Map<number, BuildingEntity>()
  private decorations = new Map<number, DecorationEntity>()
  private lanterns = new Map<number, DataLanternEntity>()
  private routes = new Map<number, RouteEntity>()
  private roofMats = new Map<number, THREE.MeshPhysicalMaterial>()
  private roofTweens: { m: THREE.MeshPhysicalMaterial; from: THREE.Color; to: THREE.Color; t: number }[] = []

  private pickables: THREE.Mesh[] = []
  private winBatches: WindowBatch[] = []
  private flags: AnimatedFlag[] = []
  private animators = new Set<(dt: number, elapsed: number, wind: number) => void>()
  private slotUse = new Map<THREE.Object3D, number>()
  private lightPool: { light: THREE.PointLight; owner: DataLanternEntity | null }[] = []
  private lightAssignCounter = 0

  private residentsByBuilding = new Map<number, number[]>()
  private buildingHighlight = new Map<number, 'on' | 'dim'>()
  private residentHighlight = new Set<string>()
  private hoverBuildingId: number | null = null
  private selectedEntity: EntitySelection | null = null
  private selectionRing: THREE.Mesh

  private bursts: { p: THREE.Points; vel: THREE.Vector3[]; t: number; dur: number }[] = []
  private motes: THREE.Points

  // SQL visual overlays
  private vizObjs: THREE.Object3D[] = []
  private vizUpdaters: ((dt: number, elapsed: number) => boolean | void)[] = []
  private labels = new Map<string, ProjectedLabel>()
  private lampTagsVisible = false
  private currentSnapshot: WorldSnapshot | null = null

  // Placement ghost state
  private placingItem: CatalogItem | null = null
  private placingColor = 'red'
  private placingRotY = 0
  private placingScale = 1.0
  private placingMoving: EntitySelection | null = null
  private ghostGroup: THREE.Group | null = null
  private ghostRing: THREE.Mesh | null = null
  private ghostValid = false
  private ghostTarget: { islandId: number; x: number; z: number; yOffset: number; rotY: number } | null = null

  // Camera director
  private heroPos = new THREE.Vector3(19, 11.2, 29)
  private heroTarget = new THREE.Vector3(0, 3.4, 0)
  private worldCenter = new THREE.Vector3(0, 0, 0)
  private worldSpread = 9.0
  private cine:
    | { kind: null }
    | { kind: 'tween'; t: number; dur: number; p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3 }
    | { kind: 'reel'; t: number; dur: number; radius: number; startAngle: number; center: THREE.Vector3 } = { kind: null }
  private orbitEnabled = true
  private lastInputAt = performance.now()
  private drawerOpen = false
  private viewShift = 0

  // Pointer + frame loop
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private downPos: [number, number] | null = null
  private clock = new THREE.Clock()
  private elapsed = 0
  private rafId = 0
  private pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
  private fpsAcc = 0
  private fpsN = 0
  private fpsT = 0
  private tmpColor = new THREE.Color()
  private tmpVec = new THREE.Vector3()
  private disposed = false
  private reducedMotion = false
  private labelText: SceneLabelText = {
    blitzStats: (b, d) => `${b} · ${d}`,
    skyMeta: (alt, elo) => `${alt} m · ${elo} Elo`,
  }

  constructor(
    private canvas: HTMLCanvasElement,
    private labelContainer: HTMLDivElement,
    private callbacks: SceneCallbacks = {},
  ) {
    const initW = Math.max(1, window.innerWidth)
    const initH = Math.max(1, window.innerHeight)
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(this.pixelRatio)
    this.renderer.setSize(initW, initH)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.22
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(40, initW / initH, 0.1, 1200)
    this.camera.position.copy(this.heroPos)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.target.copy(this.heroTarget)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.06
    this.controls.minDistance = 5.5
    this.controls.maxDistance = 95
    this.controls.maxPolarAngle = Math.PI * 0.62
    this.controls.autoRotateSpeed = 0.28
    this.controls.zoomSpeed = 0.75
    this.controls.rotateSpeed = 0.58
    this.controls.addEventListener('start', () => this.interruptCamera())

    this.composer = new EffectComposer(this.renderer)
    // The renderer's `antialias` flag does not apply to post-processing targets,
    // so enable MSAA on them; otherwise every silhouette renders jagged.
    this.composer.renderTarget1.samples = 4
    this.composer.renderTarget2.samples = 4
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(initW, initH),
      0.62,
      0.55,
      0.92,
    )
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())

    this.TEX = createTextures(this.renderer.capabilities.getMaxAnisotropy())
    this.mats = createMaterials(this.TEX)
    this.weather = new WeatherSystem(this.scene, this.renderer, this.bloom, this.mats, this.TEX)
    this.scene.add(this.singleRoot)
    this.guestLanterns = new GuestLanternSystem(this.singleRoot as unknown as THREE.Scene, this.TEX)
    this.sharedSky = new SharedSkyManager(this.scene, this.mats, this.TEX)
    this.duelScene = new DuelSceneManager(this.scene, this.mats, this.TEX)
    this.blitzScene = new BlitzSceneManager(this.scene, this.mats, this.TEX)

    // Light pool for active data lanterns (parented to singleRoot so hidden in /sky and /duel)
    for (let i = 0; i < 8; i++) {
      const l = new THREE.PointLight('#ffad62', 0, 8, 2)
      this.singleRoot.add(l)
      this.lightPool.push({ light: l, owner: null })
    }

    // Floating atmospheric motes
    const rndMote = mulberry32(13)
    const motePos = new Float32Array(130 * 3)
    for (let i = 0; i < 130; i++) {
      motePos.set([(rndMote() - 0.5) * 44, -4 + rndMote() * 18, (rndMote() - 0.5) * 44], i * 3)
    }
    const moteGeo = new THREE.BufferGeometry()
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3))
    this.motes = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({
        color: '#ffdcae',
        size: 0.06,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.scene.add(this.motes)

    // Selection highlight ring
    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.08, 36),
      new THREE.MeshBasicMaterial({
        color: '#f2c27b',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        toneMapped: false,
      }),
    )
    this.selectionRing.rotation.x = -Math.PI / 2
    this.selectionRing.visible = false
    this.singleRoot.add(this.selectionRing)

    this.bindEvents()
    this.rafId = requestAnimationFrame(this.frame)
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize)
    window.addEventListener('keydown', this.onKeyDown)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointerup', this.onPointerUp)
    this.canvas.addEventListener('contextmenu', this.onContextMenu)
  }

  private finite(val: unknown, fallback: number): number {
    const n = Number(val)
    return Number.isFinite(n) ? n : fallback
  }

  private clampScale(val: unknown): number {
    return Math.max(0.2, Math.min(4.0, this.finite(val, 1)))
  }

  private disposeOpts() {
    return {
      sharedMaterials: this.mats.sharedSet,
      sharedTextures: this.TEX.sharedSet,
      onDisposeMaterial: this.mats.releaseRoofMaterial,
    }
  }

  private onResize = () => {
    const w = window.innerWidth
    const h = window.innerHeight
    if (w <= 0 || h <= 0) return
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
    this.composer.setSize(w, h)
    this.bloom.setSize(w, h)
    this.viewShift = this.drawerOpen && w > 900 ? -w * 0.11 : 0
  }

  private onKeyDown = (ev: KeyboardEvent) => {
    if (this.isTypingInInput(ev.target)) return
    if (!this.placingItem) return
    if (ev.key === 'r' || ev.key === 'R') {
      ev.preventDefault()
      this.rotatePlacement(Math.PI / 12)
    } else if (ev.key === 'Escape') {
      ev.preventDefault()
      this.cancelPlacement()
    }
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false
    return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
  }

  private onContextMenu = (ev: MouseEvent) => {
    if (this.placingItem) {
      ev.preventDefault()
      this.cancelPlacement()
    }
  }

  private onPointerDown = (ev: PointerEvent) => {
    if (ev.button !== 0) return
    this.downPos = [ev.clientX, ev.clientY]
  }

  private onPointerMove = (ev: PointerEvent) => {
    if (window.innerWidth <= 0 || window.innerHeight <= 0) return
    this.pointer.set((ev.clientX / window.innerWidth) * 2 - 1, -(ev.clientY / window.innerHeight) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)

    const editableMode = this.sceneMode === 'single' || this.sceneMode === 'blitz'
    if (this.placingItem && editableMode) {
      this.updateGhostAtRay()
      this.canvas.style.cursor = this.ghostValid ? 'crosshair' : 'not-allowed'
      return
    }

    if (this.sharedSky.root.visible) {
      const skyHit = this.raycaster.intersectObjects(this.sharedSky.pickables, false)[0]
      if (skyHit) {
        this.hoverBuildingId = null
        this.canvas.style.cursor = 'pointer'
        return
      }
    }

    if (!editableMode) {
      this.hoverBuildingId = null
      this.canvas.style.cursor = ''
      return
    }

    const guestHit = this.raycaster.intersectObjects(this.guestLanterns.pickables, false)[0]
    if (guestHit) {
      this.hoverBuildingId = null
      this.canvas.style.cursor = 'pointer'
      return
    }

    const pickHit = this.raycaster.intersectObjects(this.pickables, false)[0]
    const pick = pickHit?.object.userData.pick as EntitySelection | undefined
    this.hoverBuildingId = pick?.table === 'buildings' ? pick.id : null
    this.canvas.style.cursor = pick ? 'pointer' : ''
  }

  private onPointerUp = (ev: PointerEvent) => {
    if (ev.button !== 0 || !this.downPos) return
    const moved = Math.hypot(ev.clientX - this.downPos[0], ev.clientY - this.downPos[1])
    this.downPos = null
    if (moved > 6) return
    if (window.innerWidth <= 0 || window.innerHeight <= 0) return

    this.pointer.set((ev.clientX / window.innerWidth) * 2 - 1, -(ev.clientY / window.innerHeight) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)

    const editableMode = this.sceneMode === 'single' || this.sceneMode === 'blitz'
    if (this.placingItem && editableMode) {
      this.updateGhostAtRay()
      if (this.ghostValid && this.ghostTarget) {
        this.callbacks.onCommitPlacement?.({
          item: this.placingItem,
          islandId: this.ghostTarget.islandId,
          x: +this.ghostTarget.x.toFixed(2),
          z: +this.ghostTarget.z.toFixed(2),
          yOffset: +this.ghostTarget.yOffset.toFixed(2),
          rotY: +this.ghostTarget.rotY.toFixed(3),
          scale: +this.placingScale.toFixed(2),
          color: this.placingColor,
          movingEntity: this.placingMoving,
        })
        if (this.placingMoving) {
          this.cancelPlacement()
        }
      }
      return
    }

    if (this.sharedSky.root.visible) {
      const skyHit = this.raycaster.intersectObjects(this.sharedSky.pickables, false)[0]
      if (skyHit) {
        const wid = skyHit.object.userData.skyWorldId as string
        const item = this.sharedSky.items.get(wid)
        if (item) {
          this.interruptCamera()
          if (this.sceneMode === 'shared_sky') {
            this.focusSkyNode(wid)
          }
          this.callbacks.onSelectSkyNode?.(item.node)
          return
        }
      } else if (this.sceneMode === 'shared_sky') {
        this.callbacks.onSelectSkyNode?.(null)
        return
      }
    }

    if (!editableMode) return

    const guestHit = this.raycaster.intersectObjects(this.guestLanterns.pickables, false)[0]
    if (guestHit) {
      const id = guestHit.object.userData.guestLanternId as string
      const item = this.guestLanterns.items.get(id)
      if (item) {
        this.interruptCamera()
        this.setSelection(null)
        this.callbacks.onSelectEntity?.(null)
        this.callbacks.onSelectGuestLantern?.(item.data)
        return
      }
    }

    const pickHit = this.raycaster.intersectObjects(this.pickables, false)[0]
    const pick = pickHit?.object.userData.pick as EntitySelection | undefined
    this.callbacks.onSelectGuestLantern?.(null)
    if (!pick) {
      this.setSelection(null)
      this.callbacks.onSelectEntity?.(null)
      return
    }
    this.setSelection(pick)
    this.callbacks.onSelectEntity?.(pick)
  }

  // ==================== PLACEMENT GHOST ====================

  startPlacement(
    item: CatalogItem,
    opts: { color?: string; rotY?: number; scale?: number; movingEntity?: EntitySelection | null } = {},
  ) {
    this.cancelPlacement(false)
    this.placingItem = item
    this.placingColor = opts.color ?? item.defaultColor
    this.placingRotY = opts.rotY ?? 0
    this.placingScale = opts.scale ?? item.defaultScale
    this.placingMoving = opts.movingEntity ?? null
    this.rebuildGhostMesh()
    this.callbacks.onPlacementStateChange?.(true)
  }

  rotatePlacement(deltaRad: number) {
    this.placingRotY = (this.placingRotY + deltaRad) % (Math.PI * 2)
    if (this.ghostGroup) this.ghostGroup.rotation.y = this.placingRotY
  }

  setPlacementScale(scale: number) {
    this.placingScale = Math.max(0.5, Math.min(2.0, scale))
    if (this.ghostGroup) this.ghostGroup.scale.setScalar(this.placingScale)
    if (this.ghostRing) this.ghostRing.scale.setScalar(this.placingScale)
  }

  setPlacementColor(color: string) {
    this.placingColor = color
    if (this.placingItem) this.rebuildGhostMesh()
  }

  cancelPlacement(notify = true) {
    if (this.ghostGroup) {
      this.scene.remove(this.ghostGroup)
      disposeObject3D(this.ghostGroup, this.disposeOpts())
      this.ghostGroup = null
    }
    if (this.ghostRing) {
      this.scene.remove(this.ghostRing)
      disposeObject3D(this.ghostRing, this.disposeOpts())
      this.ghostRing = null
    }
    this.placingItem = null
    this.placingMoving = null
    this.ghostValid = false
    this.ghostTarget = null
    this.canvas.style.cursor = ''
    if (notify) this.callbacks.onPlacementStateChange?.(false)
  }

  private rebuildGhostMesh() {
    if (this.ghostGroup) {
      this.scene.remove(this.ghostGroup)
      disposeObject3D(this.ghostGroup, this.disposeOpts())
      this.ghostGroup = null
    }
    if (this.ghostRing) {
      this.scene.remove(this.ghostRing)
      disposeObject3D(this.ghostRing, this.disposeOpts())
      this.ghostRing = null
    }
    if (!this.placingItem) return

    const item = this.placingItem
    let grp: THREE.Group
    if (item.category === 'building') {
      grp = buildBuildingMesh(
        {
          id: -1,
          island_id: 1,
          name: item.label,
          type: item.kind,
          roof_color: this.placingColor,
          occupied: 1,
          x: 0,
          z: 0,
          rot_y: 0,
          scale: 1,
        },
        {
          mats: this.mats,
          // Avoid allocating a bespoke roof material (and registering aurora roofs) since ghost overrides all materials
          getRoofMaterial: () => this.mats.plaster as unknown as THREE.MeshPhysicalMaterial,
          registerFlag: () => {},
          registerAnimator: () => () => {},
          isGhost: true,
        },
      ).group
    } else if (item.category === 'decoration') {
      grp = buildDecorationMesh(
        {
          id: -1,
          island_id: 1,
          kind: item.kind,
          color: this.placingColor,
          x: 0,
          z: 0,
          y_offset: 0,
          rot_y: 0,
          scale: 1,
        },
        {
          mats: this.mats,
          TEX: this.TEX,
          registerAnimator: () => () => {},
          isGhost: true,
        },
      ).group
    } else {
      const l = makeLanternMesh('post', this.mats, this.TEX)
      l.group.scale.setScalar(LANTERN_SIZE)
      l.group.position.y = 1.15
      grp = new THREE.Group()
      grp.add(l.group)
    }

    const ghostMat = new THREE.MeshBasicMaterial({
      color: '#7bf0b8',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      wireframe: false,
    })
    const replacedMats = new Set<THREE.Material>()
    let ghostMatUsed = false
    grp.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh
        const prev = m.material
        if (Array.isArray(prev)) {
          for (const pm of prev) if (!this.mats.sharedSet.has(pm)) replacedMats.add(pm)
        } else if (prev && !this.mats.sharedSet.has(prev)) {
          replacedMats.add(prev)
        }
        m.material = ghostMat
        ghostMatUsed = true
        m.castShadow = false
        m.receiveShadow = false
      }
    })
    if (!ghostMatUsed) {
      ghostMat.dispose()
    }
    for (const pm of replacedMats) {
      this.mats.releaseRoofMaterial(pm)
      pm.dispose()
    }
    grp.visible = false
    grp.scale.setScalar(this.placingScale)
    grp.rotation.y = this.placingRotY
    this.ghostGroup = grp
    this.scene.add(grp)

    const r = Math.max(0.45, item.footprint)
    this.ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.85, r, 32),
      new THREE.MeshBasicMaterial({
        color: '#7bf0b8',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    )
    this.ghostRing.rotation.x = -Math.PI / 2
    this.ghostRing.scale.setScalar(this.placingScale)
    this.ghostRing.visible = false
    this.scene.add(this.ghostRing)
  }

  private updateGhostAtRay() {
    if (!this.placingItem || !this.ghostGroup || !this.ghostRing) return
    const caps = [...this.islands.values()].map((i) => i.capMesh)
    const hit = this.raycaster.intersectObjects(caps, false)[0]
    if (!hit) {
      this.ghostGroup.visible = false
      this.ghostRing.visible = false
      this.ghostValid = false
      this.ghostTarget = null
      return
    }

    const islandId = hit.object.userData.islandCapId as number
    const isl = this.islands.get(islandId)
    if (!isl) return

    const local = isl.group.worldToLocal(hit.point.clone())
    let lx = local.x
    let lz = local.z
    let rotY = this.placingRotY
    let yOffset = 0

    const ang = Math.atan2(lz, lx)
    const edgeR = rimRadiusAt(isl.rad, ang)
    const dist = Math.hypot(lx, lz)
    const fp = this.placingItem.footprint * this.placingScale

    let valid = true
    if (this.placingItem.edgeSnap) {
      // Snap waterfalls smoothly onto cliff rim pointing outward!
      const rim = edgeR * 0.88
      lx = Math.cos(ang) * rim
      lz = Math.sin(ang) * rim
      rotY = Math.atan2(lx, lz)
    } else if (this.placingItem.airborne) {
      yOffset = this.placingItem.kind === 'birds' ? 11.5 : 8.5
    } else {
      if (dist + fp * 0.55 > edgeR * 0.94) valid = false
      // Check building clearance (skip self when moving)
      if (valid && this.placingItem.category === 'building') {
        for (const b of this.buildings.values()) {
          if (b.islandId !== islandId) continue
          if (this.placingMoving?.table === 'buildings' && this.placingMoving.id === b.id) continue
          const br = Math.max(b.size.x, b.size.z) * 0.42
          if (Math.hypot(b.group.position.x - lx, b.group.position.z - lz) < br + fp * 0.65) {
            valid = false
            break
          }
        }
      }
    }

    const worldPos = isl.group.localToWorld(new THREE.Vector3(lx, yOffset + 0.04, lz))
    this.ghostGroup.position.copy(worldPos)
    this.ghostGroup.rotation.y = rotY
    this.ghostGroup.visible = true

    const ringPos = isl.group.localToWorld(new THREE.Vector3(lx, 0.08, lz))
    this.ghostRing.position.copy(ringPos)
    this.ghostRing.visible = true

    const tint = valid ? '#7bf0b8' : '#ff6b6b'
    ;(this.ghostRing.material as THREE.MeshBasicMaterial).color.set(tint)
    this.ghostGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        ;((o as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(tint)
      }
    })

    this.ghostValid = valid
    this.ghostTarget = { islandId, x: lx, z: lz, yOffset, rotY }
  }

  // ==================== WORLD SNAPSHOT SYNC ====================

  applySnapshot(snapshot: WorldSnapshot, { animate = true } = {}) {
    this.currentSnapshot = snapshot
    this.weather.setPreset(snapshot.meta.weather, !animate)

    // 1. Islands
    const activeBiome = snapshot.meta.biome ?? 'meadow'
    const nextIslands = new Map(snapshot.islands.map((r) => [r.id, r]))
    for (const [id, ent] of [...this.islands]) {
      const next = nextIslands.get(id)
      const changedShape =
        next &&
        (Number(next.radius) !== Number(ent.row.radius) ||
          Number(next.seed) !== Number(ent.row.seed) ||
          next.x !== ent.row.x ||
          next.z !== ent.row.z ||
          ent.biome !== activeBiome)
      if (!next || changedShape) {
        this.removeIslandEntity(id)
      } else {
        ent.baseY = Math.max(-10, Math.min(20, altY(this.finite(next.altitude, 1200))))
        ent.row = { ...next }
      }
    }
    for (const row of snapshot.islands) {
      if (!this.islands.has(row.id)) {
        const ix = row.x !== null ? Number(row.x) : NaN
        const iz = row.z !== null ? Number(row.z) : NaN
        const pos =
          Number.isFinite(ix) && Number.isFinite(iz)
            ? { x: ix, z: iz }
            : findFreeIslandSpot(row.id, [...this.islands.values()], this.finite(row.radius, 5.2))
        const ent = buildIslandEntity(row, pos, this.mats, animate, activeBiome)
        this.islands.set(row.id, ent)
        this.singleRoot.add(ent.group)
        this.pickables.push(ent.proxy)
      }
    }

    // 2. Buildings
    const nextBuildings = new Map(snapshot.buildings.map((r) => [r.id, r]))
    const rebuiltBuildings = new Set<number>()
    const movedBuildings = new Set<number>()
    for (const [id, ent] of [...this.buildings]) {
      const next = nextBuildings.get(id)
      if (!next) {
        this.removeBuildingEntity(id, animate)
        continue
      }
      const needsRebuild =
        next.island_id !== ent.row.island_id ||
        String(next.type).toLowerCase() !== String(ent.row.type).toLowerCase() ||
        !this.islands.has(next.island_id) ||
        ent.islandGroup !== this.islands.get(next.island_id)?.group

      if (needsRebuild) {
        this.removeBuildingEntity(id, false)
        this.createBuildingEntity(next, animate)
        rebuiltBuildings.add(id)
      } else {
        if (next.roof_color !== ent.row.roof_color) {
          this.tweenRoof(id, next.roof_color, animate)
        }
        const transformChanged =
          next.x !== ent.row.x ||
          next.z !== ent.row.z ||
          Number(next.rot_y) !== Number(ent.row.rot_y) ||
          Number(next.scale) !== Number(ent.row.scale)
        if (next.x !== null && next.z !== null) {
          const bx = Number(next.x)
          const bz = Number(next.z)
          if (Number.isFinite(bx) && Number.isFinite(bz)) {
            ent.group.position.set(bx, 0, bz)
          }
        }
        ent.group.rotation.y = this.finite(next.rot_y, 0)
        ent.group.scale.setScalar(this.clampScale(next.scale))
        if (transformChanged) movedBuildings.add(id)
        ent.row = { ...next }
      }
    }
    for (const row of snapshot.buildings) {
      if (!this.buildings.has(row.id)) {
        this.createBuildingEntity(row, animate)
      }
    }

    // 3. Decorations
    const nextDecor = new Map(snapshot.decorations.map((r) => [r.id, r]))
    for (const [id, ent] of [...this.decorations]) {
      const next = nextDecor.get(id)
      if (!next) {
        this.removeDecorationEntity(id, animate)
        continue
      }
      const needsRebuild =
        next.island_id !== ent.row.island_id ||
        next.kind !== ent.row.kind ||
        next.color !== ent.row.color ||
        ent.islandGroup !== this.islands.get(next.island_id)?.group
      if (needsRebuild) {
        this.removeDecorationEntity(id, false)
        this.createDecorationEntity(next, animate)
      } else {
        if (next.x !== null && next.z !== null) {
          const dx = Number(next.x)
          const dz = Number(next.z)
          if (Number.isFinite(dx) && Number.isFinite(dz)) {
            ent.group.position.set(dx, this.finite(next.y_offset, 0), dz)
          }
        }
        ent.group.rotation.y = this.finite(next.rot_y, 0)
        ent.group.scale.setScalar(this.clampScale(next.scale))
        ent.row = { ...next }
      }
    }
    for (const row of snapshot.decorations) {
      if (!this.decorations.has(row.id)) {
        this.createDecorationEntity(row, animate)
      }
    }

    // 4. Residents -> lit windows
    this.residentsByBuilding.clear()
    for (const r of [...snapshot.residents].sort((a, b) => a.id - b.id)) {
      const list = this.residentsByBuilding.get(r.building_id) ?? []
      list.push(r.id)
      this.residentsByBuilding.set(r.building_id, list)
    }

    // 5. Data Lanterns
    const nextLanterns = new Map(snapshot.lanterns.map((r) => [r.id, r]))
    for (const [id, L] of [...this.lanterns]) {
      if (!L.dying && !nextLanterns.has(id)) {
        this.removeLanternEntity(id)
      }
    }
    for (const row of snapshot.lanterns) {
      const existing = this.lanterns.get(row.id)
      if (!existing || existing.dying) {
        // Release PointLight slot and remove/dispose dying mesh before replacing (prevents undo slot leak!)
        if (existing?.dying) {
          this.removeLanternEntity(row.id, true)
        }
        const created = this.createLanternEntity(row, animate)
        if (created && animate && row.active) this.assignLightSlot(created, true)
      } else {
        const moved =
          existing.row.building_id !== row.building_id ||
          existing.row.island_id !== row.island_id ||
          existing.row.x !== row.x ||
          existing.row.z !== row.z ||
          (row.building_id !== null && (rebuiltBuildings.has(row.building_id) || movedBuildings.has(row.building_id)))
        if (moved) {
          this.removeLanternEntity(row.id, true)
          const created = this.createLanternEntity(row, animate)
          if (created && animate && row.active) this.assignLightSlot(created, true)
        } else {
          if (existing.row.color !== row.color) {
            const to = new THREE.Color(lightColor(row.color).hex)
            if (animate) {
              existing.colFrom = existing.col.clone()
              existing.colTo = to
              existing.colT = 0
            } else {
              existing.col.copy(to)
              existing.colTo = null
            }
          }
          existing.row = { ...row }
          if (!row.active && existing.lightSlot) {
            existing.lightSlot.owner = null
            existing.lightSlot.light.intensity = 0
            existing.lightSlot = null
          } else if (animate && row.active) {
            this.assignLightSlot(existing, true)
          }
        }
      }
    }
    // Ensure initial active lanterns get lights
    for (const L of this.lanterns.values()) {
      if (!L.dying && L.row.active && !L.lightSlot) this.assignLightSlot(L, false)
    }

    // 6. Routes
    const nextRoutes = new Map(snapshot.routes.map((r) => [r.id, r]))
    for (const [id, R] of [...this.routes]) {
      const next = nextRoutes.get(id)
      const fromIsl = next ? this.islands.get(next.from_island_id) : undefined
      const toIsl = next ? this.islands.get(next.to_island_id) : undefined
      const endpointMoved =
        !fromIsl ||
        !toIsl ||
        this.islandEndpointKey(fromIsl) !== R.fromKey ||
        this.islandEndpointKey(toIsl) !== R.toKey
      if (!next || next.from_island_id !== R.row.from_island_id || next.to_island_id !== R.row.to_island_id || endpointMoved) {
        this.singleRoot.remove(R.dots)
        R.dots.geometry.dispose()
        ;(R.dots.material as THREE.Material).dispose()
        this.routes.delete(id)
      } else {
        R.row = { ...next }
      }
    }
    for (const row of snapshot.routes) {
      if (!this.routes.has(row.id)) this.createRouteEntity(row)
    }

    this.refreshLampTags()
    this.updateSelectionRing()
    this.syncWorldCenter()
  }

  private syncWorldCenter() {
    if (this.islands.size === 0) {
      this.worldCenter.set(0, 0, 0)
      this.worldSpread = 9.0
    } else {
      let cx = 0
      let cy = 0
      let cz = 0
      const list = [...this.islands.values()]
      for (const isl of list) {
        cx += isl.group.position.x
        cy += isl.baseY
        cz += isl.group.position.z
      }
      cx /= list.length
      cy /= list.length
      cz /= list.length

      let maxExtent = 7.5
      for (const isl of list) {
        const rad = Math.max(2, Math.min(12, this.finite(isl.row.radius, 5.2)))
        const dist = Math.hypot(isl.group.position.x - cx, isl.group.position.z - cz) + rad
        if (Number.isFinite(dist) && dist > maxExtent) maxExtent = dist
      }
      this.worldCenter.set(cx, cy, cz)
      this.worldSpread = maxExtent
    }

    this.guestLanterns.group.position.copy(this.worldCenter)
    if (this.sceneMode === 'single') {
      this.weather.setFocusCenter(this.worldCenter.x, this.worldCenter.y, this.worldCenter.z)
    }
    if (this.championCrown) {
      this.championCrown.position.set(this.worldCenter.x, this.worldCenter.y + 15.8, this.worldCenter.z - 1.2)
    }
  }

  private getHeroCameraView(): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const scale = Math.max(1, Math.min(2.1, this.worldSpread / 9.5))
    const target = new THREE.Vector3(this.worldCenter.x, this.worldCenter.y + 3.4, this.worldCenter.z)
    const pos = new THREE.Vector3(
      this.worldCenter.x + this.heroPos.x * scale,
      this.worldCenter.y + this.heroPos.y * scale,
      this.worldCenter.z + this.heroPos.z * scale,
    )
    return { pos, target }
  }

  private removeIslandEntity(id: number) {
    const ent = this.islands.get(id)
    if (!ent) return
    // Clean up children attached to this island
    for (const [bid, b] of [...this.buildings]) if (b.islandId === id) this.removeBuildingEntity(bid, false)
    for (const [did, d] of [...this.decorations]) if (d.islandId === id) this.removeDecorationEntity(did, false)
    for (const [lid, l] of [...this.lanterns]) if (l.island === ent.group) this.removeLanternEntity(lid, true)
    this.singleRoot.remove(ent.group)
    disposeObject3D(ent.group, this.disposeOpts())
    this.islands.delete(id)
    const idx = this.pickables.indexOf(ent.proxy)
    if (idx >= 0) this.pickables.splice(idx, 1)
  }

  private freePlot(isl: IslandEntity, fp: number): { x: number; z: number; d: number } {
    const obstacles: { x: number; z: number; r: number }[] = []
    for (const b of this.buildings.values()) {
      if (b.islandId === isl.id) {
        obstacles.push({ x: b.group.position.x, z: b.group.position.z, r: Math.max(b.size.x, b.size.z) * 0.5 })
      }
    }
    const N = isl.rad.length
    let best: { x: number; z: number; d: number } | null = null
    let fallback: { x: number; z: number; d: number; c: number } | null = null
    for (const f of [0, 0.2, 0.36, 0.52, 0.66]) {
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * Math.PI * 2
        const edge = isl.rad[Math.round((a / (Math.PI * 2)) * N) % N]
        const d = f * edge
        if (d + fp > edge * 0.88) continue
        const x = Math.cos(a) * d
        const z = Math.sin(a) * d
        const clearance = obstacles.reduce(
          (min, o) => Math.min(min, Math.hypot(o.x - x, o.z - z) - o.r - fp),
          Infinity,
        )
        if (clearance > 0.2 && (!best || d < best.d)) best = { x, z, d }
        if (!fallback || clearance > fallback.c) fallback = { x, z, d, c: clearance }
      }
    }
    return best ?? fallback ?? { x: 0, z: 0, d: 0 }
  }

  private getRoofMat(buildingId: number, color: string): THREE.MeshPhysicalMaterial {
    if (!this.roofMats.has(buildingId)) {
      this.roofMats.set(buildingId, this.mats.createRoofMaterial(color))
    }
    return this.roofMats.get(buildingId)!
  }

  private tweenRoof(buildingId: number, color: string, animate: boolean) {
    const m = this.roofMats.get(buildingId)
    if (!m) return
    this.roofTweens = this.roofTweens.filter((tw) => tw.m !== m)
    const key = String(color ?? '').trim().toLowerCase()
    if (key === 'crystal' || key === 'aurora_roof' || !animate) {
      this.mats.updateRoofMaterial(m, color)
      return
    }
    const from = m.color.clone()
    this.mats.updateRoofMaterial(m, color)
    const to = new THREE.Color(roofHex(color))
    m.color.copy(from)
    this.roofTweens.push({ m, from, to, t: 0 })
  }

  private createBuildingEntity(row: BuildingRow, animate: boolean) {
    const isl = this.islands.get(row.island_id)
    if (!isl) return

    const oldRoofMat = this.roofMats.get(row.id)
    if (oldRoofMat) {
      this.roofTweens = this.roofTweens.filter((tw) => tw.m !== oldRoofMat)
      this.mats.releaseRoofMaterial(oldRoofMat)
      oldRoofMat.dispose()
      this.roofMats.delete(row.id)
    }
    const entityFlags: AnimatedFlag[] = []
    const built = buildBuildingMesh(
      row,
      {
        mats: this.mats,
        getRoofMaterial: (id, col) => this.getRoofMat(id, col),
        registerFlag: (f) => {
          this.flags.push(f)
          entityFlags.push(f)
        },
        registerAnimator: (fn) => {
          this.animators.add(fn)
          return () => this.animators.delete(fn)
        },
      },
      () => Boolean(this.buildings.get(row.id)?.row.occupied ?? row.occupied),
    )

    const g = built.group
    const box3 = new THREE.Box3().setFromObject(g)
    const size = box3.getSize(new THREE.Vector3())
    const center = box3.getCenter(new THREE.Vector3())

    let x = row.x !== null && Number.isFinite(Number(row.x)) ? Number(row.x) : null
    let z = row.z !== null && Number.isFinite(Number(row.z)) ? Number(row.z) : null
    let rotY = this.finite(row.rot_y, 0)
    if (x === null || z === null) {
      const spot = this.freePlot(isl, Math.hypot(size.x, size.z) * 0.45)
      x = spot.x
      z = spot.z
      if (!rotY) rotY = spot.d > 0.3 ? Math.atan2(x, z) : 0
    }

    g.position.set(x, 0, z)
    g.rotation.y = rotY
    g.scale.setScalar(animate ? 0.01 : this.clampScale(row.scale))
    isl.group.add(g)

    const slots: THREE.Object3D[] = []
    let anchor: THREE.Object3D = g
    g.traverse((o) => {
      if (o.userData.slot) slots.push(o)
      if (o.userData.anchor) anchor = o
    })

    const proxy = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(1.1, size.x * 1.05), Math.max(1.5, size.y * 1.02), Math.max(1.1, size.z * 1.05)),
      new THREE.MeshBasicMaterial({ visible: false }),
    )
    proxy.position.copy(center)
    proxy.userData.pick = { table: 'buildings', id: row.id }
    g.add(proxy)
    this.pickables.push(proxy)

    const ent: BuildingEntity = {
      id: row.id,
      row: { ...row },
      group: g,
      islandId: row.island_id,
      islandGroup: isl.group,
      proxy,
      anchor,
      slots,
      windows: [],
      winBatch: null,
      flags: entityFlags,
      cleanupAnimators: built.cleanupAnimators,
      size,
      spawn: animate ? 0 : 1,
    }
    this.buildings.set(row.id, ent)
    ent.winBatch = this.buildWindowBatch(ent, row.id * 97)

    if (animate) {
      const wp = isl.group.localToWorld(new THREE.Vector3(Number(x), size.y * 0.4, Number(z)))
      this.burst(wp, 'assemble')
    }
  }

  private buildWindowBatch(ent: BuildingEntity, seed: number): WindowBatch | null {
    const markers: THREE.Object3D[] = []
    ent.group.updateWorldMatrix(true, true)
    ent.group.traverse((o) => {
      if (o.userData.win) markers.push(o)
    })
    if (!markers.length) return null
    const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.mats.windowMat, markers.length)
    const inv = new THREE.Matrix4().copy(ent.group.matrixWorld).invert()
    const m = new THREE.Matrix4()
    const s = new THREE.Matrix4()
    const rnd = mulberry32(seed)
    const batch: WindowBatch = { inst, items: [] }

    markers.forEach((o, i) => {
      const wData = o.userData.win as { b: number; w: number; h: number }
      m.multiplyMatrices(inv, o.matrixWorld).multiply(s.makeScale(wData.w, wData.h, 1))
      inst.setMatrixAt(i, m)
      const item: WindowItem = {
        batch,
        index: i,
        b: ent.id,
        base: 0.55 + rnd() * 0.45,
        flick: rnd() < 0.14 ? 0.12 + rnd() * 0.1 : 0,
        phase: rnd() * 40,
        cur: 0.2,
        marker: o,
      }
      ent.windows.push(item)
      batch.items.push(item)
      inst.setColorAt(i, WARM_WIN)
    })
    inst.frustumCulled = false
    ent.group.add(inst)
    this.winBatches.push(batch)
    return batch
  }

  private removeBuildingEntity(id: number, animate: boolean) {
    const ent = this.buildings.get(id)
    if (!ent) return
    if (animate) {
      this.burst(ent.group.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.2, 0)), 'dissolve')
    }
    ent.cleanupAnimators.forEach((fn) => fn())
    if (ent.flags.length > 0) {
      const flagSet = new Set(ent.flags)
      this.flags = this.flags.filter((f) => !flagSet.has(f))
    }
    ent.islandGroup.remove(ent.group)
    const rMat = this.roofMats.get(id)
    if (rMat) {
      this.roofTweens = this.roofTweens.filter((tw) => tw.m !== rMat)
      this.mats.releaseRoofMaterial(rMat)
      rMat.dispose()
      this.roofMats.delete(id)
    }
    disposeObject3D(ent.group, this.disposeOpts())
    this.buildings.delete(id)
    const pIdx = this.pickables.indexOf(ent.proxy)
    if (pIdx >= 0) this.pickables.splice(pIdx, 1)
    if (ent.winBatch) {
      const wIdx = this.winBatches.indexOf(ent.winBatch)
      if (wIdx >= 0) this.winBatches.splice(wIdx, 1)
    }
    for (const sl of ent.slots) this.slotUse.delete(sl)
  }

  private createDecorationEntity(row: DecorationRow, animate: boolean) {
    const isl = this.islands.get(row.island_id)
    if (!isl) return

    const built = buildDecorationMesh(row, {
      mats: this.mats,
      TEX: this.TEX,
      registerAnimator: (fn) => {
        this.animators.add(fn)
        return () => this.animators.delete(fn)
      },
    })
    const g = built.group
    const catalog = findCatalogItem('decoration', row.kind)

    let x = row.x !== null && Number.isFinite(Number(row.x)) ? Number(row.x) : null
    let z = row.z !== null && Number.isFinite(Number(row.z)) ? Number(row.z) : null
    let rotY = this.finite(row.rot_y, 0)
    let yOffset = this.finite(row.y_offset, 0)
    if (x === null || z === null) {
      if (catalog?.edgeSnap) {
        const a = (row.id * 2.1) % (Math.PI * 2)
        const rim = rimRadiusAt(isl.rad, a) * 0.88
        x = Math.cos(a) * rim
        z = Math.sin(a) * rim
        rotY = Math.atan2(x, z)
      } else if (catalog?.airborne) {
        x = 0
        z = 0
        if (!yOffset) yOffset = catalog.kind === 'birds' ? 11.5 : 8.5
      } else {
        const spot = this.freePlot(isl, catalog?.footprint ?? 0.9)
        x = spot.x
        z = spot.z
      }
    }

    g.position.set(x, yOffset, z)
    g.rotation.y = rotY
    g.scale.setScalar(animate ? 0.01 : this.clampScale(row.scale))
    isl.group.add(g)

    let anchor: THREE.Object3D = g
    g.traverse((o) => {
      if (o.userData.anchor) anchor = o
    })

    const proxy = new THREE.Mesh(
      new THREE.SphereGeometry(catalog?.airborne ? 1.4 : 1.05, 8, 6),
      new THREE.MeshBasicMaterial({ visible: false }),
    )
    proxy.position.y = 1.0
    proxy.userData.pick = { table: 'decorations', id: row.id }
    g.add(proxy)
    this.pickables.push(proxy)

    this.decorations.set(row.id, {
      id: row.id,
      row: { ...row },
      group: g,
      islandId: row.island_id,
      islandGroup: isl.group,
      proxy,
      anchor,
      cleanupAnimators: built.cleanupAnimators,
      spawn: animate ? 0 : 1,
    })

    if (animate) {
      this.burst(isl.group.localToWorld(new THREE.Vector3(Number(x), yOffset + 0.8, Number(z))), 'assemble')
    }
  }

  private removeDecorationEntity(id: number, animate: boolean) {
    const ent = this.decorations.get(id)
    if (!ent) return
    if (animate) {
      this.burst(ent.group.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.8, 0)), 'dissolve')
    }
    ent.cleanupAnimators.forEach((fn) => fn())
    ent.islandGroup.remove(ent.group)
    disposeObject3D(ent.group, this.disposeOpts())
    this.decorations.delete(id)
    const pIdx = this.pickables.indexOf(ent.proxy)
    if (pIdx >= 0) this.pickables.splice(pIdx, 1)
  }

  private slotForLantern(row: LanternRow): { island: THREE.Group; slot: THREE.Object3D; style: string } | null {
    const bEnt = row.building_id !== null ? this.buildings.get(row.building_id) : null
    const iEnt = bEnt
      ? this.islands.get(bEnt.islandId)
      : row.island_id !== null
        ? this.islands.get(row.island_id)
        : null
    if (!iEnt) return null

    // Free-placed post lantern on island
    if (!bEnt && row.x !== null && row.z !== null && Number.isFinite(Number(row.x)) && Number.isFinite(Number(row.z))) {
      const o = new THREE.Object3D()
      o.userData.tempSlot = true
      o.position.set(Number(row.x), 1.18, Number(row.z))
      iEnt.group.add(o)
      return { island: iEnt.group, slot: o, style: 'post' }
    }

    const slots = bEnt ? bEnt.slots : iEnt.hang
    for (const s of slots) {
      if (!this.slotUse.has(s) || this.slotUse.get(s) === row.id) {
        this.slotUse.set(s, row.id)
        return {
          island: iEnt.group,
          slot: s,
          style: String(s.userData.slot?.style ?? s.userData.hang?.style ?? 'wall'),
        }
      }
    }

    // Fallback ground post lantern next to building
    const base = bEnt ? bEnt.group.position : new THREE.Vector3()
    const a = row.id * 2.39996
    const o = new THREE.Object3D()
    o.userData.tempSlot = true
    o.position.set(base.x + Math.cos(a) * 2.0, 1.18, base.z + Math.sin(a) * 2.0)
    iEnt.group.add(o)
    return { island: iEnt.group, slot: o, style: 'post' }
  }

  private createLanternEntity(row: LanternRow, animate: boolean): DataLanternEntity | null {
    const where = this.slotForLantern(row)
    if (!where) return null

    const built = makeLanternMesh(where.style, this.mats, this.TEX)
    where.island.updateWorldMatrix(true, true)
    const local = where.island.worldToLocal(where.slot.getWorldPosition(new THREE.Vector3()))
    built.group.position.copy(local)
    const q = new THREE.Quaternion()
    where.slot.getWorldQuaternion(q)
    built.group.quaternion
      .copy(q)
      .premultiply(where.island.getWorldQuaternion(new THREE.Quaternion()).invert())
    built.group.scale.setScalar(animate ? 0.001 : LANTERN_SIZE)
    where.island.add(built.group)

    const proxy = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 8, 6),
      new THREE.MeshBasicMaterial({ visible: false }),
    )
    proxy.userData.pick = { table: 'lanterns', id: row.id }
    built.group.add(proxy)
    this.pickables.push(proxy)

    const L: DataLanternEntity = {
      id: row.id,
      row: { ...row },
      group: built.group,
      glass: built.glass,
      halo: built.halo,
      core: built.core,
      col: new THREE.Color(lightColor(row.color).hex),
      slot: where.slot,
      island: where.island,
      proxy,
      cur: animate ? 0 : 1,
      spawn: animate ? 0 : 1,
      dying: false,
      dieT: 0,
      burstDone: false,
      phase: row.id * 1.7,
      boost: 0,
      dim: false,
      lightSlot: null,
    }
    this.lanterns.set(row.id, L)
    if (animate) this.burst(built.group.getWorldPosition(new THREE.Vector3()), 'assemble')
    return L
  }

  private finalizeLanternRemoval(L: DataLanternEntity) {
    L.island.remove(L.group)
    if (L.slot.userData.tempSlot) {
      L.slot.parent?.remove(L.slot)
    }
    disposeObject3D(L.group, this.disposeOpts())
    if (L.lightSlot) {
      L.lightSlot.owner = null
      L.lightSlot.light.intensity = 0
      L.lightSlot = null
    }
    this.lanterns.delete(L.id)
  }

  private removeLanternEntity(id: number, immediate = false) {
    const L = this.lanterns.get(id)
    if (!L) return
    this.slotUse.delete(L.slot)
    const pIdx = this.pickables.indexOf(L.proxy)
    if (pIdx >= 0) this.pickables.splice(pIdx, 1)

    if (immediate) {
      this.finalizeLanternRemoval(L)
      return
    }
    L.dying = true
    L.dieT = 0
  }

  private assignLightSlot(L: DataLanternEntity, prefer: boolean) {
    if (L.lightSlot) return
    let slot = this.lightPool.find((p) => !p.owner)
    if (!slot && prefer) {
      slot = this.lightPool[6 + (this.lightAssignCounter++ % 2)]
      if (slot.owner) slot.owner.lightSlot = null
    }
    if (slot) {
      slot.owner = L
      L.lightSlot = slot
    }
  }

  private islandEndpointKey(isl: IslandEntity): string {
    return `${isl.group.position.x.toFixed(2)},${isl.baseY.toFixed(2)},${isl.group.position.z.toFixed(2)},${this.finite(isl.row.radius, 5).toFixed(2)}`
  }

  private createRouteEntity(row: RouteRow) {
    const from = this.islands.get(row.from_island_id)
    const to = this.islands.get(row.to_island_id)
    if (!from || !to) return
    const a = new THREE.Vector3(from.group.position.x, from.baseY + 1.2, from.group.position.z)
    const b = new THREE.Vector3(to.group.position.x, to.baseY + 1.2, to.group.position.z)
    const dir = b.clone().sub(a).setY(0)
    if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0)
    else dir.normalize()
    const ra = this.finite(from.row.radius, 5) * 0.8
    const rb = this.finite(to.row.radius, 5) * 0.8
    const p0 = a.clone().addScaledVector(dir, ra)
    const p2 = b.clone().addScaledVector(dir, -rb)
    const mid = p0.clone().lerp(p2, 0.5)
    mid.y = Math.max(p0.y, p2.y) + 1.8
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2)
    const pts = curve.getSpacedPoints(Math.max(8, Math.round(curve.getLength() / 1.0)))
    const dots = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.PointsMaterial({
        color: '#ffc27d',
        size: 0.14,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.singleRoot.add(dots)
    this.routes.set(row.id, {
      id: row.id,
      row: { ...row },
      dots,
      anchor: curve.getPoint(0.5),
      fromKey: this.islandEndpointKey(from),
      toKey: this.islandEndpointKey(to),
    })
  }

  // ==================== PHASE 2: SHARED SKY & CLOUD DUEL MODES ====================

  enterSingleMode(crownHorizonTop3: SkyNode[] = []) {
    this.sceneMode = 'single'
    this.duelScene.clear()
    this.blitzScene.clear()
    this.clearLabels('sky:')
    this.clearLabels('duel:')
    this.clearLabels('blitz:')
    this.singleRoot.visible = true
    this.controls.maxDistance = 95
    if (crownHorizonTop3.length) this.sharedSky.loadCrownHorizon(crownHorizonTop3)
    else this.sharedSky.clear()
    this.refreshLampTags()
  }

  enterBlitzMode(players: readonly BlitzPlayer[], selfId: string, weather: WeatherPreset) {
    this.sceneMode = 'blitz'
    this.duelScene.clear()
    this.sharedSky.clear()
    this.clearLabels('sky:')
    this.clearLabels('duel:')
    this.clearLabels('blitz:')
    this.singleRoot.visible = true
    this.controls.maxDistance = 125
    this.weather.setFocusCenter(0, 0, 0)
    this.weather.setPreset(weather)
    this.syncBlitzPlayers(players, selfId)
    this.flyTo(new THREE.Vector3(0, 12.5, 24.5), new THREE.Vector3(0, 2.6, 0), 1.2)
  }

  syncBlitzPlayers(players: readonly BlitzPlayer[], selfId: string) {
    if (this.sceneMode !== 'blitz') return
    this.blitzScene.syncPlayers(players, selfId)
    this.clearLabels('blitz:')
    for (const p of players) {
      if (p.id === selfId) continue
      const emote =
        p.lastEmote && Date.now() - p.lastEmote.ts < 4000
          ? ` ${Object.prototype.hasOwnProperty.call(EMOTE_ICONS, p.lastEmote.icon) ? EMOTE_ICONS[p.lastEmote.icon] : this.esc(p.lastEmote.icon)}`
          : ''
      const pid = p.id
      this.setLabel(
        `blitz:${pid}`,
        `${this.esc(p.name)}${emote}<small>${this.esc(this.labelText.blitzStats(p.buildingCount, p.decorationCount))}</small>`,
        (v) => {
          const pos = this.blitzScene.getPlayerPosition(pid, selfId)
          return v.set(pos.x, pos.y + 8.5, pos.z)
        },
        '',
      )
    }
  }

  focusBlitzPlayer(playerId: string, selfId: string) {
    if (this.sceneMode !== 'blitz') return
    const target = this.blitzScene.getPlayerPosition(playerId, selfId)
    const look = target.clone().add(new THREE.Vector3(0, 2.8, 0))
    const offset = playerId === selfId ? new THREE.Vector3(12, 10, 20) : target.clone().normalize().multiplyScalar(-18).add(new THREE.Vector3(6, 10.5, 12))
    this.flyTo(target.clone().add(offset), look, 1.3)
  }

  syncSharedSkySocial(bridges: SkyBridge[], guilds: SkyGuild[], highlightGuildId?: string | null) {
    if (this.sceneMode !== 'shared_sky') return
    this.sharedSky.syncSocialLinks(bridges, guilds, highlightGuildId)
  }

  setCrownHorizon(top3: SkyNode[]) {
    if (this.sceneMode !== 'single') return
    if (top3.length) this.sharedSky.loadCrownHorizon(top3)
    else this.sharedSky.clear()
  }

  setChampionCrown(rank: number | null | undefined) {
    if (this.championCrown) {
      this.singleRoot.remove(this.championCrown)
      disposeObject3D(this.championCrown, this.disposeOpts())
      this.championCrown = null
    }
    if (!rank || rank < 1 || rank > 3) return
    const crown = buildChampionCrownMesh(rank, this.TEX)
    crown.position.set(this.worldCenter.x, this.worldCenter.y + 15.8, this.worldCenter.z - 1.2)
    crown.scale.setScalar(1.35)
    this.singleRoot.add(crown)
    this.championCrown = crown
  }

  enterSharedSkyMode(nodes: SkyNode[]) {
    this.sceneMode = 'shared_sky'
    this.cancelPlacement(false)
    this.clearSqlViz()
    this.clearLabels()
    this.duelScene.clear()
    this.blitzScene.clear()
    this.singleRoot.visible = false
    this.weather.setFocusCenter(0, 0, 0)
    this.weather.setPreset('moonlit')
    this.controls.maxDistance = 180
    this.sharedSky.loadArchipelago(nodes)

    // Floating rank badges for Top 10 Crown Sky + notable islands
    for (const node of nodes.slice(0, 15)) {
      const wid = node.world.id
      const isCrown = node.tier === 'crown'
      const badge = isCrown ? `${ICON_CROWN}${node.rank}` : `#${node.rank}`
      this.setLabel(
        `sky:${wid}`,
        `${badge} ${this.esc(node.world.title)}<small>${this.esc(this.labelText.skyMeta(node.skyAltitude, node.elo))}</small>`,
        (v) => {
          const it = this.sharedSky.items.get(wid)
          return it ? v.set(it.group.position.x, it.group.position.y + (isCrown ? 9.5 : 7.0), it.group.position.z) : null
        },
        isCrown ? 'rank' : '',
      )
    }

    this.flyTo(new THREE.Vector3(0, 34, 88), new THREE.Vector3(0, 14, 0), 1.6)
  }

  focusSkyNode(worldId: string) {
    const it = this.sharedSky.items.get(worldId)
    if (!it) return
    const c = it.group.position.clone().add(new THREE.Vector3(0, 2.5, 0))
    const dir = this.camera.position.clone().sub(c).setY(0)
    if (dir.lengthSq() < 1) dir.set(0, 0, 1)
    dir.normalize()
    const pos = c.clone().addScaledVector(dir, 22).add(new THREE.Vector3(0, 8.5, 0))
    this.flyTo(pos, c, 1.35)
  }

  focusCrownRing() {
    this.flyTo(new THREE.Vector3(0, 34, 58), new THREE.Vector3(0, 20, -2), 1.5)
  }

  focusAllSky() {
    this.flyTo(new THREE.Vector3(0, 44, 112), new THREE.Vector3(0, 10, 0), 1.6)
  }

  enterDuelMode(
    snapA: WorldSnapshot,
    snapB: WorldSnapshot,
    weather: WeatherPreset,
    labels: { a: string; b: string } = { a: 'CONTENDER A', b: 'CONTENDER B' },
  ) {
    this.sceneMode = 'duel'
    this.cancelPlacement(false)
    this.clearSqlViz()
    this.clearLabels()
    this.sharedSky.clear()
    this.blitzScene.clear()
    this.singleRoot.visible = false
    this.controls.maxDistance = 120
    this.weather.setFocusCenter(0, 0, 0)
    this.weather.setPreset(weather)
    this.duelScene.loadPair(snapA, snapB)

    this.setLabel(
      'duel:A',
      `${ICON_SWORDS}${this.esc(labels.a)}`,
      (v) => v.set(-DUEL_OFFSET_X, 8.2, 0),
      'rank',
    )
    this.setLabel(
      'duel:B',
      `${ICON_SWORDS}${this.esc(labels.b)}`,
      (v) => v.set(DUEL_OFFSET_X, 8.2, 0),
      'rank',
    )

    this.focusDuelSide('A', 0.9)
  }

  updateDuelLabels(labelA: string, labelB: string) {
    this.setLabel('duel:A', `A · ${this.esc(labelA)}`, (v) => v.set(-DUEL_OFFSET_X, 8.2, 0), 'rank')
    this.setLabel('duel:B', `B · ${this.esc(labelB)}`, (v) => v.set(DUEL_OFFSET_X, 8.2, 0), 'rank')
  }

  focusDuelSide(side: 'A' | 'B' | 'both', dur = 1.1) {
    if (side === 'A') {
      this.flyTo(new THREE.Vector3(-DUEL_OFFSET_X + 14, 10.5, 25), new THREE.Vector3(-DUEL_OFFSET_X, 3.2, 0), dur)
    } else if (side === 'B') {
      this.flyTo(new THREE.Vector3(DUEL_OFFSET_X + 14, 10.5, 25), new THREE.Vector3(DUEL_OFFSET_X, 3.2, 0), dur)
    } else {
      this.flyTo(new THREE.Vector3(0, 22, 64), new THREE.Vector3(0, 3.5, 0), dur)
    }
  }

  // ==================== GUEST LANTERNS ====================

  syncGuestLanterns(lanterns: GuestLantern[], animateNew = true) {
    this.guestLanterns.sync(lanterns, animateNew)
  }

  // ==================== SQL VISUALIZER (INCLUDING JOIN ISLE) ====================

  clearSqlViz() {
    this.buildingHighlight.clear()
    this.residentHighlight.clear()
    this.clearLabels('viz:')
    for (const o of this.vizObjs) {
      o.parent?.remove(o)
      disposeObject3D(o, this.disposeOpts())
    }
    this.vizObjs = []
    this.vizUpdaters = []
    for (const L of this.lanterns.values()) {
      L.boost = 0
      L.dim = false
    }
    for (const R of this.routes.values()) {
      ;(R.dots.material as THREE.PointsMaterial).opacity = 0.42
      ;(R.dots.material as THREE.PointsMaterial).size = 0.14
    }
  }

  visualizeSqlPlan(plan: QueryPlan, mainRows: (string | number | null)[][], comp: QueryResult | null) {
    this.clearSqlViz()
    if (!comp?.ok) return

    if (plan.kind === 'select' || plan.kind === 'where' || plan.kind === 'order') {
      const ids = comp.rows.map((r) => Number(r[0]))
      this.illuminate(plan.table, ids, plan.kind === 'where')
      if (plan.kind === 'where') this.spawnScanWave()
      const pts = this.entityPoints(plan.table, ids)
      if (pts.length) this.frameAround(pts, { elevation: 0.45, min: 14 })

      comp.rows.slice(0, 24).forEach((r, idx) => {
        const id = Number(r[0])
        const get = this.anchorFor(plan.table, id)
        if (!get) return
        const title = this.esc(plan.kind === 'order' ? `#${idx + 1} · ID ${id}` : `#${id}`)
        const sub = r[1] != null ? String(r[1]) : ''
        this.setLabel(`viz:${plan.table}:${id}`, `${title}${sub ? `<small>${this.esc(sub)}</small>` : ''}`, get, plan.kind === 'order' ? 'rank' : '')
      })
    } else if (plan.kind === 'join' && this.currentSnapshot) {
      this.buildJoinIsle(plan, comp.rows)
    } else if (plan.kind === 'group') {
      const counts = new Map(mainRows.map((r) => [String(r[0]), r[1]]))
      const groups = new Map<string, number[]>()
      for (const [id, val] of comp.rows) {
        const k = String(val)
        if (!counts.has(k)) continue
        const list = groups.get(k) ?? []
        list.push(Number(id))
        groups.set(k, list)
      }
      let gi = 0
      for (const [val, ids] of groups) {
        const color = JOIN_COLORS[gi++ % JOIN_COLORS.length]
        const pts = this.entityPoints(plan.table, ids)
        if (!pts.length) continue
        if (plan.table === 'buildings') ids.forEach((id) => this.buildingHighlight.set(id, 'on'))
        const c = new THREE.Vector3()
        pts.forEach((p) => c.add(p))
        c.divideScalar(pts.length)
        c.y = Math.max(...pts.map((p) => p.y)) + 2.8
        this.setLabel(
          `viz:group:${val}`,
          `${this.esc(counts.get(val))}<small>${this.esc(plan.col)} = ${this.esc(val)}</small>`,
          (v) => v.copy(c),
          'group',
        ).el.style.setProperty('--gc', color)
      }
      this.frameAround(this.entityPoints(plan.table, []), { elevation: 0.9, min: 24 })
    }
  }

  private buildJoinIsle(
    plan: Extract<QueryPlan, { kind: 'join' }>,
    pairs: (string | number | null)[][],
  ) {
    if (!this.currentSnapshot) return
    const snap = this.currentSnapshot
    const rowsA = snap[plan.A] as unknown as Record<string, unknown>[]
    const rowsB = snap[plan.B] as unknown as Record<string, unknown>[]
    const byA = new Map(rowsA.map((r) => [Number(r.id), r]))
    const byB = new Map(rowsB.map((r) => [Number(r.id), r]))

    const joinPos = new THREE.Vector3(0, 22, 4)
    const g = new THREE.Group()
    g.position.copy(joinPos)
    this.scene.add(g)
    this.vizObjs.push(g)

    const rad = outline(6.2, 919)
    g.add(mesh(islandBodyGeometry(6.0, 919, rad), this.mats.rock, false, true))
    const cap = mesh(capShapeGeometry(rad), this.mats.grass, false, true)
    cap.position.y = 0.02
    g.add(cap)

    const showA = rowsA.slice(0, 12)
    const showB = rowsB.slice(0, 12)
    const n = Math.max(showA.length, showB.length, 1)
    const sp = 0.65
    const top = 1.6 + (n - 1) * sp
    const rowY = (i: number) => top - i * sp
    const cx = 3.4

    const makePlaque = (text: string, x: number, y: number, color: string) => {
      const c = document.createElement('canvas')
      c.width = 768
      c.height = 128
      const ctx = c.getContext('2d')!
      ctx.fillStyle = 'rgba(10, 13, 24, 0.92)'
      ctx.fillRect(4, 4, 760, 120)
      ctx.strokeStyle = color
      ctx.lineWidth = 4
      ctx.strokeRect(4, 4, 760, 120)
      ctx.fillStyle = '#ece6da'
      ctx.font = '500 44px "Geist Mono", monospace'
      ctx.textBaseline = 'middle'
      ctx.fillText(text.slice(0, 28), 26, 66)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(3.5, 0.56),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, toneMapped: false }),
      )
      m.position.set(x, y, 0)
      g.add(m)
      return m
    }

    const posA = new Map<number, number>()
    const posB = new Map<number, number>()
    showA.forEach((r, i) => {
      const id = Number(r.id)
      posA.set(id, rowY(i))
      makePlaque(`#${id} ${String(r.name ?? r.kind ?? r.color ?? '')}`, -cx, rowY(i), '#f2c27b')
    })
    showB.forEach((r, i) => {
      const id = Number(r.id)
      posB.set(id, rowY(i))
      makePlaque(`#${id} ${String(r.name ?? r.kind ?? r.color ?? '')}`, cx, rowY(i), '#8fd0e8')
    })
    makePlaque(`JOIN ISLE · ${plan.A} ⋈ ${plan.B}`, 0, top + 1.15, '#c7a3d9')

    pairs.slice(0, 40).forEach(([aRaw, bRaw], idx) => {
      const a = Number(aRaw)
      const b = bRaw == null ? null : Number(bRaw)
      const ya = posA.get(a)
      if (ya === undefined) return
      const from = new THREE.Vector3(-cx + 1.75, ya, 0.04)
      if (b === null || !posB.has(b)) {
        const line = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.LineCurve3(from, new THREE.Vector3(0, ya, 0.04)), 6, 0.03, 6),
          new THREE.MeshBasicMaterial({ color: '#f08f7a', toneMapped: false }),
        )
        g.add(line)
        return
      }
      const yb = posB.get(b)!
      const to = new THREE.Vector3(cx - 1.75, yb, 0.04)
      const curve = new THREE.CubicBezierCurve3(
        from,
        from.clone().add(new THREE.Vector3(1.2, 0, 0.35)),
        to.clone().add(new THREE.Vector3(-1.2, 0, 0.35)),
        to,
      )
      const col = JOIN_COLORS[idx % JOIN_COLORS.length]
      g.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(curve, 28, 0.032, 6),
          new THREE.MeshBasicMaterial({ color: col, toneMapped: false }),
        ),
      )
      void byA
      void byB
    })

    const target = joinPos.clone().add(new THREE.Vector3(-1.4, top * 0.55, 0))
    this.flyTo(target.clone().add(new THREE.Vector3(0, 1.8, 22.5)), target, 2.0)
  }

  private illuminate(table: MappedTable, ids: number[], dimOthers: boolean) {
    const set = new Set(ids)
    if (table === 'buildings') {
      for (const id of this.buildings.keys()) {
        if (set.has(id)) this.buildingHighlight.set(id, 'on')
        else if (dimOthers) this.buildingHighlight.set(id, 'dim')
      }
    } else if (table === 'lanterns') {
      for (const L of this.lanterns.values()) {
        L.boost = set.has(L.id) ? 1 : 0
        L.dim = dimOthers && !set.has(L.id)
      }
    } else if (table === 'routes') {
      for (const R of this.routes.values()) {
        const on = set.has(R.id)
        ;(R.dots.material as THREE.PointsMaterial).opacity = on ? 0.95 : dimOthers ? 0.12 : 0.42
        ;(R.dots.material as THREE.PointsMaterial).size = on ? 0.24 : 0.14
      }
    } else if (table === 'residents') {
      for (const rid of ids) {
        for (const [bid, list] of this.residentsByBuilding) {
          const k = list.indexOf(rid)
          if (k >= 0) {
            const b = this.buildings.get(bid)
            if (b && b.windows.length) {
              this.residentHighlight.add(`${bid}:${Math.min(k, b.windows.length - 1)}`)
            }
          }
        }
      }
    }
  }

  private spawnScanWave() {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1, 96),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.75, 0.85, 1.25),
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 1.6
    this.scene.add(ring)
    this.vizObjs.push(ring)
    let t = 0
    this.vizUpdaters.push((dt) => {
      t += dt
      ring.scale.setScalar(1 + t * 20)
      ;(ring.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.max(0, 1 - t / 2.2)
      if (t >= 2.2) {
        ring.parent?.remove(ring)
        disposeObject3D(ring, this.disposeOpts())
        const idx = this.vizObjs.indexOf(ring)
        if (idx >= 0) this.vizObjs.splice(idx, 1)
        return false
      }
      return true
    })
  }

  private anchorFor(table: MappedTable, id: number): ((v: THREE.Vector3) => THREE.Vector3 | null) | null {
    if (table === 'buildings') {
      const e = this.buildings.get(id)
      return e ? (v) => e.anchor.getWorldPosition(v) : null
    }
    if (table === 'islands') {
      const e = this.islands.get(id)
      return e ? (v) => e.anchor.getWorldPosition(v) : null
    }
    if (table === 'decorations') {
      const e = this.decorations.get(id)
      return e ? (v) => e.anchor.getWorldPosition(v) : null
    }
    if (table === 'lanterns') {
      const e = this.lanterns.get(id)
      return e ? (v) => e.group.getWorldPosition(v).add(new THREE.Vector3(0, 0.35, 0)) : null
    }
    if (table === 'routes') {
      const e = this.routes.get(id)
      return e ? (v) => v.copy(e.anchor) : null
    }
    return null
  }

  private entityPoints(table: MappedTable, ids: number[]): THREE.Vector3[] {
    const list =
      ids.length > 0
        ? ids
        : table === 'islands'
          ? [...this.islands.keys()]
          : table === 'buildings'
            ? [...this.buildings.keys()]
            : table === 'decorations'
              ? [...this.decorations.keys()]
              : table === 'lanterns'
                ? [...this.lanterns.keys()]
                : [...this.routes.keys()]
    return list
      .map((id) => this.anchorFor(table, id)?.(new THREE.Vector3()))
      .filter((v): v is THREE.Vector3 => Boolean(v))
  }

  // ==================== CAMERA & CAPTURE ====================

  setSelection(selection: EntitySelection | null) {
    this.selectedEntity = selection
    this.updateSelectionRing()
  }

  private updateSelectionRing() {
    if (!this.selectedEntity) {
      this.selectionRing.visible = false
      return
    }
    const { table, id } = this.selectedEntity
    if (table === 'buildings') {
      const b = this.buildings.get(id)
      if (!b) {
        this.selectionRing.visible = false
        return
      }
      const p = b.group.getWorldPosition(new THREE.Vector3())
      const r = Math.max(b.size.x, b.size.z) * 0.62 * b.group.scale.x
      this.selectionRing.position.set(p.x, p.y + 0.09, p.z)
      this.selectionRing.scale.setScalar(Math.max(1.0, r))
      this.selectionRing.visible = true
    } else if (table === 'decorations') {
      const d = this.decorations.get(id)
      if (!d) {
        this.selectionRing.visible = false
        return
      }
      const p = d.group.getWorldPosition(new THREE.Vector3())
      this.selectionRing.position.set(p.x, p.y + 0.09, p.z)
      this.selectionRing.scale.setScalar(1.1 * d.group.scale.x)
      this.selectionRing.visible = true
    } else if (table === 'lanterns') {
      const l = this.lanterns.get(id)
      if (!l) {
        this.selectionRing.visible = false
        return
      }
      const p = l.group.getWorldPosition(new THREE.Vector3())
      this.selectionRing.position.set(p.x, p.y - 0.1, p.z)
      this.selectionRing.scale.setScalar(0.65)
      this.selectionRing.visible = true
    } else {
      this.selectionRing.visible = false
    }
  }

  focusEntity(table: MappedTable, id: number) {
    const get = this.anchorFor(table, id)
    if (!get) return
    const pt = get(new THREE.Vector3())
    if (pt) this.frameAround([pt], { elevation: 0.34, min: table === 'islands' ? 18 : 10 })
  }

  flyTo(pos: THREE.Vector3, target: THREE.Vector3, dur = 2.0) {
    this.controls.autoRotate = false
    // Reduced motion: keep a very short move so players stay oriented, no long sweeps
    if (this.reducedMotion) dur = Math.min(dur, 0.25)
    if (dur <= 0) {
      this.camera.position.copy(pos)
      this.controls.target.copy(target)
      this.cine = { kind: null }
      return
    }
    this.cine = {
      kind: 'tween',
      t: 0,
      dur,
      p0: this.camera.position.clone(),
      t0: this.controls.target.clone(),
      p1: pos.clone(),
      t1: target.clone(),
    }
  }

  frameAround(points: THREE.Vector3[], { elevation = 0.48, min = 12 } = {}) {
    if (!points.length) return
    const c = new THREE.Vector3()
    points.forEach((p) => c.add(p))
    c.divideScalar(points.length)
    let r = 0
    points.forEach((p) => (r = Math.max(r, p.distanceTo(c))))
    const d = Math.max(min, r * 2.3)
    const az = Math.atan2(this.camera.position.x - this.controls.target.x, this.camera.position.z - this.controls.target.z)
    const pos = c
      .clone()
      .add(
        new THREE.Vector3(Math.sin(az) * Math.cos(elevation), Math.sin(elevation), Math.cos(az) * Math.cos(elevation)).multiplyScalar(
          d,
        ),
      )
    this.flyTo(pos, c, 1.8)
  }

  zoom(factor: number) {
    this.interruptCamera()
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(factor)
    const clamped = offset.setLength(Math.max(6, Math.min(90, offset.length())))
    this.flyTo(this.controls.target.clone().add(clamped), this.controls.target.clone(), 0.75)
  }

  resetCamera(dur = 1.4) {
    this.interruptCamera()
    const { pos, target } = this.getHeroCameraView()
    this.flyTo(pos, target, dur)
    if (dur <= 0) {
      this.controls.update()
    }
  }

  /** Accessibility: stop auto-orbit and shorten camera flights */
  setReducedMotion(on: boolean) {
    this.reducedMotion = on
    if (on) this.controls.autoRotate = false
  }

  /** Language-aware text used inside scene labels */
  setLabelText(text: Partial<SceneLabelText>) {
    this.labelText = { ...this.labelText, ...text }
  }

  setAutoOrbit(on: boolean) {
    this.orbitEnabled = on
    if (!on) this.controls.autoRotate = false
    else this.lastInputAt = 0
  }

  setLampTags(on: boolean) {
    this.lampTagsVisible = on
    this.refreshLampTags()
  }

  setDrawerOffset(open: boolean) {
    this.drawerOpen = open
    this.viewShift = open && window.innerWidth > 900 ? -window.innerWidth * 0.11 : 0
  }

  setWeather(preset: WeatherPreset) {
    this.weather.setPreset(preset)
  }

  capturePostcard(opts: PostcardOptions): string {
    const prevRing = this.selectionRing.visible
    this.selectionRing.visible = false
    try {
      return renderPostcardDataUrl(this.canvas, () => this.composer.render(), opts)
    } finally {
      this.selectionRing.visible = prevRing
    }
  }

  captureThumbnail(): string {
    const prevRing = this.selectionRing.visible
    this.selectionRing.visible = false
    try {
      return renderThumbnailDataUrl(this.canvas, () => this.composer.render())
    } finally {
      this.selectionRing.visible = prevRing
    }
  }

  async recordAutoReel(durationSec = 8, onProgress?: (ratio: number) => void): Promise<Blob> {
    const prevRing = this.selectionRing.visible
    this.selectionRing.visible = false
    const center = new THREE.Vector3(this.worldCenter.x, this.worldCenter.y + 3.6, this.worldCenter.z)
    const startAngle = Math.atan2(this.camera.position.x - center.x, this.camera.position.z - center.z)
    this.controls.autoRotate = false
    this.cine = {
      kind: 'reel',
      t: 0,
      dur: durationSec,
      radius: Math.max(28, this.worldSpread * 2.8),
      startAngle,
      center,
    }
    try {
      return await recordCanvasReel(this.canvas, durationSec * 1000, onProgress)
    } finally {
      this.cine = { kind: null }
      this.selectionRing.visible = prevRing
    }
  }

  private interruptCamera() {
    this.lastInputAt = performance.now()
    if (this.cine.kind && this.cine.kind !== 'reel') this.cine = { kind: null }
    this.controls.autoRotate = false
  }

  // ==================== LABELS & PARTICLES ====================

  private esc(s: unknown): string {
    return String(s ?? 'NULL').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  }

  private setLabel(
    key: string,
    html: string,
    get: (v: THREE.Vector3) => THREE.Vector3 | null,
    cls = '',
  ): ProjectedLabel {
    let L = this.labels.get(key)
    if (!L) {
      const el = document.createElement('div')
      this.labelContainer.appendChild(el)
      L = { el, get, cls }
      this.labels.set(key, L)
    }
    L.el.className = `tag ${cls}`
    L.el.innerHTML = html
    L.get = get
    L.cls = cls
    return L
  }

  private clearLabels(prefix = '') {
    for (const [k, L] of this.labels) {
      if (k.startsWith(prefix)) {
        L.el.remove()
        this.labels.delete(k)
      }
    }
  }

  private refreshLampTags() {
    this.clearLabels('lamp:')
    if (!this.lampTagsVisible) return
    for (const L of this.lanterns.values()) {
      if (L.dying) continue
      const id = L.id
      const hex = lightColor(L.row.color).hex
      this.setLabel(
        `lamp:${id}`,
        `<i class="sw ${L.row.active ? '' : 'off'}" style="--c:${hex}"></i>#${id}`,
        (v) => {
          const e = this.lanterns.get(id)
          return e && !e.dying ? e.group.getWorldPosition(v).add(new THREE.Vector3(0, -0.22, 0)) : null
        },
        'lamp',
      )
    }
  }

  private updateLabels() {
    const w = window.innerWidth
    const h = window.innerHeight
    if (w <= 0 || h <= 0) return
    for (const L of this.labels.values()) {
      const p = L.get(this.tmpVec)
      if (!p) {
        L.el.style.display = 'none'
        continue
      }
      p.project(this.camera)
      if (p.z > 1 || Math.abs(p.x) > 1.15 || Math.abs(p.y) > 1.15) {
        L.el.style.display = 'none'
        continue
      }
      L.el.style.display = ''
      L.el.style.transform = `translate(${(p.x * 0.5 + 0.5) * w}px, ${(-p.y * 0.5 + 0.5) * h}px) ${
        L.cls.includes('lamp') ? 'translate(-50%, 4px)' : 'translate(-50%, -100%)'
      }`
    }
  }

  private burst(pos: THREE.Vector3, kind: 'assemble' | 'dissolve') {
    const n = 42
    const arr = new Float32Array(n * 3)
    const vel: THREE.Vector3[] = []
    const rnd = mulberry32(Math.floor(Math.abs(pos.x * 100 + pos.z * 7)) + 1)
    for (let i = 0; i < n; i++) {
      const d = new THREE.Vector3(rnd() - 0.5, rnd() - 0.25, rnd() - 0.5)
        .normalize()
        .multiplyScalar(0.5 + rnd() * 1.1)
      const p = kind === 'assemble' ? pos.clone().add(d) : pos.clone()
      arr.set([p.x, p.y, p.z], i * 3)
      vel.push(kind === 'assemble' ? d.clone().negate() : d.multiplyScalar(0.75).add(new THREE.Vector3(0, 0.5, 0)))
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3))
    const p = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        color: '#ffc781',
        size: 0.085,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.scene.add(p)
    this.bursts.push({ p, vel, t: 0, dur: kind === 'assemble' ? 1.0 : 1.4 })
  }

  // ==================== FRAME LOOP ====================

  private windowTarget(item: WindowItem): number {
    const b = this.buildings.get(item.b)
    if (!b) return 0.03
    const k = b.windows.indexOf(item)
    const lived = (this.residentsByBuilding.get(item.b) ?? []).length
    let v = !b.row.occupied
      ? 0.05
      : k < lived
        ? 1.12 + item.base * 0.35
        : item.base < 0.62
          ? 0.08
          : 0.22 + item.base * 0.28
    const hl = this.buildingHighlight.get(item.b)
    if (hl === 'on') v = Math.max(v, 0.48) * 2.25
    else if (hl === 'dim') v *= 0.3
    if (this.residentHighlight.has(`${item.b}:${k}`)) v = Math.max(v, 0.6) * 3.1
    if (this.hoverBuildingId === item.b) v = Math.max(v, 0.3) * 1.5
    return v
  }

  private frame = () => {
    if (this.disposed) return
    const dt = Math.min(this.clock.getDelta(), 0.05)
    this.elapsed += dt

    // Camera director
    if (this.cine.kind === 'tween') {
      this.cine.t += dt
      const k = ease(clamp01(this.cine.t / this.cine.dur))
      this.camera.position.lerpVectors(this.cine.p0, this.cine.p1, k)
      this.controls.target.lerpVectors(this.cine.t0, this.cine.t1, k)
      if (this.cine.t >= this.cine.dur) this.cine = { kind: null }
    } else if (this.cine.kind === 'reel') {
      this.cine.t += dt
      const k = clamp01(this.cine.t / this.cine.dur)
      const a = this.cine.startAngle + k * Math.PI * 2
      const y = this.cine.center.y + 4.0 + Math.sin(k * Math.PI) * 9.5
      const r = this.cine.radius - Math.sin(k * Math.PI) * 5.0
      this.camera.position.set(
        this.cine.center.x + Math.cos(a) * r,
        y,
        this.cine.center.z + Math.sin(a) * r,
      )
      this.controls.target.copy(this.cine.center)
      if (k >= 1) this.cine = { kind: null }
    } else if (this.orbitEnabled && !this.reducedMotion && !this.placingItem && performance.now() - this.lastInputAt > 7500) {
      this.controls.autoRotate = true
    }

    const curShift = this.camera.view?.offsetX ?? 0
    const nextShift = curShift + (this.viewShift - curShift) * Math.min(1, dt * 4)
    if (Math.abs(nextShift) > 0.5 && window.innerWidth > 0 && window.innerHeight > 0) {
      this.camera.setViewOffset(window.innerWidth, window.innerHeight, nextShift, 0, window.innerWidth, window.innerHeight)
    } else if (this.camera.view) {
      this.camera.clearViewOffset()
    }

    // Weather & dynamic materials update (aurora roof, eclipse corona, rain/snow)
    this.weather.update(dt, this.elapsed)
    this.weather.syncCameraPosition(this.camera.position)
    this.mats.updateDynamicMaterials(this.elapsed)
    const wind = this.weather.windSpeed

    // Shared Sky LOD, Duel Scene & Sky Blitz Arena updates
    this.sharedSky.update(dt, this.elapsed, this.camera)
    this.duelScene.update(dt, this.elapsed, wind)
    this.blitzScene.update(dt, this.elapsed)
    if (this.championCrown) {
      this.championCrown.rotation.y += dt * 0.7
      this.championCrown.position.y = this.worldCenter.y + 15.8 + Math.sin(this.elapsed * 1.4) * 0.3
    }

    // Floating islands gentle bob + rise
    for (const isl of this.islands.values()) {
      if (isl.rise < 1) {
        isl.rise = Math.min(1, isl.rise + dt / 2.0)
        if (isl.rise === 1) this.burst(isl.group.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 'assemble')
      }
      const climb = (1 - ease(isl.rise)) * 16
      isl.group.position.y = isl.baseY - climb + Math.sin(this.elapsed * 0.35 + isl.phase) * 0.06
    }

    // Building & decoration spawn scale animations
    for (const b of this.buildings.values()) {
      if (b.spawn < 1) {
        b.spawn = Math.min(1, b.spawn + dt / 0.9)
        const targetScale = this.clampScale(b.row.scale)
        b.group.scale.setScalar(Math.max(0.01, targetScale * ease(b.spawn)))
      }
    }
    for (const d of this.decorations.values()) {
      if (d.spawn < 1) {
        d.spawn = Math.min(1, d.spawn + dt / 0.85)
        const targetScale = this.clampScale(d.row.scale)
        d.group.scale.setScalar(Math.max(0.01, targetScale * ease(d.spawn)))
      }
    }

    // Roof color tweens
    for (let i = this.roofTweens.length - 1; i >= 0; i--) {
      const r = this.roofTweens[i]
      r.t = Math.min(1, r.t + dt / 1.1)
      r.m.color.lerpColors(r.from, r.to, ease(r.t))
      if (r.t >= 1) this.roofTweens.splice(i, 1)
    }

    // Flags waving with wind
    for (const f of this.flags) {
      const pos = f.geo.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const x = f.base[i * 3]
        pos.setZ(i, Math.sin(x * 7 - this.elapsed * 3.2 * wind + f.phase) * 0.065 * (x / f.w))
      }
      pos.needsUpdate = true
    }

    // Custom entity animators (windmills, observatory dome, waterfalls, airships, birds, fireflies, etc.)
    for (const fn of this.animators) fn(dt, this.elapsed, wind)

    // Lit windows
    for (const batch of this.winBatches) {
      for (const it of batch.items) {
        let target = this.windowTarget(it)
        if (it.flick) {
          target *=
            1 -
            it.flick *
              (0.5 + 0.5 * Math.sin(this.elapsed * 6.3 + it.phase)) *
              (noise3(this.elapsed * 1.7, it.phase, 0, 3) > 0.55 ? 1 : 0.2)
        }
        it.cur += (target - it.cur) * Math.min(1, dt * 3.2)
        batch.inst.setColorAt(it.index, this.tmpColor.copy(WARM_WIN).multiplyScalar(it.cur))
      }
      if (batch.inst.instanceColor) batch.inst.instanceColor.needsUpdate = true
    }

    // Data lanterns
    for (const L of [...this.lanterns.values()]) {
      const want = L.row.active ? Math.max(0, Math.min(1, this.finite(L.row.brightness, 0))) : 0
      const fl = 1 + 0.05 * Math.sin(this.elapsed * 8.3 + L.phase) + 0.035 * Math.sin(this.elapsed * 13.1 + L.phase * 2)
      if (L.dying) {
        L.dieT += dt
        if (L.dieT > 0.55 && !L.burstDone) {
          L.burstDone = true
          this.burst(L.group.getWorldPosition(new THREE.Vector3()), 'dissolve')
        }
        L.group.scale.setScalar(Math.max(0.001, LANTERN_SIZE * (1 - L.dieT / 1.0)))
        if (L.dieT > 1.05) {
          this.finalizeLanternRemoval(L)
          continue
        }
      } else {
        L.cur += (want - L.cur) * Math.min(1, dt * 2.2)
        if (L.spawn < 1) {
          L.spawn = Math.min(1, L.spawn + dt / 0.9)
          L.group.scale.setScalar(Math.max(0.001, LANTERN_SIZE * ease(L.spawn)))
        }
      }
      if (L.colTo && L.colFrom) {
        L.colT = Math.min(1, (L.colT ?? 0) + dt / 0.85)
        L.col.lerpColors(L.colFrom, L.colTo, ease(L.colT))
        if (L.colT >= 1) L.colTo = null
      }
      const v = L.cur * fl * (1 + L.boost * 0.9) * (L.dim ? 0.35 : 1)
      L.glass.color.copy(L.col).multiplyScalar(0.14 + v * 1.9)
      L.core.material.color.copy(L.col).lerp(WHITE, 0.35).multiplyScalar(v * 1.4)
      L.core.material.opacity = Math.min(1, v * 1.2)
      L.halo.material.color.copy(L.col)
      L.halo.material.opacity = Math.min(0.95, v * 0.8)
      L.halo.scale.setScalar(0.75 + v * 1.25)
      if (L.lightSlot) {
        if (this.singleRoot.visible) {
          L.group.getWorldPosition(L.lightSlot.light.position)
          L.lightSlot.light.color.copy(L.col)
          L.lightSlot.light.intensity = v * 6.5
        } else {
          L.lightSlot.light.intensity = 0
        }
      }
    }

    // Guest lanterns orbiting the castle
    this.guestLanterns.update(dt, this.elapsed)

    // Motes & particle bursts
    this.motes.position.set(
      this.sceneMode === 'single' ? this.worldCenter.x : 0,
      (this.sceneMode === 'single' ? this.worldCenter.y : 0) + Math.sin(this.elapsed * 0.2) * 0.4,
      this.sceneMode === 'single' ? this.worldCenter.z : 0,
    )
    this.motes.rotation.y = this.elapsed * 0.012
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const B = this.bursts[i]
      B.t += dt
      const pos = B.p.geometry.attributes.position
      for (let j = 0; j < pos.count; j++) {
        pos.setXYZ(j, pos.getX(j) + B.vel[j].x * dt, pos.getY(j) + B.vel[j].y * dt, pos.getZ(j) + B.vel[j].z * dt)
      }
      pos.needsUpdate = true
      ;(B.p.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - B.t / B.dur)
      if (B.t >= B.dur) {
        this.scene.remove(B.p)
        B.p.geometry.dispose()
        ;(B.p.material as THREE.Material).dispose()
        this.bursts.splice(i, 1)
      }
    }

    // SQL Viz updaters & selection ring pulse
    for (let i = this.vizUpdaters.length - 1; i >= 0; i--) {
      const keep = this.vizUpdaters[i](dt, this.elapsed)
      if (keep === false) this.vizUpdaters.splice(i, 1)
    }
    if (this.selectionRing.visible) {
      ;(this.selectionRing.material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(this.elapsed * 4) * 0.25
    }

    this.controls.update()
    this.composer.render()
    this.updateLabels()

    // Adaptive pixelRatio: stay at full display resolution for a crisp image and
    // only step down when the frame rate is genuinely poor, never below 1.5x on
    // high-density screens (1x screens simply stay at 1x).
    this.fpsAcc += dt
    this.fpsN++
    this.fpsT += dt
    if (this.fpsT > 3) {
      const fps = this.fpsN / this.fpsAcc
      this.fpsAcc = this.fpsN = this.fpsT = 0
      const maxRatio = Math.min(window.devicePixelRatio || 1, 2)
      const minRatio = Math.min(maxRatio, 1.5)
      if (fps < 28 && this.pixelRatio > minRatio) {
        this.pixelRatio = Math.max(minRatio, this.pixelRatio - 0.25)
        this.renderer.setPixelRatio(this.pixelRatio)
        this.composer.setPixelRatio(this.pixelRatio)
      } else if (fps > 50 && this.pixelRatio < maxRatio) {
        this.pixelRatio = Math.min(maxRatio, this.pixelRatio + 0.25)
        this.renderer.setPixelRatio(this.pixelRatio)
        this.composer.setPixelRatio(this.pixelRatio)
      }
    }

    this.rafId = requestAnimationFrame(this.frame)
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.rafId)
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('keydown', this.onKeyDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('contextmenu', this.onContextMenu)

    this.cancelPlacement(false)
    this.clearSqlViz()
    this.clearLabels()
    this.setChampionCrown(null)

    for (const id of [...this.islands.keys()]) this.removeIslandEntity(id)
    for (const id of [...this.buildings.keys()]) this.removeBuildingEntity(id, false)
    for (const id of [...this.decorations.keys()]) this.removeDecorationEntity(id, false)
    for (const id of [...this.lanterns.keys()]) this.removeLanternEntity(id, true)
    for (const R of this.routes.values()) {
      this.singleRoot.remove(R.dots)
      R.dots.geometry.dispose()
      ;(R.dots.material as THREE.Material).dispose()
    }
    this.routes.clear()
    for (const B of this.bursts) {
      this.scene.remove(B.p)
      B.p.geometry.dispose()
      ;(B.p.material as THREE.Material).dispose()
    }
    this.bursts.length = 0
    for (const m of this.roofMats.values()) {
      this.mats.releaseRoofMaterial(m)
      m.dispose()
    }
    this.roofMats.clear()
    this.roofTweens.length = 0
    this.flags.length = 0
    this.animators.clear()
    this.pickables.length = 0
    this.winBatches.length = 0
    this.slotUse.clear()

    this.scene.remove(this.motes)
    this.motes.geometry.dispose()
    ;(this.motes.material as THREE.Material).dispose()
    this.singleRoot.remove(this.selectionRing)
    this.selectionRing.geometry.dispose()
    ;(this.selectionRing.material as THREE.Material).dispose()
    for (const slot of this.lightPool) {
      slot.light.parent?.remove(slot.light)
      slot.owner = null
    }
    this.lightPool.length = 0

    this.guestLanterns.dispose()
    this.sharedSky.dispose()
    this.duelScene.dispose()
    this.blitzScene.dispose()
    this.weather.dispose()
    this.bloom.dispose()
    this.composer.dispose()
    this.mats.dispose()
    this.TEX.dispose()
    this.controls.dispose()
    this.renderer.dispose()
  }
}
