import '@fontsource/fraunces/300.css'
import '@fontsource/fraunces/500.css'
import '@fontsource/geist-mono/400.css'
import '@fontsource/geist-mono/500.css'
import '@fontsource/ibm-plex-sans-thai/400.css'
import '@fontsource/ibm-plex-sans-thai/500.css'
window.__castleModuleRan = true
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
// every SQL call goes through these three files — see js/sql/ and sql/README.md
import { castleDb, lab } from './sql/database.js'
import { INSPECT, GUIDE, LOGIN_SQL_PARTS } from './sql/queries.js'

/* =====================================================================
   0. FLAGS · RANDOMNESS · NOISE
   ===================================================================== */
const params = new URLSearchParams(location.search)
const IS_LOCALHOST = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
const SELFTEST = IS_LOCALHOST && params.has('selftest')
const INSTANT = params.has('instant') || SELFTEST
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches
const $ = id => document.getElementById(id)
const hasOwn = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key)

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
function hash3(x, y, z, s) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177) ^ Math.imul(s | 0, 1103515245); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296 }
function noise3(x, y, z, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf)
  const L = (a, b, t) => a + (b - a) * t, h = (i, j, k) => hash3(xi + i, yi + j, zi + k, s)
  return L(L(L(h(0,0,0), h(1,0,0), u), L(h(0,1,0), h(1,1,0), u), v), L(L(h(0,0,1), h(1,0,1), u), L(h(0,1,1), h(1,1,1), u), v), w)
}
function fbm(x, y, z, s = 0, oct = 4) { let a = 0, f = 1, amp = .5, n = 0; for (let i = 0; i < oct; i++) { a += amp * noise3(x * f, y * f, z * f, s + i * 17); n += amp; f *= 2.03; amp *= .5 } return a / n }
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
const clamp01 = t => Math.min(1, Math.max(0, t))

/* =====================================================================
   1. RENDERER · SCENE · CAMERA · POST
   ===================================================================== */
const canvas = $('scene')
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
let pixelRatio = Math.min(devicePixelRatio, 2)
renderer.setPixelRatio(pixelRatio)
renderer.setSize(innerWidth, innerHeight)
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.22
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap

const scene = new THREE.Scene()
const FOG = new THREE.Color('#0e1528')
scene.fog = new THREE.FogExp2(FOG, 0.0105)
const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.1, 1200)
camera.position.set(17, 12.5, 28)

const controls = new OrbitControls(camera, canvas)
controls.target.set(0, 4, -1)
controls.enableDamping = true
controls.dampingFactor = 0.06
controls.minDistance = 6
controls.maxDistance = 95
controls.maxPolarAngle = Math.PI * 0.62
controls.autoRotateSpeed = 0.28
controls.zoomSpeed = 0.7
controls.rotateSpeed = 0.55

const composer = new EffectComposer(renderer)
composer.addPass(new RenderPass(scene, camera))
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.62, 0.55, 0.92)
composer.addPass(bloom)
composer.addPass(new OutputPass())

/* =====================================================================
   2. PROCEDURAL TEXTURES (seeded canvas)
   ===================================================================== */
function canvasTex(size, painter, { srgb = true, repeat = 1 } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = size
  const g = c.getContext('2d'); painter(g, size)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat)
  t.anisotropy = 4
  return t
}
function pixels(g, size, fn) {
  const img = g.createImageData(size, size), d = img.data
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const [r, gg, b] = fn(x, y); const i = (y * size + x) * 4; d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255 }
  g.putImageData(img, 0, 0)
}
const TEX = {}
TEX.plaster = canvasTex(256, (g, s) => pixels(g, s, (x, y) => { const n = fbm(x / 34, y / 34, 0, 3, 4), f = noise3(x / 3, y / 3, 1, 9); const v = 222 + (n - .5) * 34 + (f - .5) * 10; return [v + 6, v + 2, v - 6] }))
TEX.stone = canvasTex(256, (g, s) => pixels(g, s, (x, y) => {
  const row = Math.floor(y / 32), off = (row % 2) * 24, col = Math.floor((x + off) / 48)
  const bx = (x + off) % 48, by = y % 32, mortar = bx < 2 || by < 2
  const tone = hash3(row, col, 0, 5), n = fbm(x / 12, y / 12, row, 7, 3)
  if (mortar) return [96, 88, 78]
  const v = 150 + tone * 45 + (n - .5) * 40; return [v + 8, v, v - 14]
}))
TEX.roof = canvasTex(256, (g, s) => pixels(g, s, (x, y) => {
  const row = Math.floor(y / 16), off = (row % 2) * 10, bx = ((x + off) % 20) / 20, by = (y % 16) / 16
  const scallop = Math.pow(by, 1.4) * (1 - Math.pow(Math.abs(bx - .5) * 2, 3) * .35)
  const tone = hash3(row, Math.floor((x + off) / 20), 2, 11)
  const v = 120 + scallop * 110 + tone * 26 - (by > .9 ? 60 : 0); return [v, v, v]
}))
TEX.wood = canvasTex(256, (g, s) => pixels(g, s, (x, y) => {
  const plank = Math.floor(y / 32), grain = Math.sin(x / 5 + fbm(x / 60, y / 8, plank, 21, 3) * 9) * .5 + .5
  const v = 120 + grain * 38 + hash3(plank, 0, 0, 4) * 30 - (y % 32 < 1 ? 50 : 0); return [v + 38, v + 6, v - 30]
}))
TEX.grass = canvasTex(256, (g, s) => pixels(g, s, (x, y) => { const n = fbm(x / 22, y / 22, 0, 31, 4), f = noise3(x / 2.5, y / 2.5, 0, 33); const v = .65 + n * .5 + (f - .5) * .25; return [74 * v, 104 * v, 58 * v] }), { repeat: 3 })
TEX.rock = canvasTex(256, (g, s) => pixels(g, s, (x, y) => { const n = fbm(x / 18, y / 18, 0, 41, 5), c = noise3(x / 4, y / 4, 0, 43); const v = 110 + n * 120 + (c - .5) * 40; return [v, v * .98, v * .95] }), { srgb: true, repeat: 2 })
TEX.window = canvasTex(64, (g, s) => {
  const grad = g.createRadialGradient(s / 2, s * .55, 2, s / 2, s / 2, s * .7)
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#b7a28a'); g.fillStyle = grad; g.fillRect(0, 0, s, s)
  g.fillStyle = '#2a1a10'; g.fillRect(s / 2 - 2, 0, 4, s); g.fillRect(0, s * .45, s, 4)
  g.strokeStyle = '#2a1a10'; g.lineWidth = 6; g.strokeRect(0, 0, s, s)
})
TEX.awning = canvasTex(128, (g, s) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#e9dcc2' : '#a8392e'; g.fillRect(i * s / 8, 0, s / 8, s) } })
TEX.cloud = canvasTex(256, (g, s) => {
  const rnd = mulberry32(77)
  for (let i = 0; i < 26; i++) {
    const x = s * (.22 + rnd() * .56), y = s * (.38 + rnd() * .3), r = s * (.1 + rnd() * .2)
    const gr = g.createRadialGradient(x, y, 0, x, y, r)
    gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(.6, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill()
  }
}, { srgb: true })
TEX.cloud.wrapS = TEX.cloud.wrapT = THREE.ClampToEdgeWrapping
TEX.glow = canvasTex(64, (g, s) => { const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s) })
TEX.glow.wrapS = TEX.glow.wrapT = THREE.ClampToEdgeWrapping
TEX.moon = canvasTex(256, (g, s) => pixels(g, s, (x, y) => { const n = fbm(x / 40, y / 40, 0, 61, 5), m = fbm(x / 14, y / 14, 0, 63, 3); const v = 214 + (n - .5) * 70 - (m > .62 ? 28 : 0); return [v, v, v * .97] }))

/* =====================================================================
   3. MATERIALS
   ===================================================================== */
const MAT = {
  plaster: new THREE.MeshStandardMaterial({ map: TEX.plaster, color: '#f1ebe0', roughness: .93 }),
  plasterWarm: new THREE.MeshStandardMaterial({ map: TEX.plaster, color: '#e9dcc6', roughness: .93 }),
  stone: new THREE.MeshStandardMaterial({ map: TEX.stone, color: '#d2bea3', roughness: .86 }),
  stoneDark: new THREE.MeshStandardMaterial({ map: TEX.stone, color: '#9c8a74', roughness: .9 }),
  wood: new THREE.MeshStandardMaterial({ map: TEX.wood, color: '#a8724a', roughness: .74 }),
  woodDark: new THREE.MeshStandardMaterial({ map: TEX.wood, color: '#6a4630', roughness: .8 }),
  iron: new THREE.MeshStandardMaterial({ color: '#2b2c31', metalness: .75, roughness: .42 }),
  grass: new THREE.MeshStandardMaterial({ map: TEX.grass, color: '#a9c08a', roughness: .96 }),
  path: new THREE.MeshStandardMaterial({ map: TEX.stone, color: '#b8a58c', roughness: .9 }),
  rock: new THREE.MeshStandardMaterial({ map: TEX.rock, vertexColors: true, roughness: .97 }),
  root: new THREE.MeshStandardMaterial({ color: '#3a2b20', roughness: 1 }),
  flag: new THREE.MeshStandardMaterial({ color: '#e7c04a', roughness: .78, side: THREE.DoubleSide }),
  awning: new THREE.MeshStandardMaterial({ map: TEX.awning, roughness: .85, side: THREE.DoubleSide }),
  flower: new THREE.MeshStandardMaterial({ color: '#c8576a', roughness: .8 }),
  leaf: new THREE.MeshStandardMaterial({ color: '#4d6b3a', roughness: .9 }),
  door: new THREE.MeshStandardMaterial({ map: TEX.wood, color: '#5b3a26', roughness: .78 }),
  shutter: new THREE.MeshStandardMaterial({ map: TEX.wood, color: '#5f7a6a', roughness: .8 }),
  glass: new THREE.MeshStandardMaterial({ color: '#ffcf8f', emissive: '#ffb066', emissiveIntensity: 2.4, roughness: .3 }),
  stringBulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.55, .72), toneMapped: false }),
  wire: new THREE.LineBasicMaterial({ color: '#1c1a18' }),
}
const SHARED_MATS = new Set(Object.values(MAT))
const SHARED_TEX = new Set(Object.values(TEX))
function disposeTree(root) {
  if (!root || typeof root.traverse !== 'function') return
  const seenGeo = new Set(), seenMat = new Set(), seenTex = new Set()
  root.traverse(o => {
    // THREE.Sprite shares a global singleton BufferGeometry across all sprites; never dispose it
    if (!o.isSprite && o.geometry && typeof o.geometry.dispose === 'function' && !seenGeo.has(o.geometry)) {
      seenGeo.add(o.geometry)
      o.geometry.dispose()
    }
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []
    for (const m of mats) {
      if (!m || seenMat.has(m) || SHARED_MATS.has(m)) continue
      seenMat.add(m)
      if (m.map && typeof m.map.dispose === 'function' && !seenTex.has(m.map) && !SHARED_TEX.has(m.map)) {
        seenTex.add(m.map)
        m.map.dispose()
      }
      if (typeof m.dispose === 'function') m.dispose()
    }
  })
}
const ROOF_HEX = { red: '#a2362b', green: '#56713f', slate: '#4d5d72', brown: '#6e4a31', cream: '#d8c7a0' }
/* lantern light colours: a lantern's `color` column is read here — named colours, Thai names, any CSS colour or #hex */
const LIGHT_COLORS = { warm: '#ffa64d', red: '#ff2a1f', orange: '#ff7a12', yellow: '#ffd21a', green: '#2bdc4f', blue: '#2a6bff', cyan: '#1fe0ff', purple: '#9b4dff', pink: '#ff3fa0', white: '#f4f1ea' }
const THAI_COLORS = { 'อุ่น': 'warm', 'แดง': 'red', 'ส้ม': 'orange', 'เหลือง': 'yellow', 'เขียว': 'green', 'น้ำเงิน': 'blue', 'ฟ้า': 'cyan', 'ม่วง': 'purple', 'ชมพู': 'pink', 'ขาว': 'white' }
const _cssProbe = document.createElement('canvas').getContext('2d')
const _lcCache = new Map()
function lightColor(value) {
  const raw = String(value ?? '').trim(), key = raw.toLowerCase()
  if (_lcCache.has(key)) return _lcCache.get(key)
  let out
  const name = hasOwn(THAI_COLORS, raw) ? THAI_COLORS[raw] : key
  if (hasOwn(LIGHT_COLORS, name)) out = { ok: true, hex: LIGHT_COLORS[name] }
  else if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(key)) out = { ok: true, hex: key.length === 4 ? '#' + [...key.slice(1)].map(c => c + c).join('') : key }
  else {
    // any other CSS colour (gold, magenta, rgb(…)): ask the browser; an invalid value leaves the probe unchanged
    let parsed = null
    for (const probe of ['#010203', '#040506']) { _cssProbe.fillStyle = probe; _cssProbe.fillStyle = key; if (_cssProbe.fillStyle !== probe) parsed = _cssProbe.fillStyle }
    out = parsed && /^#[0-9a-f]{6}$/i.test(parsed) ? { ok: true, hex: parsed } : { ok: false, hex: LIGHT_COLORS.warm }
  }
  _lcCache.set(key, out); return out
}
const swatch = (value, cls = '') => `<i class="sw ${cls}" style="--c:${lightColor(value).hex}"></i>`
// roof_color: the five modelled roof tones, otherwise any colour name a lantern accepts (blue, น้ำเงิน, #3060c0 …), a little darker
function roofHex(color) {
  const k = String(color ?? '').trim().toLowerCase()
  if (hasOwn(ROOF_HEX, k)) return ROOF_HEX[k]
  const c = lightColor(color)
  return c.ok ? '#' + new THREE.Color(c.hex).multiplyScalar(.6).getHexString() : '#8a7a6a'
}
function roofMaterial(color) {
  return new THREE.MeshPhysicalMaterial({ map: TEX.roof, color: roofHex(color), roughness: .52, clearcoat: .3, clearcoatRoughness: .45 })
}

/* =====================================================================
   4. SKY · MOON · STARS · LIGHTS
   ===================================================================== */
const MOON_DIR = new THREE.Vector3(-0.44, 0.15, -0.885).normalize()
const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color('#02040a') }, mid: { value: new THREE.Color('#060c1b') }, horizon: { value: new THREE.Color('#111a31') }, moonDir: { value: MOON_DIR } },
  vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 moonDir; varying vec3 vDir;
    void main(){ float h = vDir.y; vec3 c = mix(horizon, mid, smoothstep(-0.05, 0.22, h)); c = mix(c, top, smoothstep(0.22, 0.85, h));
      float m = max(dot(normalize(vDir), normalize(moonDir)), 0.0);
      c += vec3(0.30,0.36,0.52) * pow(m, 40.0) * 0.42 + vec3(0.16,0.2,0.32) * pow(m, 6.0) * 0.2;
      c = mix(c, horizon * 0.8, smoothstep(0.0, -0.5, h));
      gl_FragColor = vec4(c, 1.0); }`,
}))
sky.renderOrder = -10
scene.add(sky)

{ // stars
  const rnd = mulberry32(9), n = 420, pos = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { const th = rnd() * Math.PI * 2, y = .08 + rnd() * .92, r = Math.sqrt(1 - y * y); pos.set([Math.cos(th) * r * 560, y * 560, Math.sin(th) * r * 560], i * 3) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: '#cdd6f5', size: 1.5, sizeAttenuation: false, transparent: true, opacity: .75, fog: false, depthWrite: false }))
  stars.renderOrder = -9; sky.add(stars)
}
const moon = new THREE.Mesh(new THREE.SphereGeometry(17, 48, 32), new THREE.MeshBasicMaterial({ map: TEX.moon, color: new THREE.Color(1.12, 1.1, 1.02), fog: false, toneMapped: false }))
moon.position.copy(MOON_DIR).multiplyScalar(330)
scene.add(moon)
const moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: '#8fa3d8', transparent: true, opacity: .32, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }))
moonHalo.scale.setScalar(130); moonHalo.position.copy(moon.position); scene.add(moonHalo)

const moonLight = new THREE.DirectionalLight('#b8c6ff', 2.1)
moonLight.position.set(-24, 30, -36)
moonLight.castShadow = true
moonLight.shadow.mapSize.set(2048, 2048)
Object.assign(moonLight.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 10, far: 110 })
moonLight.shadow.bias = -0.0004
moonLight.shadow.normalBias = 0.03
scene.add(moonLight, moonLight.target)
scene.add(new THREE.HemisphereLight('#3d4c7c', '#0c0d14', 0.62))
const fill = new THREE.DirectionalLight('#7d8cc4', 0.85); fill.position.set(30, 16, 34); scene.add(fill)

/* =====================================================================
   5. THE WORLD DATA — one source of truth for SQLite rows AND geometry
   Every row below is built as a real object in the scene with a stable id.
   ===================================================================== */
const WORLD = {
  islands: [
    { id: 1, name: 'Castle Isle',  altitude: 1200, district: 'Keep',     x: 0,   z: 0,   r: 9.6, depth: 12,  seed: 101 },
    { id: 2, name: 'Ember Rest',   altitude: 1206, district: 'Hearth',   x: 18,  z: -7,  r: 3.3, depth: 5.6, seed: 202 },
    { id: 3, name: 'Porchlight',   altitude: 1192, district: 'Porch',    x: -16, z: 8,   r: 3.6, depth: 6.2, seed: 303 },
    { id: 4, name: 'Lantern Rock', altitude: 1178, district: 'Lanterns', x: 9,   z: 17,  r: 2.3, depth: 4.8, seed: 404 },
    { id: 5, name: 'Flag Spire',   altitude: 1224, district: 'Watch',    x: -9,  z: -17, r: 2.0, depth: 4.4, seed: 505 },
    { id: 6, name: 'Millbrook',    altitude: 1196, district: 'Market',   x: 25,  z: 11,  r: 5.4, depth: 8.2, seed: 606 },
    { id: 7, name: 'Thornwick',    altitude: 1216, district: 'Archive',  x: -24, z: -7,  r: 5.1, depth: 7.6, seed: 707 },
  ],
  buildings: [
    { id: 1,  island_id: 1, name: 'Great Keep',        type: 'keep',    roof_color: 'red',   occupied: 1 },
    { id: 2,  island_id: 1, name: 'Moon Tower',        type: 'tower',   roof_color: 'red',   occupied: 1 },
    { id: 3,  island_id: 1, name: 'East Tower',        type: 'tower',   roof_color: 'red',   occupied: 1 },
    { id: 4,  island_id: 1, name: 'West Tower',        type: 'tower',   roof_color: 'red',   occupied: 1 },
    { id: 5,  island_id: 1, name: 'Green Hall',        type: 'hall',    roof_color: 'green', occupied: 1 },
    { id: 6,  island_id: 1, name: 'Market Stall',      type: 'stall',   roof_color: 'cream', occupied: 0 },
    { id: 7,  island_id: 1, name: 'Lamplighter House', type: 'cottage', roof_color: 'slate', occupied: 1 },
    { id: 8,  island_id: 2, name: 'Ember Cottage',     type: 'cottage', roof_color: 'red',   occupied: 1 },
    { id: 9,  island_id: 3, name: 'Porch House',       type: 'house',   roof_color: 'slate', occupied: 1 },
    { id: 10, island_id: 5, name: 'Flag Spire',        type: 'tower',   roof_color: 'red',   occupied: 0 },
    { id: 11, island_id: 6, name: 'Mill House',        type: 'house',   roof_color: 'green', occupied: 1 },
    { id: 12, island_id: 6, name: "Baker's Rest",      type: 'cottage', roof_color: 'red',   occupied: 1 },
    { id: 13, island_id: 6, name: 'Weaver Cottage',    type: 'cottage', roof_color: 'slate', occupied: 1 },
    { id: 14, island_id: 6, name: 'Tall Barn',         type: 'barn',    roof_color: 'brown', occupied: 0 },
    { id: 15, island_id: 7, name: 'Scribe Hall',       type: 'hall',    roof_color: 'slate', occupied: 1 },
    { id: 16, island_id: 7, name: 'Thorn Cottage',     type: 'cottage', roof_color: 'green', occupied: 1 },
    { id: 17, island_id: 7, name: 'Watch Hut',         type: 'cottage', roof_color: 'brown', occupied: 0 },
  ],
  residents: [
    [1, 1, 'Aurel Vane', 'steward', 58], [2, 1, 'Mira Vane', 'astronomer', 54], [3, 2, 'Sefa Lune', 'archivist', 31],
    [4, 3, 'Tomas Reed', 'bellkeeper', 46], [5, 4, 'Ila Brand', 'cartographer', 29], [6, 5, 'Oren Pike', 'cook', 41],
    [7, 5, 'Nell Pike', 'gardener', 38], [8, 7, 'Bram Hollow', 'lamplighter', 63], [9, 8, 'Rosa Ember', 'potter', 35],
    [10, 9, 'Kit Marlow', 'weaver', 27], [11, 9, 'June Marlow', 'weaver', 25], [12, 11, 'Hugo Crane', 'miller', 52],
    [13, 12, 'Petra Bloom', 'baker', 44], [14, 13, 'Lio Fenn', 'dyer', 33], [15, 15, 'Odile Quill', 'scribe', 47],
    [16, 15, 'Yan Quill', 'apprentice', 19], [17, 16, 'Wren Thorn', 'herbalist', 36],
  ].map(([id, building_id, name, occupation, age]) => ({ id, building_id, name, occupation, age })),
  lanterns: [
    [1, 6, null, 0.8, 1, 'warm'], [2, 1, null, 0.55, 1, 'warm'], [3, 9, null, 0.9, 1, 'warm'], [4, 8, null, 0.7, 1, 'warm'], [5, null, 4, 0.85, 1, 'cyan'],
    [6, 11, null, 0.6, 1, 'warm'], [7, 12, null, 0.75, 1, 'warm'], [8, 15, null, 0.65, 1, 'purple'], [9, 17, null, 0.5, 0, 'warm'], [10, 7, null, 0.9, 1, 'warm'], [11, 5, null, 0.7, 1, 'warm'],
  ].map(([id, building_id, island_id, brightness, active, color]) => ({ id, building_id, island_id, brightness, active, color })),
  routes: [
    [1, 1, 2, 'lantern path'], [2, 1, 3, 'timber bridge'], [3, 1, 4, 'sky ferry'], [4, 1, 5, 'lantern path'], [5, 1, 6, 'timber bridge'],
    [6, 1, 7, 'lantern path'], [7, 6, 2, 'sky ferry'], [8, 7, 5, 'lantern path'], [9, 3, 7, 'sky ferry'],
  ].map(([id, from_island_id, to_island_id, route_type]) => ({ id, from_island_id, to_island_id, route_type })),
}
const altY = a => (a - 1200) * 0.38

/* =====================================================================
   6. GEOMETRY HELPERS
   ===================================================================== */
function mesh(geo, mat, cast = true, receive = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = receive; return m }
function uvBox(geo, w, h, d, k = .9) {
  const uv = geo.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] * k, uv.getY(i) * dims[f][1] * k) }
  return geo
}
function box(w, h, d, mat, x, y, z, cast = true) { const m = mesh(uvBox(new THREE.BoxGeometry(w, h, d), w, h, d), mat, cast); m.position.set(x, y, z); return m }
function cyl(rt, rb, h, mat, x, y, z, seg = 22, cast = true) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg), uv = g.attributes.uv, k = Math.PI * 2 * Math.max(rt, rb) * .45
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * h * .45)
  const m = mesh(g, mat, cast); m.position.set(x, y, z); return m
}
function cone(r, h, mat, x, y, z, seg = 24) {
  const g = new THREE.ConeGeometry(r, h, seg, 1), uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 3.2, uv.getY(i) * h * 1.2)
  const m = mesh(g, mat); m.position.set(x, y, z); return m
}
function marker(parent, kind, x, y, z, data = {}) { const o = new THREE.Object3D(); o.position.set(x, y, z); o.userData[kind] = data; parent.add(o); return o }

/* window markers become instanced quads later; one batch per island */
function win(parent, b, x, y, z, ry, w = .32, h = .46) { const o = marker(parent, 'win', x, y, z, { b, w, h }); o.rotation.y = ry; return o }
function wallWindows(parent, b, w, d, ys, counts, size = [.32, .46]) {
  const [nf, nb, nr, nl] = counts
  const put = (n, len, fn) => { for (let i = 0; i < n; i++) fn((i + 1) / (n + 1) * len - len / 2) }
  for (const y of ys) {
    put(nf, w, x => win(parent, b, x, y, d / 2 + .012, 0, ...size))
    put(nb, w, x => win(parent, b, x, y, -d / 2 - .012, Math.PI, ...size))
    put(nr, d, z => win(parent, b, w / 2 + .012, y, z, Math.PI / 2, ...size))
    put(nl, d, z => win(parent, b, -w / 2 - .012, y, z, -Math.PI / 2, ...size))
  }
}
function ringWindows(parent, b, r, ys, n, a0 = 0, size = [.26, .42]) {
  for (const [k, y] of ys.entries()) for (let i = 0; i < n; i++) {
    const a = a0 + (i + (k % 2) * .5) / n * Math.PI * 2
    win(parent, b, Math.sin(a) * (r + .012), y, Math.cos(a) * (r + .012), a, ...size)
  }
}

/* =====================================================================
   7. ARCHITECTURE KIT (procedural, hand-authored proportions)
   ===================================================================== */
const roofMats = new Map()   // building id -> roof material (so UPDATE roof_color can recolour it)
const flags = []
function roofFor(b) { if (!roofMats.has(b.id)) roofMats.set(b.id, roofMaterial(b.roof_color)); return roofMats.get(b.id) }

function gableRoof(g, mat, w, d, wallTop, pitch = .85, oh = .22) {
  const rh = pitch * d / 2, half = d / 2 + oh, ang = Math.atan(rh / (d / 2)), len = half / Math.cos(ang)
  for (const s of [1, -1]) {
    const slab = box(w + oh * 2, .1, len + .04, mat, 0, 0, 0)
    slab.rotation.x = s * ang
    slab.position.set(0, wallTop + rh - Math.sin(ang) * len / 2 + .05, s * Math.cos(ang) * len / 2)
    g.add(slab)
    const gutter = cyl(.035, .035, w + oh * 2, MAT.iron, 0, wallTop + rh - Math.sin(ang) * len - .02, s * (half + .02), 8)
    gutter.rotation.z = Math.PI / 2; g.add(gutter)
  }
  const ridge = cyl(.07, .07, w + oh * 2 + .04, mat, 0, wallTop + rh + .07, 0, 10); ridge.rotation.z = Math.PI / 2; g.add(ridge)
  const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rh)])
  for (const s of [1, -1]) {
    const gm = mesh(new THREE.ExtrudeGeometry(tri, { depth: .06, bevelEnabled: false }), MAT.plaster)
    gm.rotation.y = Math.PI / 2; gm.position.set(s * w / 2 - (s > 0 ? .06 : 0), wallTop, 0); g.add(gm)
  }
  return rh
}
function flowerBox(g, x, y, z, ry) {
  const fb = box(.42, .1, .12, MAT.wood, 0, 0, 0); const holder = new THREE.Group(); holder.position.set(x, y, z); holder.rotation.y = ry; holder.add(fb)
  for (let i = 0; i < 4; i++) { const f = mesh(new THREE.IcosahedronGeometry(.055, 0), i % 2 ? MAT.flower : MAT.leaf, false); f.position.set(-.15 + i * .1, .08, 0); holder.add(f) }
  fb.position.z = .03; g.add(holder)
}
function shutters(g, x, y, z, ry, w = .32, h = .46) {
  const holder = new THREE.Group(); holder.position.set(x, y, z); holder.rotation.y = ry
  for (const s of [-1, 1]) holder.add(box(.13, h, .03, MAT.shutter, s * (w / 2 + .085), 0, .02, false))
  g.add(holder)
}

function cottage(b, o) {
  const { w = 2.2, d = 1.8, h = 1.5, pitch = .9, chimney = true, flowers = true, door = true, walls = MAT.plaster, rows = 1 } = o
  const g = new THREE.Group(), base = .32, top = base + h
  g.add(box(w + .12, base, d + .12, MAT.stone, 0, base / 2, 0))
  g.add(box(w, h, d, walls, 0, base + h / 2, 0))
  const rh = gableRoof(g, roofFor(b), w, d, top, pitch)
  if (chimney) { g.add(box(.34, 1.0 + rh * .5, .34, MAT.stone, w * .28, top + rh * .45, -d * .2)); g.add(box(.42, .1, .42, MAT.stoneDark, w * .28, top + rh * .45 + (1 + rh * .5) / 2, -d * .2)) }
  if (door) { g.add(box(.46, .82, .06, MAT.door, w * -.18, base + .41, d / 2 + .03)); g.add(box(.6, .06, .2, MAT.stone, w * -.18, base + .86, d / 2 + .08)) }
  const ys = []; for (let r = 0; r < rows; r++) ys.push(base + h * (rows === 1 ? .56 : .32 + r * .42))
  const nf = w > 2 ? 2 : 1
  wallWindows(g, b.id, w, d, ys, [nf, nf, 1, 1])
  win(g, b.id, -w / 2 - .012, top + rh * .3, 0, -Math.PI / 2, .24, .3)
  for (const y of ys) for (let i = 0; i < nf; i++) {
    const x = (i + 1) / (nf + 1) * w - w / 2
    if (Math.abs(x - w * -.18) < .4 && y < base + .9) continue
    shutters(g, x, y, d / 2 + .012, 0); if (flowers && y === ys[0]) flowerBox(g, x, y - .3, d / 2 + .02, 0)
  }
  const sy = base + Math.min(1.05, h - .5)   // keep the lamp clear of the eave on short huts
  marker(g, 'slot', w * .1, sy, d / 2 + .16, { style: 'wall' })
  marker(g, 'slot', -w / 2 - .16, sy, d * .2, { style: 'wall', ry: -Math.PI / 2 })
  marker(g, 'slot', w / 2 + .16, sy, -d * .2, { style: 'wall', ry: Math.PI / 2 })
  marker(g, 'anchor', 0, top + rh + .55, 0)
  return g
}
function barn(b) {
  const g = cottage(b, { w: 2.6, d: 2.0, h: 2.0, pitch: 1.05, chimney: false, flowers: false, door: false, walls: MAT.woodDark })
  g.add(box(.9, 1.3, .06, MAT.door, 0, .32 + .65, 1.03))
  return g
}
function house(b, o = {}) {
  const g = cottage(b, { rows: 2, h: 2.3, ...o })
  if (o.porch) {
    const { w = 2.2, d = 1.8 } = o
    g.add(box(w * .8, .14, .9, MAT.wood, -w * .05, .32, d / 2 + .45))
    for (const s of [-1, 1]) g.add(cyl(.05, .05, 1.2, MAT.woodDark, -w * .05 + s * w * .36, .92, d / 2 + .82, 8))
    const lean = box(w * .86, .07, 1.05, roofFor(b), -w * .05, 1.6, d / 2 + .5); lean.rotation.x = .28; g.add(lean)
    marker(g, 'slot', -w * .05 + w * .36, 1.3, d / 2 + .95, { style: 'hang', porch: true })
  }
  return g
}
function tower(b, o) {
  const { r = .85, h = 6, roofH = 2.4, rows = 2, perRow = 4, slit = false, base = .9, a0 = 0 } = o
  const g = new THREE.Group()
  g.add(cyl(r * 1.1, r * 1.16, base, MAT.stone, 0, base / 2, 0, 24))
  g.add(cyl(r, r, h, MAT.plaster, 0, base + h / 2, 0, 28))
  g.add(cyl(r * 1.14, r * 1.02, .22, MAT.stone, 0, base + h + .05, 0, 28))
  g.add(cone(r * 1.32, roofH, roofFor(b), 0, base + h + .16 + roofH / 2, 0, 28))
  const peak = base + h + .16 + roofH
  g.add(cyl(.025, .025, .9, MAT.iron, 0, peak + .4, 0, 6))
  addFlag(g, 0, peak + .82, 0, .55, .3)
  const ys = []; for (let i = 0; i < rows; i++) ys.push(base + h * (.3 + i * (.55 / Math.max(1, rows - 1 || 1))))
  ringWindows(g, b.id, r, ys, perRow, a0, slit ? [.11, .55] : [.26, .42])
  marker(g, 'slot', Math.sin(a0) * (r * 1.16 + .14), base + .55, Math.cos(a0) * (r * 1.16 + .14), { style: 'wall', ry: a0 })
  marker(g, 'slot', Math.sin(a0 + 1.2) * (r * 1.16 + .14), base + .55, Math.cos(a0 + 1.2) * (r * 1.16 + .14), { style: 'wall', ry: a0 + 1.2 })
  marker(g, 'slot', Math.sin(a0 - 1.2) * (r * 1.16 + .14), base + .55, Math.cos(a0 - 1.2) * (r * 1.16 + .14), { style: 'wall', ry: a0 - 1.2 })
  marker(g, 'anchor', 0, peak + 1.2, 0)
  marker(g, 'slitView', Math.sin(a0) * (r + 2.6), base + h * .62, Math.cos(a0) * (r + 2.6))
  return g
}
function keep(b) {
  const g = new THREE.Group(), W = 3.4, H = 5.6, base = 1.0
  g.add(box(W + .4, base, W + .4, MAT.stone, 0, base / 2, 0))
  g.add(box(W, H, W, MAT.plaster, 0, base + H / 2, 0))
  g.add(box(W + .3, .24, W + .3, MAT.stone, 0, base + H + .02, 0))
  const hip = cone(W * .82, 1.5, roofFor(b), 0, base + H + .14 + .75, 0, 4); hip.rotation.y = Math.PI / 4; g.add(hip)
  g.add(cyl(.62, .7, 1.2, MAT.plaster, 0, base + H + 1.4, 0, 16))
  g.add(cone(.92, 5.2, roofFor(b), 0, base + H + 2.0 + 2.6, 0, 16))
  g.add(cyl(.025, .025, 1.0, MAT.iron, 0, base + H + 5.2 + 2.0 + .45, 0, 6))
  addFlag(g, 0, base + H + 7.6, 0, .7, .38)
  wallWindows(g, b.id, W, W, [base + 1.6, base + 3.1, base + 4.6], [2, 2, 2, 2], [.34, .52])
  win(g, b.id, 0, base + H + 1.45, .64, 0, .22, .36)
  g.add(box(.9, 1.4, .1, MAT.door, 0, base + .7, W / 2 + .05))
  const arch = cyl(.45, .45, .1, MAT.door, 0, base + 1.4, W / 2 + .05, 16, false); arch.rotation.x = Math.PI / 2; g.add(arch)
  for (const [x, y, z] of [[W * .22, base + 1.6, W / 2 + .012], [-W * .22, base + 3.1, W / 2 + .012]]) flowerBox(g, x, y - .36, z + .01, 0)
  // first slot on the open front-left: the front-right corner is tucked behind Green Hall, where a lamp could never be seen
  marker(g, 'slot', -W * .42, base + 1.0, W / 2 + .2, { style: 'wall' })
  marker(g, 'slot', W * .42, base + 1.0, W / 2 + .2, { style: 'wall' })
  marker(g, 'slot', W / 2 + .2, base + 1.0, W * .3, { style: 'wall', ry: Math.PI / 2 })
  marker(g, 'anchor', 0, base + H + 8.6, 0)
  return g
}
function hall(b, o = {}) {
  const { w = 3.8, d = 2.3, h = 2.8, balcony = false } = o
  const g = new THREE.Group(), base = .3, top = base + h
  g.add(box(w + .12, base, d + .12, MAT.stone, 0, base / 2, 0))
  g.add(box(w, h, d, MAT.plasterWarm, 0, base + h / 2, 0))
  const rh = gableRoof(g, roofFor(b), w, d, top, .8)
  g.add(box(.36, 1.3, .36, MAT.stone, -w * .3, top + rh * .5, -d * .15)); g.add(box(.44, .1, .44, MAT.stoneDark, -w * .3, top + rh * .5 + .65, -d * .15))
  wallWindows(g, b.id, w, d, [base + h * .3, base + h * .72], [3, 3, 1, 1])
  g.add(box(.6, 1.0, .06, MAT.door, 0, base + .5, d / 2 + .03))
  if (balcony) {
    const by = base + h * .55
    g.add(box(w * .7, .1, .8, MAT.wood, 0, by, d / 2 + .4))
    for (let i = 0; i <= 6; i++) g.add(cyl(.025, .025, .55, MAT.woodDark, -w * .35 + i * w * .7 / 6, by + .3, d / 2 + .78, 6, false))
    g.add(box(w * .7, .05, .05, MAT.wood, 0, by + .58, d / 2 + .78))
    for (const s of [-1, 1]) g.add(box(.06, .06, .8, MAT.woodDark, s * w * .3, by - .2, d / 2 + .4))
    marker(g, 'balcony', w * .35, by, d / 2 + .4)
  }
  marker(g, 'slot', w * .3, base + 1.1, d / 2 + .16, { style: 'wall' })
  marker(g, 'slot', -w * .3, base + 1.1, d / 2 + .16, { style: 'wall' })
  marker(g, 'slot', w / 2 + .16, base + 1.1, 0, { style: 'wall', ry: Math.PI / 2 })
  marker(g, 'anchor', 0, top + rh + .6, 0)
  return g
}
function stall(b) {
  const g = new THREE.Group()
  g.add(box(1.8, .75, .7, MAT.wood, 0, .375, 0))
  for (const [x, z] of [[-.9, -.4], [.9, -.4], [-.9, .45], [.9, .45]]) g.add(cyl(.04, .04, 1.9, MAT.woodDark, x, .95, z, 8))
  const aw = mesh(new THREE.PlaneGeometry(2.2, 1.3), MAT.awning); aw.rotation.x = -Math.PI / 2 + .42; aw.position.set(0, 1.9, .15); g.add(aw)
  for (let i = 0; i < 5; i++) g.add(box(.3, .22, .3, MAT.wood, -.6 + i * .3, .86, -.05 + (i % 2) * .08))
  for (let i = 0; i < 3; i++) { const fruit = mesh(new THREE.IcosahedronGeometry(.08, 1), i === 1 ? MAT.leaf : MAT.flower); fruit.position.set(-.5 + i * .5, 1.02, .02); g.add(fruit) }
  g.add(box(.4, .4, .4, MAT.woodDark, 1.25, .2, .3)); g.add(box(.32, .32, .32, MAT.wood, 1.3, .56, .25))
  marker(g, 'slot', .75, 1.55, .78, { style: 'hang' })
  marker(g, 'slot', -.75, 1.55, .78, { style: 'hang' })
  marker(g, 'anchor', 0, 2.6, 0)
  return g
}
function addFlag(parent, x, y, z, w, h) {
  const geo = new THREE.PlaneGeometry(w, h, 10, 3); geo.translate(w / 2, 0, 0)
  const m = mesh(geo, MAT.flag, true, false); m.position.set(x, y, z); parent.add(m)
  flags.push({ geo, base: geo.attributes.position.array.slice(), phase: flags.length * 1.7, w })
}

/* =====================================================================
   8. FLOATING ISLANDS (irregular rock undersides, grass caps, roots)
   ===================================================================== */
function outline(def, n = 56) {
  const out = []
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; out.push(def.r * (0.86 + fbm(Math.cos(a) * 1.3 + 5, Math.sin(a) * 1.3, def.seed * .01, def.seed, 3) * .34)) }
  return out
}
function islandBody(def, rad, { cap = 0 } = {}) {
  const N = rad.length, M = 18, depth = def.depth, verts = [], cols = [], idx = []
  for (let j = 0; j <= M; j++) {
    const t = j / M, prof = j === 0 ? 1 : Math.pow(1 - t, .78) * (1 + .1 * Math.sin(t * 8 + def.seed)) * (j === 1 ? 1.02 : 1)
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a)
      const n = fbm(ca * 1.6 + 3, t * 2.6, sa * 1.6, def.seed, 4)
      const rr = j === 0 ? rad[i] : rad[i] * prof * (.8 + n * .42)
      const y = j === 0 ? cap : -depth * Math.pow(t, 1.12) + (j < M ? (noise3(ca * 2.4, t * 6, sa * 2.4, def.seed + 9) - .5) * depth * .1 : 0) - (j === 1 ? .35 : 0)
      verts.push(ca * rr, y, sa * rr)
      let c = [.36, .37, .41].map(v => v * (.72 + n * .55))
      if (t < .07) c = [.32, .25, .19]
      else if (t < .5 && noise3(ca * 3, t * 4, sa * 3, def.seed + 3) > .58) c = [.24, .31, .19]
      cols.push(...c)
    }
  }
  const tip = verts.length / 3; verts.push(0, -depth - .5, 0); cols.push(.2, .2, .22)
  const v = (j, i) => j * N + (i % N)
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = v(j, i), b = v(j + 1, i), c = v(j, i + 1), d = v(j + 1, i + 1); idx.push(a, c, b, c, d, b) }
  for (let i = 0; i < N; i++) idx.push(v(M, i), v(M, i + 1), tip)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  const uvs = []; for (let k = 0; k < verts.length / 3; k++) uvs.push(Math.atan2(verts[k * 3 + 2], verts[k * 3]) * 1.4, verts[k * 3 + 1] * .35)
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals()
  return g
}
function capShape(rad, scale = 1) {
  const N = rad.length, pts = []; for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2; pts.push(new THREE.Vector2(Math.cos(a) * rad[i] * scale, -Math.sin(a) * rad[i] * scale)) }
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts), 2); g.rotateX(-Math.PI / 2)
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * .22, uv.getY(i) * .22)
  return g
}
function makeLanternMesh(style) {
  const g = new THREE.Group(), glass = MAT.glass.clone()
  const body = mesh(new THREE.CylinderGeometry(.075, .075, .17, 8), glass, false, false)
  g.add(body)
  const cap = mesh(new THREE.ConeGeometry(.12, .11, 8), MAT.iron, true, false); cap.position.y = .14; g.add(cap)
  const foot = mesh(new THREE.CylinderGeometry(.095, .08, .035, 8), MAT.iron, false, false); foot.position.y = -.1; g.add(foot)
  if (style === 'hang') { const ch = mesh(new THREE.CylinderGeometry(.008, .008, .5, 4), MAT.iron, false, false); ch.position.y = .44; g.add(ch) }
  if (style === 'wall') { const arm = mesh(new THREE.BoxGeometry(.03, .03, .22), MAT.iron, false, false); arm.position.set(0, .2, -.11); g.add(arm) }
  if (style === 'post') { const p = mesh(new THREE.CylinderGeometry(.035, .045, 1.1, 8), MAT.woodDark); p.position.y = -.65; g.add(p) }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: '#ffb46a', transparent: true, opacity: .5, depthWrite: false, blending: THREE.AdditiveBlending }))
  halo.scale.setScalar(1.1); g.add(halo)
  g.traverse(o => { o.userData.lampPart = true })
  return { group: g, glass, halo, body }
}
function roots(group, def, rad, count, rnd) {
  for (let k = 0; k < count; k++) {
    const a = rnd() * Math.PI * 2, i = Math.floor(a / (Math.PI * 2) * rad.length), r0 = rad[i] * (.55 + rnd() * .25), y0 = -def.depth * (.18 + rnd() * .2)
    const p0 = new THREE.Vector3(Math.cos(a) * r0, y0, Math.sin(a) * r0), len = 1.2 + rnd() * 2.2
    const pts = [p0]; for (let s = 1; s <= 4; s++) pts.push(p0.clone().add(new THREE.Vector3((rnd() - .5) * .5, -len * s / 4, (rnd() - .5) * .5)))
    group.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, .025 + rnd() * .03, 5), MAT.root, false, false))
  }
}

/* =====================================================================
   9. BUILD THE WORLD
   ===================================================================== */
const ENT = { islands: new Map(), buildings: new Map(), lanterns: new Map(), routes: new Map() }
const pickables = []
const decorLanterns = []
const islandGroups = []

function placeBuilding(islandGroup, b, builder, x, y, z, ry = 0) {
  const g = builder(b); g.position.set(x, y, z); g.rotation.y = ry; islandGroup.add(g)
  const ent = { id: b.id, row: b, group: g, island: islandGroup, windows: [], slots: [], anchor: null }
  g.traverse(o => { if (o.userData.anchor) ent.anchor = o; if (o.userData.slot) ent.slots.push(o); if (o.userData.slitView) ent.slitView = o; if (o.userData.balcony) ent.balcony = o })
  ENT.buildings.set(b.id, ent)
  return ent
}

function buildIsland(def, compose) {
  const rnd = mulberry32(def.seed), g = new THREE.Group()
  g.position.set(def.x, altY(def.altitude), def.z)
  const rad = outline(def)
  const body = mesh(islandBody(def, rad), MAT.rock, def.id === 1, true); g.add(body)
  const grass = mesh(capShape(rad), MAT.grass, false, true); grass.position.y = .02; g.add(grass)
  roots(g, def, rad, def.id === 1 ? 14 : 4 + Math.floor(def.r), rnd)
  const ent = { id: def.id, row: def, group: g, baseY: g.position.y, phase: rnd() * 6, rad, anchor: marker(g, 'anchor', 0, def.id === 1 ? 14.5 : 4.5, 0), heart: marker(g, 'heart', def.id === 1 ? 0 : 0, def.id === 1 ? .35 : .3, def.id === 1 ? 7.2 : 0), hang: [] }
  ENT.islands.set(def.id, ent)
  compose(g, def, rnd, rad)
  // proxy for picking the island itself (rock + cap)
  const proxy = new THREE.Mesh(new THREE.CylinderGeometry(def.r * .95, def.r * .4, def.depth * .7, 12), new THREE.MeshBasicMaterial({ visible: false }))
  proxy.position.y = -def.depth * .3; proxy.userData.pick = { table: 'islands', id: def.id }; g.add(proxy); pickables.push(proxy)
  scene.add(g); islandGroups.push(ent)
  return g
}
function stones(g, pts, rnd, size = .38) {
  const geo = new THREE.CylinderGeometry(1, 1, .06, 9), inst = new THREE.InstancedMesh(geo, MAT.path, pts.length), m = new THREE.Matrix4(), q = new THREE.Quaternion()
  pts.forEach(([x, z], i) => { const s = size * (.75 + rnd() * .5); m.compose(new THREE.Vector3(x, .045, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 3), new THREE.Vector3(s, 1, s * (.8 + rnd() * .3))); inst.setMatrixAt(i, m) })
  inst.receiveShadow = true; g.add(inst)
}
function bushes(g, pts, rnd) {
  const inst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), MAT.leaf, pts.length), m = new THREE.Matrix4(), q = new THREE.Quaternion()
  pts.forEach(([x, y, z, s], i) => { m.compose(new THREE.Vector3(x, y + s * .55, z), q, new THREE.Vector3(s, s * .75, s)); inst.setMatrixAt(i, m) })
  inst.castShadow = true; inst.receiveShadow = true; g.add(inst)
}
function tree(g, x, y, z, s, rnd) {
  g.add(cyl(.06 * s, .1 * s, 1.2 * s, MAT.woodDark, x, y + .6 * s, z, 7))
  for (let i = 0; i < 3; i++) { const c = mesh(new THREE.IcosahedronGeometry(.55 * s * (1 - i * .18), 1), MAT.leaf); c.position.set(x + (rnd() - .5) * .2, y + (1.2 + i * .45) * s, z + (rnd() - .5) * .2); g.add(c) }
}
function decorHang(g, x, y, z, len) {
  const L = makeLanternMesh('hang'); L.group.position.set(x, y - len, z); g.add(L.group)
  const chain = mesh(new THREE.CylinderGeometry(.008, .008, len, 4), MAT.iron, false, false); chain.position.set(x, y - len / 2, z); g.add(chain)
  L.glass.emissiveIntensity = 2.2; decorLanterns.push(L)
}

/* ---- deck, stairs and string lights for the castle ---- */
const stringBulbs = []
function castleDeck(g, cx, cz, rIn, rOut, y, a0, a1) {
  const plankGeo = new THREE.BoxGeometry(1, .07, .26), n = Math.ceil((a1 - a0) * rOut / .27)
  const planks = new THREE.InstancedMesh(plankGeo, MAT.wood, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < n; i++) { const a = a0 + (i + .5) / n * (a1 - a0), r = (rIn + rOut) / 2; m.compose(new THREE.Vector3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r), q.setFromAxisAngle(up, -a), new THREE.Vector3(rOut - rIn, 1, 1)); planks.setMatrixAt(i, m) }
  planks.castShadow = planks.receiveShadow = true; g.add(planks)
  const posts = [], np = Math.ceil((a1 - a0) * rOut / 1.05)
  for (let i = 0; i <= np; i++) { const a = a0 + i / np * (a1 - a0); posts.push(new THREE.Vector3(cx + Math.cos(a) * rOut, y, cz + Math.sin(a) * rOut)) }
  const postMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(.045, .05, 1, 8), MAT.woodDark, posts.length * 2)
  posts.forEach((p, i) => {
    m.compose(new THREE.Vector3(p.x, y + .45, p.z), q.identity(), new THREE.Vector3(1, .95, 1)); postMesh.setMatrixAt(i * 2, m)
    m.compose(new THREE.Vector3(p.x * .985 + cx * .015, y / 2, p.z * .985 + cz * .015), q.identity(), new THREE.Vector3(1.3, y, 1.3)); postMesh.setMatrixAt(i * 2 + 1, m)
  })
  postMesh.castShadow = true; g.add(postMesh)
  const rail = new THREE.InstancedMesh(new THREE.BoxGeometry(1, .05, .07), MAT.wood, posts.length - 1)
  for (let i = 0; i < posts.length - 1; i++) { const a = posts[i], b = posts[i + 1], mid = a.clone().add(b).multiplyScalar(.5); mid.y = y + .9; m.compose(mid, q.setFromAxisAngle(up, -Math.atan2(b.z - a.z, b.x - a.x)), new THREE.Vector3(a.distanceTo(b), 1, 1)); rail.setMatrixAt(i, m) }
  rail.castShadow = true; g.add(rail)
  // string lights: catenary between post tops
  const bulbPos = [], wirePts = []
  for (let i = 0; i < posts.length - 1; i++) {
    const a = posts[i].clone().setY(y + 1.08), b = posts[i + 1].clone().setY(y + 1.08)
    for (let s = 0; s <= 6; s++) { const t = s / 6, p = a.clone().lerp(b, t); p.y -= Math.sin(t * Math.PI) * .16; wirePts.push(p); if (s > 0 && s < 6 && s % 2 === 1) bulbPos.push(p.clone().add(new THREE.Vector3(0, -.05, 0))) }
  }
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(wirePts), MAT.wire))
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.04, 8, 6), MAT.stringBulb, bulbPos.length)
  bulbPos.forEach((p, i) => { m.compose(p, q.identity(), new THREE.Vector3(1, 1, 1)); bulbs.setMatrixAt(i, m) })
  g.add(bulbs); stringBulbs.push(bulbs)
  return posts
}
function stairs(g, from, to, width = .8) {
  const steps = Math.ceil(Math.abs(to.y - from.y) / .19), dir = new THREE.Vector3().subVectors(to, from), ang = Math.atan2(dir.x, dir.z)
  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(width, .06, .3), MAT.wood, steps), m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang)
  for (let i = 0; i < steps; i++) { const p = from.clone().lerp(to, (i + .5) / steps); m.compose(p, q, new THREE.Vector3(1, 1, 1)); inst.setMatrixAt(i, m) }
  inst.castShadow = inst.receiveShadow = true; g.add(inst)
  const len = from.distanceTo(to), pitch = Math.asin((to.y - from.y) / len)
  for (const s of [-1, 1]) {
    const side = new THREE.Vector3(Math.cos(ang), 0, -Math.sin(ang)).multiplyScalar(s * width / 2)
    const st = box(.06, .16, len, MAT.woodDark, 0, 0, 0); st.position.copy(from.clone().lerp(to, .5).add(side)).add(new THREE.Vector3(0, .02, 0)); st.rotation.set(-pitch, ang, 0, 'YXZ'); g.add(st)
    const rl = box(.04, .04, len, MAT.wood, 0, 0, 0); rl.position.copy(st.position).add(new THREE.Vector3(0, .75, 0)); rl.rotation.copy(st.rotation); g.add(rl)
  }
}

function composeCastle(g, def, rnd, rad) {
  const TY = 1.4, cx = 0, cz = -1.2
  const terrace = cyl(4.75, 5.0, TY, MAT.stone, cx, TY / 2, cz, 18); g.add(terrace)
  g.add(cyl(4.85, 4.85, .14, MAT.stoneDark, cx, TY + .02, cz, 18))
  const B = id => WORLD.buildings.find(b => b.id === id)
  placeBuilding(g, B(1), keep, .3, TY, -1.7, .05)
  placeBuilding(g, B(2), b => tower(b, { r: 1.05, h: 8.0, roofH: 2.9, rows: 3, perRow: 4, slit: true, base: 1.1, a0: .2 }), -2.35, TY, -1.9)
  placeBuilding(g, B(3), b => tower(b, { r: .85, h: 6.0, roofH: 2.3, rows: 2, perRow: 3, base: .9, a0: .8 }), 2.95, TY, -3.3)
  placeBuilding(g, B(4), b => tower(b, { r: .8, h: 7.0, roofH: 2.4, rows: 3, perRow: 3, base: .9, a0: -.5 }), -.9, TY, -4.6)
  placeBuilding(g, B(5), b => hall(b, { balcony: true }), 2.25, TY, 1.25, -.28)
  placeBuilding(g, B(6), stall, -4.9, 0, 4.7, .55)
  placeBuilding(g, B(7), b => cottage(b, { w: 2.1, d: 1.7, h: 1.5 }), 5.6, 0, 4.0, -.6)
  // wraparound deck on the terrace edge + stairs + string lights
  castleDeck(g, cx, cz, 4.75, 5.95, TY, -.55, Math.PI + .7)
  stairs(g, new THREE.Vector3(3.6, .1, 6.2), new THREE.Vector3(2.75, TY - .02, 4.35))
  const bal = ENT.buildings.get(5).balcony; bal.updateWorldMatrix(true, false)
  const balPos = g.worldToLocal(bal.getWorldPosition(new THREE.Vector3()))
  stairs(g, new THREE.Vector3(balPos.x + 1.15, TY + .05, balPos.z + .95), new THREE.Vector3(balPos.x + .2, balPos.y, balPos.z + .2), .62)
  // paths, bushes, a tree, hanging decorative lanterns under the rock
  stones(g, [[3.9, 6.7], [3.4, 7.4], [2.7, 7.9], [1.8, 8.1], [.8, 8.2], [-.4, 7.9], [-1.6, 7.3], [-2.8, 6.6], [-3.8, 5.9], [4.6, 6.0], [5.2, 5.4]], rnd)
  bushes(g, [[-6.2, 0, 2.6, .5], [-5.6, 0, 1.6, .38], [6.6, 0, 1.6, .45], [-1.5, 0, 8.4, .4], [6.9, 0, -1.4, .55], [-6.8, 0, -2.2, .5], [-3.3, 0, 7.4, .32], [1.6, 0, -7.2, .5]], rnd)
  tree(g, -6.5, 0, -.6, 1.15, rnd); tree(g, 6.6, 0, -3.4, .9, rnd)
  decorHang(g, 3.2, -3.4, 4.4, 1.6); decorHang(g, -4.4, -4.6, 1.2, 1.2); decorHang(g, .8, -5.6, -4.4, 1.9)
}
function composeEmber(g, def, rnd) {
  placeBuilding(g, WORLD.buildings.find(b => b.id === 8), b => cottage(b, { w: 2.2, d: 1.8, h: 1.55 }), .2, 0, -.3, .5)
  for (let i = 0; i < 9; i++) { const a = 1.9 + i * .22, p = cyl(.03, .03, .45, MAT.woodDark, Math.cos(a) * 2.5, .22, Math.sin(a) * 2.5, 6); g.add(p) }
  g.add(box(.9, .07, .3, MAT.wood, -1.4, .38, 1.5)); tree(g, 1.9, 0, 1.2, .8, rnd)
  stones(g, [[-.4, 1.4], [-.7, 2.1], [-.6, 2.8]], rnd, .3)
}
function composePorch(g, def, rnd) {
  placeBuilding(g, WORLD.buildings.find(b => b.id === 9), b => house(b, { w: 2.3, d: 1.9, porch: true }), 0, 0, -.4, -.9)
  bushes(g, [[1.6, 0, 1.3, .4], [-1.8, 0, .8, .35], [1.2, 0, -2.2, .45]], rnd)
  decorHang(g, -1.2, -2.0, 1.8, 1.0)
}
function composeLanternRock(g, def, rnd) {
  bushes(g, [[.6, 0, .4, .3]], rnd)
  for (let i = 0; i < 3; i++) { const r = mesh(new THREE.DodecahedronGeometry(.3 + rnd() * .25, 0), MAT.stoneDark); r.position.set((rnd() - .5) * 1.6, .15, (rnd() - .5) * 1.6); r.rotation.set(rnd(), rnd(), rnd()); g.add(r) }
  g.add(cyl(.05, .06, 1.6, MAT.woodDark, -.9, .8, -.3, 7))
  const arm = box(.9, .06, .06, MAT.woodDark, -.5, 1.55, -.3); g.add(arm)
  ENT.islands.get(4).hang.push(marker(g, 'hang', -.1, 1.25, -.3, { style: 'hang' }))
}
function composeFlagSpire(g, def, rnd) {
  placeBuilding(g, WORLD.buildings.find(b => b.id === 10), b => tower(b, { r: .58, h: 3.0, roofH: 1.6, rows: 1, perRow: 3, base: .5, a0: .6 }), 0, 0, 0)
  stones(g, [[1.1, .6], [1.3, -.4], [-.9, 1.0]], rnd, .28)
}
function composeMillbrook(g, def, rnd) {
  const B = id => WORLD.buildings.find(b => b.id === id)
  placeBuilding(g, B(11), b => house(b, { w: 2.4, d: 2.0 }), -1.6, 0, -1.3, .3)
  placeBuilding(g, B(12), b => cottage(b, { w: 2.0, d: 1.7, h: 1.45 }), 1.9, 0, -1.7, -.4)
  placeBuilding(g, B(13), b => cottage(b, { w: 1.9, d: 1.6, h: 1.4 }), -2.3, 0, 1.9, 1.2)
  placeBuilding(g, B(14), barn, 2.1, 0, 1.7, -.9)
  // timber deck reaching toward the castle
  const dir = Math.atan2(-11, -25)
  const deckG = new THREE.Group(); deckG.position.set(Math.cos(dir) * 4.6, .12, Math.sin(dir) * 4.6); deckG.rotation.y = -dir; g.add(deckG)
  deckG.add(box(2.4, .1, 1.3, MAT.wood, .6, 0, 0))
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) deckG.add(cyl(.03, .03, .6, MAT.woodDark, -.4 + i * .55, .3, s * .62, 6))
  stones(g, [[0, 0], [-.6, .5], [.7, .3], [.3, -.6], [-1.0, -.1], [1.3, .1]], rnd, .34)
  tree(g, -.2, 0, 3.4, .9, rnd); bushes(g, [[3.6, 0, -.4, .4], [-3.5, 0, -.6, .38]], rnd)
}
function composeThornwick(g, def, rnd, rad) {
  const B = id => WORLD.buildings.find(b => b.id === id)
  const step = mesh(islandBody({ ...def, r: 2.4, depth: .9, seed: def.seed + 5 }, outline({ r: 2.4, seed: def.seed + 5 }), { cap: .9 }), MAT.rock, true, true)
  step.position.set(-.8, 0, -1.4); g.add(step)
  const stepCap = mesh(capShape(outline({ r: 2.4, seed: def.seed + 5 })), MAT.grass, false, true); stepCap.position.set(-.8, .92, -1.4); g.add(stepCap)
  placeBuilding(g, B(15), b => hall(b, { w: 3.0, d: 1.9, h: 2.2 }), -.8, .92, -1.5, .4)
  placeBuilding(g, B(16), b => cottage(b, { w: 1.9, d: 1.6, h: 1.4 }), 2.1, 0, 1.3, -.7)
  placeBuilding(g, B(17), b => cottage(b, { w: 1.5, d: 1.3, h: 1.2, chimney: false, flowers: false }), -2.6, 0, 2.0, .9)
  stairs(g, new THREE.Vector3(.9, .05, .9), new THREE.Vector3(.2, .92, .1), .6)
  const deckG = new THREE.Group(); deckG.position.set(4.3, .12, -.2); g.add(deckG)
  deckG.add(box(2.0, .1, 1.1, MAT.wood, .5, 0, 0))
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) deckG.add(cyl(.03, .03, .6, MAT.woodDark, -.3 + i * .55, .3, s * .52, 6))
  tree(g, 3.0, 0, -2.4, .85, rnd); bushes(g, [[-3.4, 0, -.2, .42], [1.0, 0, 3.0, .36]], rnd)
}
const COMPOSE = { 1: composeCastle, 2: composeEmber, 3: composePorch, 4: composeLanternRock, 5: composeFlagSpire, 6: composeMillbrook, 7: composeThornwick }
for (const def of WORLD.islands) buildIsland(def, COMPOSE[def.id])

/* building pick proxies (cheap boxes, one per building) */
function addPickProxy(ent) {
  ent.group.updateWorldMatrix(true, true)
  const bb = new THREE.Box3()
  ent.group.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingBox(); bb.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)) } })
  const inv = new THREE.Matrix4().copy(ent.island.matrixWorld).invert(); bb.applyMatrix4(inv)
  const size = bb.getSize(new THREE.Vector3()), center = bb.getCenter(new THREE.Vector3())
  const proxy = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshBasicMaterial({ visible: false }))
  proxy.position.copy(center); proxy.userData.pick = { table: 'buildings', id: ent.id }
  ent.island.add(proxy); pickables.push(proxy); ent.proxy = proxy
  ent.size = size
}
for (const ent of ENT.buildings.values()) addPickProxy(ent)

/* =====================================================================
   10. WINDOWS — one instanced batch per island, colour driven by data
   ===================================================================== */
const WARM = new THREE.Color(1.0, 0.6, 0.3)
const windowMat = new THREE.MeshBasicMaterial({ map: TEX.window, toneMapped: false })
SHARED_MATS.add(windowMat)
const winBatches = []
// every window marker under `owner` (an island, or one inserted building) becomes one instanced batch
function buildWindowBatch(owner, seed) {
  const markers = []; owner.updateWorldMatrix(true, true)
  owner.traverse(o => { if (o.userData.win) markers.push(o) })
  if (!markers.length) return null
  const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), windowMat, markers.length)
  const inv = new THREE.Matrix4().copy(owner.matrixWorld).invert(), m = new THREE.Matrix4(), s = new THREE.Matrix4()
  const rnd = mulberry32(seed), batch = { inst, items: [] }
  markers.forEach((o, i) => {
    m.multiplyMatrices(inv, o.matrixWorld).multiply(s.makeScale(o.userData.win.w, o.userData.win.h, 1)); inst.setMatrixAt(i, m)
    const ent = ENT.buildings.get(o.userData.win.b)
    const item = { batch, index: i, b: o.userData.win.b, base: .55 + rnd() * .45, flick: rnd() < .12 ? .12 + rnd() * .1 : 0, phase: rnd() * 40, cur: 0, target: 1, local: o.position.clone(), marker: o }
    ent.windows.push(item); batch.items.push(item)
    inst.setColorAt(i, WARM)
  })
  inst.frustumCulled = false; owner.add(inst); winBatches.push(batch)
  return batch
}
for (const isl of ENT.islands.values()) buildWindowBatch(isl.group, isl.id * 31)

/* =====================================================================
   11. CLOUDS · MOTES · LIGHT POOL
   ===================================================================== */
const clouds = []
{
  const rnd = mulberry32(5)
  const add = (n, rMin, rMax, yMin, yMax, sMin, sMax, oMin, oMax, tint) => {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = rMin + rnd() * (rMax - rMin), x = Math.cos(a) * r, z = Math.sin(a) * r, y = yMin + rnd() * (yMax - yMin)
      if (WORLD.islands.some(d => Math.hypot(d.x - x, d.z - z) < d.r + 3 && Math.abs(altY(d.altitude) - y) < 3)) { i--; continue }
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.cloud, color: tint, transparent: true, opacity: oMin + rnd() * (oMax - oMin), depthWrite: false, fog: true }))
      const s = sMin + rnd() * (sMax - sMin); sp.scale.set(s, s * .52, 1); sp.position.set(x, y, z); sp.material.rotation = (rnd() - .5) * .3
      scene.add(sp); clouds.push({ sp, speed: .12 + rnd() * .2, base: sp.material.opacity })
    }
  }
  add(40, 6, 70, -19, -10, 16, 32, .5, .78, new THREE.Color('#7d8db6'))
  add(26, 13, 48, -5, 4, 7, 15, .22, .4, new THREE.Color('#99a6c9'))
  add(16, 85, 150, -8, 14, 45, 80, .3, .5, new THREE.Color('#5d6d96'))
}
const motes = (() => {
  const rnd = mulberry32(13), n = 130, pos = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) pos.set([(rnd() - .5) * 44, -4 + rnd() * 16, (rnd() - .5) * 44], i * 3)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffdcae', size: .05, transparent: true, opacity: .32, depthWrite: false, blending: THREE.AdditiveBlending }))
  scene.add(p); return p
})()
const lightPool = Array.from({ length: 8 }, () => { const l = new THREE.PointLight('#ffad62', 0, 7, 2); scene.add(l); return { light: l, owner: null } })

/* =====================================================================
   12. LIVE WORLD STATE (mirrors the database; SQL sync writes into it)
   ===================================================================== */
const STATE = {
  buildings: new Map(WORLD.buildings.map(b => [b.id, { ...b, deleted: false }])),
  residentsByBuilding: new Map(),
  hl: new Map(),          // building id -> 'on' | 'dim' | 'hover'
  residentHl: new Set(),  // building:index of highlighted resident windows
}
function setResidents(rows) {
  STATE.residentsByBuilding.clear()
  for (const r of [...rows].sort((a, b) => a.id - b.id)) { const list = STATE.residentsByBuilding.get(r.building_id) ?? []; list.push(r.id); STATE.residentsByBuilding.set(r.building_id, list) }
}
setResidents(WORLD.residents)
function windowTarget(item) {
  const b = STATE.buildings.get(item.b), k = ENT.buildings.get(item.b).windows.indexOf(item)
  if (!b || b.deleted) return .03
  const lived = (STATE.residentsByBuilding.get(item.b) ?? []).length
  let v = !b.occupied ? .05 : k < lived ? 1.12 + item.base * .35 : item.base < .62 ? .07 : .2 + item.base * .25
  const hl = STATE.hl.get(item.b)
  if (hl === 'on') v = Math.max(v, .45) * 2.25
  else if (hl === 'dim') v *= .32
  if (STATE.residentHl.has(`${item.b}:${k}`)) v = Math.max(v, .6) * 3.2
  if (hover.building === item.b) v = Math.max(v, .3) * 1.5
  return v
}

/* ---- lanterns are rows: created / updated / dissolved from data ---- */
const slotUse = new Map()  // slot Object3D -> lantern id
function slotFor(row) {
  const ent = row.building_id != null ? ENT.buildings.get(row.building_id) : null
  const isl = ent ? ent.island : row.island_id != null ? ENT.islands.get(row.island_id)?.group : null
  if (!isl) return null
  const slots = ent ? ent.slots : ENT.islands.get(row.island_id).hang
  for (const s of slots) if (!slotUse.has(s) || slotUse.get(s) === row.id) { slotUse.set(s, row.id); return { island: isl, slot: s, style: s.userData.slot?.style ?? s.userData.hang?.style ?? 'wall' } }
  // all architectural slots taken: stand a post lantern on the ground beside the building
  const used = [...slotUse.values()].length
  const base = ent ? ent.group.position : new THREE.Vector3()
  const a = row.id * 2.39996, o = new THREE.Object3D(); o.position.set(base.x + Math.cos(a) * 1.9, (ent ? ent.group.position.y : 0) + 1.15, base.z + Math.sin(a) * 1.9); isl.add(o)
  return { island: isl, slot: o, style: 'post', extra: used }
}
function lanternWorldPos(L, v = new THREE.Vector3()) { return L.group.getWorldPosition(v) }
function createLantern(row, { animate = false } = {}) {
  // a lantern with the same id may still be dissolving: drop it now so it is never orphaned
  const old = ENT.lanterns.get(row.id)
  if (old) { old.island.remove(old.group); disposeTree(old.group); if (old.light) { old.light.owner = null; old.light.light.intensity = 0; old.light = null } ENT.lanterns.delete(row.id); const k = pickables.indexOf(old.proxy); if (k >= 0) pickables.splice(k, 1) }
  const where = slotFor(row); if (!where) return null
  const { group, halo, body } = makeLanternMesh(where.style)
  // data lanterns glow in their row's colour: an unlit (not tone-mapped) glass keeps red red and blue blue under bloom
  const glass = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }); body.material = glass
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: '#ffffff', transparent: true, opacity: .9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  core.scale.setScalar(.34); group.add(core)
  where.island.updateWorldMatrix(true, true)
  const local = where.island.worldToLocal(where.slot.getWorldPosition(new THREE.Vector3()))
  group.position.copy(local)
  const q = new THREE.Quaternion(); where.slot.getWorldQuaternion(q); group.quaternion.copy(q).premultiply(where.island.getWorldQuaternion(new THREE.Quaternion()).invert())
  where.island.add(group)
  const L = { id: row.id, row: { ...row }, group, glass, halo, core, col: new THREE.Color(lightColor(row.color).hex), slot: where.slot, island: where.island, cur: animate ? 0 : 1, target: 1, spawn: animate ? 0 : 1, dying: false, phase: row.id * 1.7, light: null }
  group.scale.setScalar(animate ? .001 : LANTERN_SIZE)
  const proxy = new THREE.Mesh(new THREE.SphereGeometry(.28, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); proxy.userData.pick = { table: 'lanterns', id: row.id }; group.add(proxy); pickables.push(proxy); L.proxy = proxy
  ENT.lanterns.set(row.id, L)
  if (animate) burst(lanternWorldPos(L), 'assemble')
  return L
}
function removeLantern(id) {
  const L = ENT.lanterns.get(id); if (!L || L.dying) return
  L.dying = true; L.dieT = 0
  slotUse.delete(L.slot)
  const k = pickables.indexOf(L.proxy); if (k >= 0) pickables.splice(k, 1)
}
const LANTERN_SIZE = 1.35
const _white = new THREE.Color(1, 1, 1)
function lanternIntensity(L) { const r = L.row; return r.active ? Math.max(0, Math.min(1, Number(r.brightness) || 0)) : 0 }
function assignLight(L, prefer = false) {
  if (L.light) return
  let slot = lightPool.find(p => !p.owner)
  if (!slot && prefer) { slot = lightPool[6 + (assignLight.k = ((assignLight.k ?? 0) + 1) % 2)]; if (slot.owner) slot.owner.light = null }
  if (slot) { slot.owner = L; L.light = slot }
}
for (const row of WORLD.lanterns) createLantern(row)
for (const id of [3, 1, 2, 10, 6, 4, 5, 8]) assignLight(ENT.lanterns.get(id))

/* ---- route paths (faint floating lantern dots between islands) ---- */
function routeCurve(fromId, toId) {
  const a = ENT.islands.get(fromId).group.position.clone().add(new THREE.Vector3(0, 1.2, 0))
  const b = ENT.islands.get(toId).group.position.clone().add(new THREE.Vector3(0, 1.2, 0))
  const dir = b.clone().sub(a).setY(0).normalize()
  const ra = ENT.islands.get(fromId).row.r * .8, rb = ENT.islands.get(toId).row.r * .8
  const p0 = a.clone().addScaledVector(dir, ra), p2 = b.clone().addScaledVector(dir, -rb), mid = p0.clone().lerp(p2, .5); mid.y = Math.max(p0.y, p2.y) + 1.6
  return new THREE.QuadraticBezierCurve3(p0, mid, p2)
}
const routeDotMat = new THREE.PointsMaterial({ color: '#ffc27d', size: .12, transparent: true, opacity: .32, depthWrite: false, blending: THREE.AdditiveBlending })
function createRoute(row) {
  if (!ENT.islands.has(row.from_island_id) || !ENT.islands.has(row.to_island_id)) return
  const curve = routeCurve(row.from_island_id, row.to_island_id), n = Math.max(6, Math.round(curve.getLength() / 1.1))
  const pts = curve.getSpacedPoints(n), g = new THREE.BufferGeometry().setFromPoints(pts)
  const dots = new THREE.Points(g, routeDotMat.clone()); scene.add(dots)
  ENT.routes.set(row.id, { id: row.id, row: { ...row }, curve, dots, anchor: curve.getPoint(.5) })
}
for (const r of WORLD.routes) createRoute(r)

/* =====================================================================
   13. PARTICLE BURSTS (assemble / dissolve)
   ===================================================================== */
const bursts = []
function burst(pos, kind) {
  const n = 46, arr = new Float32Array(n * 3), vel = [], rnd = mulberry32(Math.floor(pos.x * 100 + pos.z * 7))
  for (let i = 0; i < n; i++) {
    const d = new THREE.Vector3(rnd() - .5, rnd() - .3, rnd() - .5).normalize().multiplyScalar(.5 + rnd() * .9)
    const p = kind === 'assemble' ? pos.clone().add(d) : pos.clone()
    arr.set([p.x, p.y, p.z], i * 3); vel.push(kind === 'assemble' ? d.clone().negate() : d.multiplyScalar(.7).add(new THREE.Vector3(0, .5, 0)))
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3))
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffc781', size: .07, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }))
  scene.add(p); bursts.push({ p, vel, t: 0, dur: kind === 'assemble' ? 1.1 : 1.5, kind })
}

/* =====================================================================
   14. LABELS PROJECTED FROM 3D
   ===================================================================== */
const LABELS = new Map(), labelLayer = $('labels')
function label(key, html, get, cls = '') {
  let L = LABELS.get(key)
  if (!L) { const el = document.createElement('div'); labelLayer.appendChild(el); L = { el }; LABELS.set(key, L) }
  // the object may not be in the scene (e.g. a lantern with no building_id and no island_id): keep the label hidden
  L.el.className = 'tag ' + cls; L.el.innerHTML = html; L.get = typeof get === 'function' ? get : () => null; return L
}
function clearLabels(prefix = '') { for (const [k, L] of LABELS) if (k.startsWith(prefix)) { L.el.remove(); LABELS.delete(k) } }
const esc = s => String(s ?? 'NULL').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const _v = new THREE.Vector3()
function updateLabels() {
  for (const L of LABELS.values()) {
    const p = typeof L.get === 'function' ? L.get(_v) : null; if (!p) { L.el.style.display = 'none'; continue }
    p.project(camera)
    if (p.z > 1 || Math.abs(p.x) > 1.15 || Math.abs(p.y) > 1.15) { L.el.style.display = 'none'; continue }
    L.el.style.display = ''
    L.el.style.transform = `translate(${(p.x * .5 + .5) * innerWidth}px, ${(-p.y * .5 + .5) * innerHeight}px) ${L.el.classList.contains('lamp') ? 'translate(-50%,4px)' : 'translate(-50%,-100%)'}`
  }
}
const anchorOf = {
  buildings: id => { const e = ENT.buildings.get(id); return e && (v => e.anchor.getWorldPosition(v)) },
  islands: id => { const e = ENT.islands.get(id); return e && (v => e.anchor.getWorldPosition(v)) },
  lanterns: id => { const e = ENT.lanterns.get(id); return e && (v => e.group.getWorldPosition(v).add(new THREE.Vector3(0, .35, 0))) },
  residents: id => { const w = residentWindow(id); return w && (v => w.marker.getWorldPosition(v)) },
  routes: id => { const e = ENT.routes.get(id); return e && (v => v.copy(e.anchor)) },
}
function residentWindow(rid) {
  for (const [bid, list] of STATE.residentsByBuilding) { const k = list.indexOf(rid); if (k >= 0) { const ent = ENT.buildings.get(bid); return ent?.windows[Math.min(k, ent.windows.length - 1)] } }
  return null
}

/* =====================================================================
   15. CAMERA DIRECTOR — scripted, interruptible, never fights the user
   ===================================================================== */
camera.fov = 40; camera.updateProjectionMatrix()
const HERO = { pos: new THREE.Vector3(22, 9, 36), target: new THREE.Vector3(0, 5.5, -1) }
const cine = { kind: null, t: 0 }
let lastInput = performance.now(), orbitOn = true, viewShift = 0, viewShiftY = 0
const OPENING = [
  [0, [22, 9, 36], [0, 5.5, -1]], [7, [-4, 8.5, 30], [0, 4, 0]], [13, [-9.5, 2.7, 11], [1, 2.4, 0]],
  [18, [9, 3.6, 10], [18, 2.6, -7]], [23, [21, 6, 3], [17, 2.4, -7]], [30, [0, 52, 34], [0, 0, 0]], [38, [22, 9, 36], [0, 5.5, -1]],
]
const openP = new THREE.CatmullRomCurve3(OPENING.map(k => new THREE.Vector3(...k[1])), false, 'centripetal')
const openT = new THREE.CatmullRomCurve3(OPENING.map(k => new THREE.Vector3(...k[2])), false, 'centripetal')
function startOpening() { cine.kind = 'opening'; cine.t = 0; controls.autoRotate = false }
function flyTo(pos, target, dur = 2.6) {
  controls.autoRotate = false
  if (INSTANT || dur === 0) { camera.position.copy(pos); controls.target.copy(target); cine.kind = null; return }
  Object.assign(cine, { kind: 'tween', t: 0, dur, p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone() })
}
function frameAround(points, { elevation = .55, distance = 1.4, min = 9, azimuth = null } = {}) {
  if (!points.length) return
  const c = new THREE.Vector3(); points.forEach(p => c.add(p)); c.divideScalar(points.length)
  let r = 0; points.forEach(p => r = Math.max(r, p.distanceTo(c)))
  const d = Math.max(min, r * 2.2 * distance)
  const az = azimuth ?? Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z)
  const pos = c.clone().add(new THREE.Vector3(Math.sin(az) * Math.cos(elevation), Math.sin(elevation), Math.cos(az) * Math.cos(elevation)).multiplyScalar(d))
  flyTo(pos, c)
}
function interrupt() { lastInput = performance.now(); if (cine.kind) cine.kind = null; controls.autoRotate = false }
controls.addEventListener('start', interrupt)
function updateCamera(dt) {
  if (cine.kind === 'opening') {
    cine.t += dt
    const total = OPENING.at(-1)[0], tt = total * (1 - Math.cos(Math.PI * clamp01(cine.t / total))) / 2
    let i = 0; while (i < OPENING.length - 2 && tt > OPENING[i + 1][0]) i++
    const s = clamp01((tt - OPENING[i][0]) / (OPENING[i + 1][0] - OPENING[i][0])), u = (i + s) / (OPENING.length - 1)
    camera.position.copy(openP.getPoint(u)); controls.target.copy(openT.getPoint(u))
    if (cine.t >= total) { cine.kind = null; lastInput = performance.now() }
  } else if (cine.kind === 'tween') {
    cine.t += dt; const k = ease(clamp01(cine.t / cine.dur))
    camera.position.lerpVectors(cine.p0, cine.p1, k); controls.target.lerpVectors(cine.t0, cine.t1, k)
    if (cine.t >= cine.dur) cine.kind = null
  } else if (orbitOn && !labMode && performance.now() - lastInput > 9000) controls.autoRotate = true
  // keep the castle clear of the editorial column on wide screens
  const want = innerWidth > 860 && !labMode ? -innerWidth * .13 : 0
  viewShift += (want - viewShift) * Math.min(1, dt * 2.5)
  // on phones the SQL dock covers the lower half: lift the scene so the focused object sits above it
  const wantY = innerWidth <= 860 && !labMode && document.body.classList.contains('sql-mode') ? innerHeight * .24 : 0
  viewShiftY += (wantY - viewShiftY) * Math.min(1, dt * 2.5)
  if (innerWidth > 0 && innerHeight > 0) {
    camera.setViewOffset(innerWidth, innerHeight, viewShift, viewShiftY, innerWidth, innerHeight)
  }
}
$('zoomIn').onclick = () => { interrupt(); flyTo(camera.position.clone().lerp(controls.target, .3), controls.target.clone(), .9) }
$('zoomOut').onclick = () => { interrupt(); flyTo(controls.target.clone().add(camera.position.clone().sub(controls.target).multiplyScalar(1.35)), controls.target.clone(), .9) }
$('resetCam').onclick = () => { interrupt(); if (labMode) { exitLab(); return } flyTo(HERO.pos, HERO.target, 2.4) }
$('orbitBtn').onclick = e => { orbitOn = !orbitOn; e.currentTarget.setAttribute('aria-pressed', orbitOn); if (!orbitOn) controls.autoRotate = false; else lastInput = 0 }

/* =====================================================================
   16. HOVER · PICK
   ===================================================================== */
const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2()
const hover = { building: null, key: null }
let labMode = false, downAt = null
const UPDATERS = []   // per-frame hooks added by the SQL layer
function pickAt(ev) {
  pointer.set(ev.clientX / innerWidth * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1)
  raycaster.setFromCamera(pointer, camera)
  const hits = raycaster.intersectObjects(pickables, false)
  return hits[0]?.object.userData.pick ?? null
}

/* =====================================================================
   17. FRAME LOOP
   ===================================================================== */
const clock = new THREE.Clock()
let time = 0, fpsAcc = 0, fpsN = 0, fpsT = 0
const tmpC = new THREE.Color()
function frame() {
  const dt = Math.min(clock.getDelta(), .05); time += dt
  updateCamera(dt)
  for (const isl of islandGroups) {
    if (isl.rise !== undefined && isl.rise < 1) { isl.rise = Math.min(1, isl.rise + dt / 2.4); if (isl.rise === 1) burst(isl.group.position.clone().add(new THREE.Vector3(0, .6, 0)), 'assemble') }
    const climb = isl.rise === undefined ? 0 : (1 - ease(isl.rise)) * 16
    isl.group.position.y = isl.baseY - climb + Math.sin(time * .32 + isl.phase) * (isl.id === 1 ? .04 : .08)
  }
  for (const c of clouds) { c.sp.position.x += c.speed * dt * .6; if (c.sp.position.x > 150) c.sp.position.x = -150 }
  for (const f of flags) {
    const pos = f.geo.attributes.position
    for (let i = 0; i < pos.count; i++) { const x = f.base[i * 3]; pos.setZ(i, Math.sin(x * 7 - time * 3.2 + f.phase) * .06 * (x / f.w)) }
    pos.needsUpdate = true
  }
  for (const b of winBatches) {
    for (const it of b.items) {
      let target = windowTarget(it)
      if (it.flick) target *= 1 - it.flick * (.5 + .5 * Math.sin(time * 6.3 + it.phase)) * (noise3(time * 1.7, it.phase, 0, 3) > .55 ? 1 : .2)
      it.cur += (target - it.cur) * Math.min(1, dt * 3.2)
      b.inst.setColorAt(it.index, tmpC.copy(WARM).multiplyScalar(it.cur))
    }
    b.inst.instanceColor.needsUpdate = true
  }
  for (const L of [...ENT.lanterns.values()]) {
    const want = lanternIntensity(L), fl = 1 + .05 * Math.sin(time * 8.3 + L.phase) + .035 * Math.sin(time * 13.1 + L.phase * 2)
    if (L.dying) {
      L.dieT += dt; const k = L.dieT
      L.cur = k < .7 ? want * (Math.sin(k * 40) > 0 ? 1 : .15) : want * Math.max(0, 1 - (k - .7) / .5)
      if (k > .7 && !L.burstDone) { L.burstDone = true; burst(lanternWorldPos(L), 'dissolve') }
      L.group.scale.setScalar(Math.max(.001, LANTERN_SIZE * (1 - Math.max(0, k - .8) / .5)))
      if (k > 1.4) { L.island.remove(L.group); disposeTree(L.group); if (L.light) { L.light.owner = null; L.light.light.intensity = 0; L.light = null } ENT.lanterns.delete(L.id); continue }
    } else {
      L.cur += (want - L.cur) * Math.min(1, dt * (L.spawn < 1 ? 1.2 : 2))
      if (L.spawn < 1) { L.spawn = Math.min(1, L.spawn + dt / 1.1); L.group.scale.setScalar(Math.max(.001, LANTERN_SIZE * ease(L.spawn))) }
    }
    // colour tween (UPDATE … SET color) — the glass, halo, core and the real point light all follow the row's colour
    if (L.colTo) { L.colT = Math.min(1, (L.colT ?? 0) + dt / .9); L.col.lerpColors(L.colFrom, L.colTo, ease(L.colT)); if (L.colT >= 1) L.colTo = null }
    const v = L.cur * fl * (1 + (L.boost ?? 0) * .9) * (L.dim ? .35 : 1)
    L.glass.color.copy(L.col).multiplyScalar(.12 + v * 1.9)
    L.core.material.color.copy(L.col).lerp(_white, .35).multiplyScalar(v * 1.4); L.core.material.opacity = Math.min(1, v * 1.2)
    L.halo.material.color.copy(L.col); L.halo.material.opacity = Math.min(.95, v * .8); L.halo.scale.setScalar(.7 + v * 1.25)
    if (L.light) { L.group.getWorldPosition(L.light.light.position); L.light.light.color.copy(L.col); L.light.light.intensity = v * 6.5 }
  }
  for (const D of decorLanterns) D.glass.emissiveIntensity = 2 + .25 * Math.sin(time * 7 + D.group.position.x)
  motes.position.y = Math.sin(time * .2) * .4; motes.rotation.y = time * .01
  for (let i = bursts.length - 1; i >= 0; i--) {
    const B = bursts[i]; B.t += dt; const pos = B.p.geometry.attributes.position
    for (let j = 0; j < pos.count; j++) pos.setXYZ(j, pos.getX(j) + B.vel[j].x * dt, pos.getY(j) + B.vel[j].y * dt, pos.getZ(j) + B.vel[j].z * dt)
    pos.needsUpdate = true; B.p.material.opacity = 1 - B.t / B.dur
    if (B.t >= B.dur) { scene.remove(B.p); B.p.geometry.dispose(); B.p.material.dispose(); bursts.splice(i, 1) }
  }
  for (const u of [...UPDATERS]) u(dt, time)
  sky.position.copy(camera.position)
  controls.update()
  composer.render()
  updateLabels()
  // adaptive quality
  fpsAcc += dt; fpsN++; fpsT += dt
  if (fpsT > 3) {
    const fps = fpsN / fpsAcc; fpsAcc = fpsN = fpsT = 0
    if (fps < 38 && pixelRatio > 1) { pixelRatio = Math.max(1, pixelRatio - .5); renderer.setPixelRatio(pixelRatio); composer.setPixelRatio(pixelRatio) }
    else if (fps > 58 && pixelRatio < Math.min(devicePixelRatio, 2)) { pixelRatio = Math.min(Math.min(devicePixelRatio, 2), pixelRatio + .25); renderer.setPixelRatio(pixelRatio); composer.setPixelRatio(pixelRatio) }
  }
  requestAnimationFrame(frame)
}
addEventListener('resize', () => {
  if (innerWidth <= 0 || innerHeight <= 0) return
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); bloom.setSize(innerWidth, innerHeight)
})

/* =====================================================================
   18. SQL ENGINE — real SQLite (sql.js / WASM) inside a worker · code in js/sql/
   ===================================================================== */
/* The town is built from sql/00_schema.sql + sql/01_seed_data.sql (or opened from castle.db).
   castleDb.run(sql)          the SQL typed in the dock
   castleDb.query(sql, args)  one SELECT with ? parameters
   castleDb.snapshot()        every table, so the scene can follow the data
   lab.loginVulnerable / lab.loginProtected   the injection lab */
let SNAP = null, sqlReady = false

// Store each committed SQLite file in this browser's IndexedDB.
const DB_FILE = 'castle.db'
let dbSource = 'seed', autosave = !SELFTEST, saveChain = Promise.resolve()
let storeReady
function openStore() {
  if (!storeReady) {
    storeReady = new Promise((resolve, reject) => {
      const request = indexedDB.open('castle-classic', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('files')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }
  return storeReady
}
async function readDbFile() {
  if (SELFTEST) return null
  try {
    const store = await openStore()
    const bytes = await new Promise((resolve, reject) => {
      const request = store.transaction('files').objectStore('files').get(DB_FILE)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    if (bytes) return bytes
  } catch {
    autosave = false
  }
  const response = await fetch(DB_FILE, { cache: 'no-store' }).catch(() => null)
  return response?.ok && !response.headers.get('content-type')?.includes('text/html') ? response.arrayBuffer() : null
}
function noteSave(html, err = false) {
  const s = $('status'); if (!s.innerHTML) return
  s.insertAdjacentHTML('beforeend', ` · <span style="color:${err ? '#f0a49a' : 'inherit'};opacity:.85">${html}</span>`)
}
function saveDb({ quiet = false } = {}) {
  if (!autosave) return saveChain
  saveChain = saveChain.then(async () => {
    const bytes = await castleDb.exportFile()
    const store = await openStore()
    await new Promise((resolve, reject) => {
      const tx = store.transaction('files', 'readwrite')
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
      tx.objectStore('files').put(bytes, DB_FILE)
    })
    if (!quiet) noteSave('saved in this browser')
  }).catch(e => noteSave('could not save in this browser (' + esc(e.message) + ')', true))
  return saveChain
}
// open castle.db (or the seed when there is no file); a file SQLite cannot read is never overwritten
async function openDb(timeout) {
  const bytes = await readDbFile()
  const r = await castleDb.open({ bytes, timeoutMs: timeout })
  await lab.reset()   // the lab lives in the same worker, so it is rebuilt whenever the worker starts
  dbSource = r.source
  if (r.source === 'seed-fallback') autosave = false
  else if (!bytes) saveDb({ quiet: true })  // first run: create castle.db from the seed
  return { ...r, snapshot: await castleDb.snapshot() }
}

/* =====================================================================
   19. WORLD ⇄ DATABASE SYNC — the scene always mirrors the real tables
   ===================================================================== */
const ISLAND_ROWS = new Map(WORLD.islands.map(i => [i.id, { ...i, deleted: false }]))
const roofTweens = []
function tweenRoof(id, color, animate) {
  const m = roofMats.get(id); if (!m) return
  const to = new THREE.Color(roofHex(color))
  if (!animate) { m.color.copy(to); return }
  roofTweens.push({ m, from: m.color.clone(), to, t: 0 })
}
UPDATERS.push(dt => { for (let i = roofTweens.length - 1; i >= 0; i--) { const r = roofTweens[i]; r.t = Math.min(1, r.t + dt / 1.4); r.m.color.lerpColors(r.from, r.to, ease(r.t)); if (r.t >= 1) roofTweens.splice(i, 1) } })
/* ---- buildings inserted with SQL are built for real ----
   Same architecture kit as the original seventeen: the `type` column picks the builder,
   roof_color paints the roof, windows light up from residents / occupied, and lanterns can hang on it. */
const BUILDERS = {
  cottage: b => cottage(b, { w: 1.9, d: 1.6, h: 1.4 }),
  house:   b => house(b, { w: 2.0, d: 1.7 }),
  tower:   b => tower(b, { r: .6, h: 3.4, roofH: 1.7, rows: 2, perRow: 3, base: .5 }),
  keep:    b => tower(b, { r: .95, h: 4.4, roofH: 2.2, rows: 3, perRow: 4, base: .8 }),   // a full keep would not fit a plot
  hall:    b => hall(b, { w: 3.0, d: 1.9, h: 2.2 }),
  barn:    b => barn(b),
  stall:   b => stall(b),
}
const builderFor = type => {
  const k = String(type ?? '').trim().toLowerCase()
  return hasOwn(BUILDERS, k) ? BUILDERS[k] : BUILDERS.cottage
}
// what already stands on an island, as circles in the island's own coordinates
function islandObstacles(isl) {
  const out = [], bb = new THREE.Box3(), size = new THREE.Vector3(), c = new THREE.Vector3()
  isl.group.updateWorldMatrix(true, true)
  for (const child of isl.group.children) {
    if (!child.visible && !child.isObject3D) continue
    bb.setFromObject(child); if (bb.isEmpty()) continue
    bb.getSize(size); bb.getCenter(c)
    const r = Math.max(size.x, size.z) / 2
    if (bb.max.y - isl.group.position.y < .15 || r > isl.row.r * .8) continue   // ground, roots, rock body, window batch
    out.push({ x: c.x - isl.group.position.x, z: c.z - isl.group.position.z, r })
  }
  return out
}
// the free spot nearest the island's middle that fits a footprint of radius fp
function freePlot(isl, fp) {
  const obstacles = islandObstacles(isl), N = isl.rad.length
  let best = null, fallback = null
  for (const f of [0, .18, .32, .46, .58, .7]) for (let k = 0; k < 32; k++) {
    const a = k / 32 * Math.PI * 2, edge = isl.rad[Math.round(a / (Math.PI * 2) * N) % N], d = f * edge
    if (d + fp > edge * .88) continue
    const x = Math.cos(a) * d, z = Math.sin(a) * d
    const clearance = Math.min(Infinity, ...obstacles.map(o => Math.hypot(o.x - x, o.z - z) - o.r - fp))
    if (clearance > .15 && (!best || d < best.d)) best = { x, z, d }
    if (!fallback || clearance > fallback.clearance) fallback = { x, z, d, clearance }
  }
  return best ?? fallback ?? { x: 0, z: 0 }
}
function constructBuilding(row, { animate }) {
  const isl = ENT.islands.get(row.island_id); if (!isl) return null
  const flagsBefore = flags.length
  const probe = builderFor(row.type)(row)   // build once at the origin to measure its footprint
  const box = new THREE.Box3().setFromObject(probe), size = box.getSize(new THREE.Vector3())
  disposeTree(probe)
  const spot = freePlot(isl, Math.hypot(size.x, size.z) / 2)
  // face outward: from the island's middle, or from the town when it stands in the middle
  const ry = spot.d > .3 ? Math.atan2(spot.x, spot.z) : Math.atan2(isl.group.position.x, isl.group.position.z)
  flags.splice(flagsBefore)                 // the probe's flags; the real build adds its own
  roofMats.delete(row.id)
  const ent = placeBuilding(isl.group, row, builderFor(row.type), spot.x, 0, spot.z, ry)
  ent.flags = flags.slice(flagsBefore)
  addPickProxy(ent)
  ent.winBatch = buildWindowBatch(ent.group, row.id * 97)
  ent.inserted = true
  if (animate) {
    ent.group.scale.setScalar(.01); let t = 0
    UPDATERS.push(function grow(dt) {
      t = Math.min(1, t + dt / 1.3); ent.group.scale.setScalar(Math.max(.01, ease(t)))
      if (t === 1) { UPDATERS.splice(UPDATERS.indexOf(grow), 1); burst(ent.anchor.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, -1, 0)), 'assemble') }
    })
  }
  return ent
}
function demolishBuilding(id) {
  const ent = ENT.buildings.get(id); if (!ent) return
  burst(ent.group.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1, 0)), 'dissolve')
  ent.island.remove(ent.group); ent.island.remove(ent.proxy)
  disposeTree(ent.group); disposeTree(ent.proxy)
  // an original building's windows live in its island's batch: collapse them so they don't float in the air
  const zero = new THREE.Matrix4().makeScale(0, 0, 0)
  for (const it of ent.windows) if (it.batch !== ent.winBatch) {
    it.batch.inst.setMatrixAt(it.index, zero); it.batch.inst.instanceMatrix.needsUpdate = true
    const k = it.batch.items.indexOf(it); if (k >= 0) it.batch.items.splice(k, 1)
  }
  ENT.buildings.delete(id); roofMats.delete(id); STATE.hl.delete(id)
  const k = pickables.indexOf(ent.proxy); if (k >= 0) pickables.splice(k, 1)
  const w = winBatches.indexOf(ent.winBatch); if (w >= 0) winBatches.splice(w, 1)
  for (const f of ent.flags ?? []) { const i = flags.indexOf(f); if (i >= 0) flags.splice(i, 1) }
  for (const sl of ent.slots) slotUse.delete(sl)
}
/* ---- islands inserted with SQL rise as real floating islands ----
   Placed on a ring around the town (never between the hero camera and the castle),
   at the height their `altitude` column asks for. They join ENT.islands, so buildings,
   lanterns, routes, JOIN, WHERE and the inspector treat them like the original seven. */
const NEW_ISLAND_R = 3.4
const NEW_ISLAND_PLOTS = [[0, -.2], [-1.35, 1.1], [1.35, 1.1], [0, -1.75]]   // where inserted buildings stand on a new island
function freeIslandSpot(id) {
  const heroAngle = Math.atan2(HERO.pos.z, HERO.pos.x)
  const taken = [...ENT.islands.values()].map(e => ({ x: e.group.position.x, z: e.group.position.z, r: e.row.r }))
  for (let k = 0; k < 400; k++) {
    const a = (id + k) * 2.39996, d = 33 + (k % 6) * 4
    const fromHero = Math.abs(Math.atan2(Math.sin(a - heroAngle), Math.cos(a - heroAngle)))
    if (fromHero < .55) continue
    const x = Math.cos(a) * d, z = Math.sin(a) * d
    if (taken.every(t => Math.hypot(t.x - x, t.z - z) > t.r + NEW_ISLAND_R + 4)) return { x, z }
  }
  return { x: -46, z: 30 + id * 9 }
}
const newIslandY = altitude => Math.max(-10, Math.min(16, altY(Number(altitude) || 1200)))
function composeNewIsland(g, def, rnd) {
  // decoration keeps to the rim: the middle is left free for buildings inserted later (NEW_ISLAND_PLOTS)
  tree(g, -2.2, 0, -1.2, .7, rnd)
  bushes(g, [[2.3, 0, .9, .32], [-2.4, 0, .8, .28], [.9, 0, 2.3, .26]], rnd)
  stones(g, [[-.6, 2.3], [.2, 2.5], [2.5, -.2]], rnd, .26)
  // a lantern post: a lantern inserted with this island_id hangs here
  g.add(cyl(.05, .06, 1.6, MAT.woodDark, 2.2, .8, -1.7, 7)); g.add(box(.9, .06, .06, MAT.woodDark, 1.8, 1.55, -1.7))
  ENT.islands.get(def.id).hang.push(marker(g, 'hang', 1.4, 1.25, -1.7, { style: 'hang' }))
}
function raiseIsland(row, { animate }) {
  const spot = freeIslandSpot(row.id)
  const def = { ...row, x: spot.x, z: spot.z, r: NEW_ISLAND_R, depth: 5.8, seed: 1000 + row.id * 37 }
  buildIsland(def, composeNewIsland)
  const ent = ENT.islands.get(row.id)
  ent.baseY = newIslandY(row.altitude); ent.group.position.y = ent.baseY
  ent.rise = animate ? 0 : 1   // 0 → 1: climbs out of the clouds (see frame loop)
}
function sinkIsland(id) {
  const ent = ENT.islands.get(id); if (!ent) return
  scene.remove(ent.group); disposeTree(ent.group); ENT.islands.delete(id)
  islandGroups.splice(islandGroups.indexOf(ent), 1)
  for (let i = pickables.length - 1; i >= 0; i--) { const p = pickables[i].userData.pick; if (p?.table === 'islands' && p.id === id) pickables.splice(i, 1) }
  for (const s of ent.hang) slotUse.delete(s)
}
// where a row will sit once its island has finished rising (the island may still be climbing)
function settledPosition(table, id) {
  if (table === 'islands') { const e = ENT.islands.get(id); return e && new THREE.Vector3(e.group.position.x, e.baseY, e.group.position.z) }
  const ent = ENT.buildings.get(id), isl = ent && [...ENT.islands.values()].find(e => e.group === ent.island)
  return isl && ent.group.position.clone().add(new THREE.Vector3(isl.group.position.x, isl.baseY, isl.group.position.z)).add(new THREE.Vector3(0, (ent.size?.y ?? 2) * .45, 0))
}
// after an INSERT the camera goes to what was just created, looking in from outside so nothing stands in front of it
function flyToInserted(items) {
  const pts = [], hasIsland = items.some(([t]) => t === 'islands')
  for (const [table, id] of items) {
    const p = settledPosition(table, id); if (!p) continue
    pts.push(p.add(new THREE.Vector3(0, table === 'islands' ? 1.2 : 0, 0)))
    if (table === 'islands') pts.push(p.clone().add(new THREE.Vector3(NEW_ISLAND_R, -1.5, 0)), p.clone().add(new THREE.Vector3(-NEW_ISLAND_R, -1.5, 0)))
  }
  if (!pts.length) return false
  const c = new THREE.Vector3(); pts.forEach(p => c.add(p)); c.divideScalar(pts.length)
  const tallest = Math.max(0, ...items.filter(([t]) => t === 'buildings').map(([, id]) => ENT.buildings.get(id)?.size?.y ?? 0))
  frameAround(pts, { elevation: hasIsland ? .4 : .3, distance: 1, min: hasIsland ? 15 : Math.max(8, tallest * 2.2), azimuth: Math.atan2(c.x, c.z) })
  return true
}
function refreshGhosts() {
  clearLabels('ghost:')
  for (const [id, st] of STATE.buildings) {
    if (st.deleted && ENT.buildings.has(id)) label(`ghost:b:${id}`, `#${esc(id)} ${esc(st.name)} · ROW DELETED<small>simulation overlay — architecture kept</small>`, anchorOf.buildings(id), 'ghost')
  }
  for (const [id, st] of ISLAND_ROWS) {
    if (st.deleted) label(`ghost:i:${id}`, `ISLAND #${esc(id)} ${esc(st.name)} · ROW DELETED<small>simulation overlay</small>`, anchorOf.islands(id), 'ghost')
    else if (st.virtual) label(`ghost:i:${id}`, `NEW ISLAND #${esc(id)} · ${esc(st.name)}<small>altitude ${esc(st.altitude)} m · ${esc(st.district)} — inserted row</small>`, anchorOf.islands(id), 'delta')
  }
}
const UNPLACED = new Map()   // lantern id → its row (as JSON) while it has no place in the scene
function applySnapshot(next, { animate = true } = {}) {
  const ch = { lanternsAdded: [], lanternsRemoved: [], lanternsChanged: [], buildingFields: [], buildingsDeleted: [], buildingsAdded: [], residents: [], islands: [], routes: [], unplaced: [] }
  const rebuilt = new Set()   // buildings rebuilt this time (new island_id / type)
  // lantern rows with nowhere to hang (no building_id, no island_id): report each one once, when its row changes
  const noteUnplaced = row => { const sig = JSON.stringify(row); if (UNPLACED.get(row.id) !== sig) { UNPLACED.set(row.id, sig); ch.unplaced.push(row.id) } }
  for (const id of [...UNPLACED.keys()]) if (!next.lanterns.some(l => l.id === id)) UNPLACED.delete(id)
  SNAP = next
  // islands
  const ni = new Map(next.islands.map(i => [i.id, i]))
  for (const [id, st] of ISLAND_ROWS) {
    const row = ni.get(id)
    if (!row) { if (st.virtual) { ISLAND_ROWS.delete(id); sinkIsland(id) } else if (!st.deleted) { st.deleted = true; ch.islands.push({ id, what: 'deleted' }) } continue }
    if (st.deleted) st.deleted = false
    for (const f of ['name', 'altitude', 'district']) if (row[f] !== st[f]) ch.islands.push({ id, what: f, from: st[f], to: row[f] })
    // an inserted island follows its altitude column (the original seven keep their modelled height)
    if (st.virtual && row.altitude !== st.altitude) { const e = ENT.islands.get(id); if (e) e.baseY = newIslandY(row.altitude) }
    Object.assign(st, row)
  }
  for (const row of next.islands) if (!ISLAND_ROWS.has(row.id)) { ISLAND_ROWS.set(row.id, { ...row, virtual: true }); raiseIsland(row, { animate }); ch.islands.push({ id: row.id, what: 'inserted' }) }
  // buildings
  const nb = new Map(next.buildings.map(b => [b.id, b]))
  for (const [id, st] of [...STATE.buildings]) {
    const row = nb.get(id)
    if (!row) {
      if (st.virtual) { STATE.buildings.delete(id); demolishBuilding(id) }
      else if (!st.deleted) { st.deleted = true; ch.buildingsDeleted.push(id) }
      continue
    }
    if (st.deleted) st.deleted = false
    // moved to another island, or a new type: the building is rebuilt there with the matching architecture
    const rebuild = row.island_id !== st.island_id || String(row.type ?? '').trim().toLowerCase() !== String(st.type ?? '').trim().toLowerCase()
    for (const f of ['name', 'type', 'roof_color', 'occupied', 'island_id']) if (row[f] !== st[f]) {
      ch.buildingFields.push({ id, field: f, from: st[f], to: row[f] })
      if (f === 'roof_color' && !rebuild) tweenRoof(id, row[f], animate)
    }
    Object.assign(st, row)
    if (rebuild) { demolishBuilding(id); constructBuilding(row, { animate }); rebuilt.add(id) }
  }
  for (const row of next.buildings) if (!STATE.buildings.has(row.id)) { STATE.buildings.set(row.id, { ...row, virtual: true, deleted: false }); constructBuilding(row, { animate }); ch.buildingsAdded.push(row.id) }
  // residents -> lit windows
  const before = new Map([...STATE.residentsByBuilding].map(([k, v]) => [k, v.length]))
  setResidents(next.residents)
  for (const id of new Set([...before.keys(), ...STATE.residentsByBuilding.keys()])) {
    const a = before.get(id) ?? 0, b = STATE.residentsByBuilding.get(id)?.length ?? 0
    if (a !== b) ch.residents.push({ id, from: a, to: b })
  }
  // lanterns
  const nl = new Map(next.lanterns.map(l => [l.id, l]))
  for (const [id, L] of [...ENT.lanterns]) if (!L.dying && !nl.has(id)) { removeLantern(id); ch.lanternsRemoved.push(id) }
  for (const row of next.lanterns) {
    const L = ENT.lanterns.get(row.id)
    if (!L || L.dying) {
      if (L?.dying) {
        L.island.remove(L.group); disposeTree(L.group)
        if (L.light) { L.light.owner = null; L.light.light.intensity = 0; L.light = null }
        ENT.lanterns.delete(row.id)
      }
      const n = createLantern(row, { animate }); if (n) { UNPLACED.delete(row.id); ch.lanternsAdded.push(row.id); if (animate) assignLight(n, true) } else if (!L) noteUnplaced(row); continue
    }
    // a rebuilt building (new island / new type) has new lantern slots: re-hang its lanterns
    const rowMoved = L.row.building_id !== row.building_id || L.row.island_id !== row.island_id
    const dataChanged = rowMoved || L.row.brightness !== row.brightness || L.row.active !== row.active || L.row.color !== row.color
    const moved = rowMoved || rebuilt.has(row.building_id)
    if (dataChanged || moved) {
      if (dataChanged) ch.lanternsChanged.push({ id: row.id, from: { ...L.row }, to: { ...row } })
      if (moved) { removeLantern(row.id); const n = createLantern(row, { animate }); if (n && animate) assignLight(n, true); if (!n) noteUnplaced(row) }
      else {
        if (L.row.color !== row.color) { const to = new THREE.Color(lightColor(row.color).hex); if (animate) { L.colFrom = L.col.clone(); L.colTo = to; L.colT = 0 } else { L.col.copy(to); L.colTo = null } }
        L.row = { ...row }; if (animate) assignLight(L, true)
      }
    }
  }
  // routes
  const nr = new Map(next.routes.map(r => [r.id, r]))
  for (const [id, R] of [...ENT.routes]) {
    const row = nr.get(id)
    if (!row || row.from_island_id !== R.row.from_island_id || row.to_island_id !== R.row.to_island_id) { scene.remove(R.dots); R.dots.geometry?.dispose?.(); R.dots.material?.dispose?.(); ENT.routes.delete(id); ch.routes.push({ id, what: row ? 'moved' : 'deleted' }) }
    else R.row = { ...row }
  }
  for (const row of next.routes) if (!ENT.routes.has(row.id)) { createRoute(row); ch.routes.push({ id: row.id, what: 'added' }) }
  refreshGhosts(); refreshLampTags()
  if (!$('guide').hidden) renderGuide()
  return ch
}

/* =====================================================================
   20. QUERY PLANNER — narrow, honest mappings from SQL shape to the world
   Each plan carries a companion query (same FROM / WHERE) that returns the
   ids of the rows involved, so animations never guess.
   ===================================================================== */
const MAPPED = ['islands', 'buildings', 'residents', 'lanterns', 'routes']
const NOUN = { islands: 'ISLANDS', buildings: 'BUILDINGS', residents: 'RESIDENTS', lanterns: 'LANTERNS', routes: 'ROUTES' }
const AGG = /\b(count|sum|avg|min|max|total|group_concat)\s*\(/i
// strip comments and squeeze whitespace — but never inside a string ('a--b' and 'two  spaces' stay as they are)
function cleanSQL(sql) {
  let out = '', i = 0
  const space = () => { if (out && !out.endsWith(' ')) out += ' ' }
  while (i < sql.length) {
    const c = sql[i]
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c; let j = i + 1
      while (j < sql.length && !(sql[j] === close && !(close !== ']' && sql[j + 1] === close))) j += sql[j] === close ? 2 : 1
      out += sql.slice(i, j + 1); i = j + 1; continue
    }
    if (c === '-' && sql[i + 1] === '-') { const j = sql.indexOf('\n', i); i = j < 0 ? sql.length : j; space(); continue }
    if (c === '/' && sql[i + 1] === '*') { const j = sql.indexOf('*/', i + 2); i = j < 0 ? sql.length : j + 2; space(); continue }
    if (/\s/.test(c)) { space(); i++; continue }
    out += c; i++
  }
  return out.trim().replace(/;\s*$/, '')
}
// split a select list / ORDER BY list on its top-level commas (not inside ( ) or strings)
function splitTop(text) {
  const out = []; let depth = 0, cur = '', q = null
  for (const ch of text) {
    if (q) { cur += ch; if (ch === q) q = null; continue }
    if (ch === "'" || ch === '"') { q = ch; cur += ch; continue }
    if (ch === '(') depth++; else if (ch === ')') depth--
    if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; continue }
    cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}
// the companion query puts `shift` id columns in front of the user's list, so ORDER BY 2 must become ORDER BY 2 + shift
const shiftOrderBy = (terms, shift) => terms.map(t => t.replace(/^(\d+)(?=\s*(?:asc|desc)?\s*$)/i, n => String(+n + shift)))
function planQuery(sql) {
  const s = cleanSQL(sql); let m
  if (!s) return { kind: 'empty' }
  if (s.replace(/'(?:[^']|'')*'/g, '').includes(';')) return { kind: 'multi' }
  if ((m = s.match(/^(insert(?:\s+or\s+\w+)?\s+into|update|delete\s+from)\s+(\w+)/i))) return { kind: 'mutation', verb: m[1].split(' ')[0].toLowerCase(), table: m[2].toLowerCase() }
  if (!/^select\b/i.test(s)) return { kind: 'other' }
  const J = /^select\s+(.+?)\s+from\s+(\w+)(?:\s+(?:as\s+)?(?!(?:inner|left|join|where|on|cross)\b)(\w+))?\s+((?:inner\s+|left\s+(?:outer\s+)?)?join)\s+(\w+)(?:\s+(?:as\s+)?(?!(?:on|where)\b)(\w+))?\s+on\s+([\w.]+)\s*=\s*([\w.]+)\s*(where\s+.+?)?\s*(order\s+by\s+.+?)?\s*(limit\s+\d+(?:\s+offset\s+\d+)?)?$/i
  if ((m = s.match(J))) {
    const [, list, ta, aa, jt, tb, ab, k1, k2, where = '', order = '', limit = ''] = m
    const A = ta.toLowerCase(), B = tb.toLowerCase()
    if (!MAPPED.includes(A) || !MAPPED.includes(B) || AGG.test(list) || /\bgroup\s+by\b/i.test(s)) return { kind: 'unsupported', why: 'JOIN with aggregates' }
    const ra = aa || ta, rb = ab || tb
    // ORDER BY only matters to the pairs when a LIMIT picks which rows survive; the user's list rides along
    // so ORDER BY can still name its aliases, and numbered terms skip the two id columns
    const keep = !!(limit && order)
    const orderBy = keep ? 'ORDER BY ' + shiftOrderBy(splitTop(order.replace(/^order\s+by\s+/i, '')), 2).join(', ') : ''
    return { kind: 'join', A, B, ra, rb, k1, k2, left: /left/i.test(jt), companion: `SELECT ${ra}.id, ${rb}.id${keep ? ', ' + list : ''} FROM ${ta}${aa ? ' ' + aa : ''} ${jt} ${tb}${ab ? ' ' + ab : ''} ON ${k1} = ${k2} ${where} ${keep ? orderBy + ' ' + limit : ''}` }
  }
  const G = /^select\s+([\w.]+)\s*,\s*count\(\s*(?:\*|[\w.]+)\s*\)(?:\s+as\s+\w+)?\s+from\s+(\w+)(?:\s+(?:as\s+)?(?!(?:where|group)\b)(\w+))?\s*(where\s+.+?)?\s*group\s+by\s+([\w.]+)\s*(having\s+.+?)?\s*(order\s+by\s+.+?)?$/i
  if ((m = s.match(G))) {
    const [, col, t, alias, where = '', gcol] = m, T = t.toLowerCase()
    if (MAPPED.includes(T) && col.split('.').pop().toLowerCase() === gcol.split('.').pop().toLowerCase()) {
      const ref = alias || t
      return { kind: 'group', table: T, col, companion: `SELECT ${ref}.id, ${col} FROM ${t}${alias ? ' ' + alias : ''} ${where}` }
    }
  }
  const S = /^select\s+(distinct\s+)?(.+?)\s+from\s+(\w+)(?:\s+(?:as\s+)?(?!(?:where|order|limit|group)\b)(\w+))?\s*(where\s+.+?)?\s*(order\s+by\s+(.+?))?\s*(limit\s+\d+(?:\s*(?:offset|,)\s*\d+)?)?$/i
  if ((m = s.match(S))) {
    const [, distinct, list, t, alias, where = '', order = '', orderExpr = '', limit = ''] = m, T = t.toLowerCase()
    if (!MAPPED.includes(T)) return { kind: 'unsupported', why: `table "${t}" has no 3D counterpart` }
    if (distinct || AGG.test(list) || /\bgroup\s+by\b/i.test(s)) return { kind: 'unsupported', why: 'aggregated / DISTINCT rows no longer map to single objects' }
    const ref = alias || t, kind = order ? 'order' : where ? 'where' : 'select'
    const extra = list.trim() === '*' ? `, ${ref}.*` : `, ${list}`
    // ORDER BY may name a column alias (ORDER BY n) or a position (ORDER BY 2): resolve it to an expression for __ord
    const items = list.trim() === '*' ? null : splitTop(list)
    const aliasOf = new Map((items ?? []).map(it => it.match(/^(.+?)\s+as\s+"?(\w+)"?$/i)).filter(Boolean).map(a => [a[2].toLowerCase(), a[1]]))
    const terms = order ? splitTop(orderExpr) : []
    const firstOrder = (terms[0] ?? '').replace(/\s+(asc|desc)\s*$/i, '').trim()
    let ordExpr = firstOrder, ordCol
    if (/^\d+$/.test(firstOrder)) {
      const it = items?.[+firstOrder - 1]
      if (it) ordExpr = it.replace(/\s+as\s+"?\w+"?$/i, '')
      else { ordExpr = 'NULL'; ordCol = +firstOrder + 1 }   // SELECT * … ORDER BY k: read the k-th table column from the row
    } else if (aliasOf.has(firstOrder.toLowerCase())) ordExpr = aliasOf.get(firstOrder.toLowerCase())
    const orderBy = order ? 'ORDER BY ' + shiftOrderBy(terms, 2).join(', ') : ''
    return { kind, table: T, list, where, orderExpr: firstOrder, ordCol, companion: `SELECT ${ref}.id AS __id${order ? `, ${ordExpr} AS __ord` : ''}${extra} FROM ${t}${alias ? ' ' + alias : ''} ${where} ${orderBy} ${limit}` }
  }
  return { kind: 'unsupported', why: 'this query shape has no spatial mapping yet' }
}

/* =====================================================================
   21. VISUAL RESPONSES
   ===================================================================== */
const VIZ = { objs: [], trails: [], hoverables: [], follow: null, beacons: [], hearts: new Set() }
const ENT_FIELD = { buildings: 'name', islands: 'name', residents: 'name', lanterns: 'id', routes: 'route_type' }
function hud(text) { const h = $('hud'); h.textContent = text; h.classList.toggle('on', !!text) }
function clearViz() {
  STATE.hl.clear(); STATE.residentHl.clear(); clearLabels('viz:'); hud('')
  for (const o of VIZ.objs) { o.parent?.remove(o); disposeTree(o) }
  VIZ.objs = []; VIZ.trails = []; VIZ.hoverables = []; VIZ.follow = null; VIZ.beacons = []; VIZ.hearts.clear()
  for (const L of ENT.lanterns.values()) { L.boost = 0; L.dim = false }
  for (const R of ENT.routes.values()) { R.dots.material.opacity = .32; R.dots.material.size = .12 }
}
function entityPoints(table, ids) { return ids.map(id => anchorOf[table]?.(id)?.(new THREE.Vector3())).filter(Boolean) }
function allIds(table) {
  if (table === 'buildings') return [...STATE.buildings.keys()].filter(id => ENT.buildings.has(id) && !STATE.buildings.get(id).deleted)
  if (table === 'islands') return [...ENT.islands.keys()]
  if (table === 'lanterns') return [...ENT.lanterns.keys()]
  if (table === 'routes') return [...ENT.routes.keys()]
  if (table === 'residents') return [...STATE.residentsByBuilding.values()].flat()
  return []
}
function illuminate(table, ids, { dimOthers = false } = {}) {
  const set = new Set(ids)
  if (table === 'buildings') { for (const id of allIds('buildings')) STATE.hl.set(id, set.has(id) ? 'on' : dimOthers ? 'dim' : undefined); for (const [k, v] of STATE.hl) if (!v) STATE.hl.delete(k) }
  if (table === 'residents') for (const rid of ids) { for (const [bid, list] of STATE.residentsByBuilding) { const k = list.indexOf(rid); if (k >= 0) STATE.residentHl.add(`${bid}:${Math.min(k, ENT.buildings.get(bid).windows.length - 1)}`) } }
  if (table === 'lanterns') for (const L of ENT.lanterns.values()) { L.boost = set.has(L.id) ? 1 : 0; L.dim = dimOthers && !set.has(L.id) }
  if (table === 'routes') for (const R of ENT.routes.values()) { const on = set.has(R.id); R.dots.material.opacity = on ? .95 : dimOthers ? .12 : .32; R.dots.material.size = on ? .2 : .12 }
  if (table === 'islands') for (const id of ids) beacon(id)
}
const beaconMat = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, .7), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
function beacon(islandId, height = 5) {
  const isl = ENT.islands.get(islandId); if (!isl) return
  const top = isl.id === 1 ? 17 : 5.5
  const m = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, height, 6, 1, true), beaconMat()); m.position.y = top + height / 2; isl.group.add(m)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.45, .03, 6, 40), beaconMat()); ring.rotation.x = Math.PI / 2; ring.position.y = top; isl.group.add(ring)
  VIZ.objs.push(m, ring); VIZ.beacons.push({ m, ring, t: 0 })
}
UPDATERS.push(dt => {
  for (const b of VIZ.beacons) { b.t += dt; const k = Math.min(1, b.t / 1.2); b.m.material.opacity = .55 * k; b.ring.material.opacity = .8 * k; b.ring.scale.setScalar(1 + Math.sin(time * 2 + b.t) * .08) }
})
const PREF = { buildings: ['name', 'roof_color'], islands: ['name', 'altitude'], residents: ['name', 'occupation'], lanterns: ['id', 'color', 'brightness'], routes: ['route_type', 'from_island_id'] }
const roofSwatch = v => `<i class="sw sq" style="--c:${roofHex(v)}"></i>`
const cellHtml = (col, v) => v == null || !/(^|_)colou?r$/i.test(col) ? esc(v) : /roof/i.test(col) ? `${roofSwatch(v)}${esc(v)}` : `${swatch(v)}${esc(v)}`
function fieldsHtml(columns, row, table, star) {
  const skip = ['__id', '__ord']
  const head = (c, v) => table === 'lanterns' && c === 'id' ? `LANTERN #${esc(v)}` : cellHtml(c, v)
  if (star) { const pick = PREF[table].map(c => columns.indexOf(c)).filter(i => i >= 0); return pick.map((i, k) => k ? `<small>${esc(columns[i])} ${cellHtml(columns[i], row[i])}</small>` : head(columns[i], row[i])) }
  const parts = []; columns.forEach((c, i) => { if (!skip.includes(c) && parts.length < 3) parts.push(parts.length ? `<small>${esc(c)} ${cellHtml(c, row[i])}</small>` : head(c, row[i])) })
  return parts
}
function scanWave() {
  const ring = new THREE.Mesh(new THREE.RingGeometry(.96, 1, 128), new THREE.MeshBasicMaterial({ color: new THREE.Color(.75, .85, 1.25), transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  ring.rotation.x = -Math.PI / 2; ring.position.y = 2.2; scene.add(ring); VIZ.objs.push(ring)
  let t = 0; const u = dt => { t += dt; const r = 1 + t * 22; ring.scale.setScalar(r); ring.material.opacity = .55 * Math.max(0, 1 - t / 2.6); if (t > 2.7) UPDATERS.splice(UPDATERS.indexOf(u), 1) }
  UPDATERS.push(u)
}
const trailMat = color => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uColor: { value: new THREE.Color(color) }, uReveal: { value: 0 }, uTime: { value: 0 }, uHi: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 uColor; uniform float uReveal; uniform float uTime; uniform float uHi; varying vec2 vUv;
    void main(){ if (vUv.x > uReveal) discard; float pulse = 0.5 + 0.5 * sin(vUv.x * 26.0 - uTime * 2.4);
      float head = smoothstep(uReveal - 0.08, uReveal, vUv.x) * step(uReveal, 0.999);
      float a = (0.28 + 0.42 * pulse + head * 1.2) * smoothstep(0.0, 0.04, vUv.x) * (1.0 + uHi * 1.6);
      gl_FragColor = vec4(uColor * a * 1.5, a); }`,
})
function trail(from, to, color, meta, delay) {
  const mid = from.clone().lerp(to, .5); mid.y = Math.max(from.y, to.y) + 2 + from.distanceTo(to) * .18
  const curve = new THREE.QuadraticBezierCurve3(from, mid, to)
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, .05, 6), trailMat(color)); m.userData.trail = meta
  scene.add(m); VIZ.objs.push(m); VIZ.hoverables.push(m); VIZ.trails.push({ m, delay, t: 0 })
}
UPDATERS.push(dt => { for (const T of VIZ.trails) { T.t += dt; const u = T.m.material.uniforms; u.uTime.value = time; u.uReveal.value = clamp01((T.t - T.delay) / 1.6); u.uHi.value += ((hover.key === T.m.uuid ? 1 : 0) - u.uHi.value) * Math.min(1, dt * 8) } })

function orderPath(table, ordered, ordVals) {
  const pts = []
  ordered.forEach((id, i) => {
    const get = anchorOf[table]?.(id); if (!get) return
    const base = get(new THREE.Vector3()), lift = (table === 'islands' ? 3 : 1.6) + (ordered.length - i) * (table === 'islands' ? .9 : .35)
    const top = base.clone().add(new THREE.Vector3(0, lift, 0)); pts.push(top)
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 1, 6, 1, true), beaconMat()); stem.position.copy(base); scene.add(stem); VIZ.objs.push(stem)
    const orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: '#d6e2ff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); orb.scale.setScalar(.9); orb.position.copy(base); scene.add(orb); VIZ.objs.push(orb)
    const delay = i * .35; let t = 0
    const u = dt => { t += dt; const k = ease(clamp01((t - delay) / 1.1)); orb.position.lerpVectors(base, top, k); orb.material.opacity = .9 * k; stem.scale.y = Math.max(.001, lift * k); stem.position.y = base.y + lift * k / 2; stem.material.opacity = .35 * k; if (t > delay + 1.2 && UPDATERS.indexOf(u) >= 0) UPDATERS.splice(UPDATERS.indexOf(u), 1) }
    UPDATERS.push(u)
    const name = table === 'islands' ? ISLAND_ROWS.get(id)?.name : table === 'buildings' ? STATE.buildings.get(id)?.name : `#${id}`
    label(`viz:rank:${id}`, `#${i + 1} · ${esc(name)}<small>${esc(ordVals[i])}${table === 'islands' && /altitude/i.test(String(VIZ.ordName)) ? ' m' : ''}</small>`, v => v.copy(top), 'rank')
  })
  if (pts.length < 2) return
  // a soft guiding light travels from first to last
  const guide = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: '#ffe3b5', transparent: true, opacity: .95, depthWrite: false, blending: THREE.AdditiveBlending })); guide.scale.setScalar(2.2); scene.add(guide); VIZ.objs.push(guide)
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), dur = Math.max(4, pts.length * 1.3), start = ordered.length * .35 + .6
  const pl = lightPool[7]; if (pl.owner) pl.owner.light = null; pl.owner = { guide: true }; pl.light.color.set('#ffad62')
  let t = 0
  VIZ.follow = { get: v => v.copy(guide.position) }
  const u = dt => {
    t += dt; const k = ease(clamp01((t - start) / dur)); guide.position.copy(curve.getPoint(k))
    pl.light.position.copy(guide.position); pl.light.intensity = t > start && k < 1 ? 6 : 0
    if (k >= 1 && t > start + dur + .5) { UPDATERS.splice(UPDATERS.indexOf(u), 1); VIZ.follow = null; pl.owner = null; pl.light.intensity = 0 }
  }
  UPDATERS.push(u)
}
UPDATERS.push(dt => { if (VIZ.follow && !cine.kind) { const p = VIZ.follow.get(new THREE.Vector3()); const d = p.sub(controls.target).multiplyScalar(Math.min(1, dt * 1.1)); controls.target.add(d); camera.position.add(d) } })

const GROUP_COLORS = { red: '#e0915c', green: '#9bbd78', slate: '#9fb2cf', brown: '#c19a72', cream: '#e6d7b3' }
const PALETTE = ['#e0b56a', '#9fc7b7', '#c7a3d9', '#d99a8f', '#a9b9e0', '#d6c38a']

// look at lanterns from OUTSIDE their building / island so the lamp is never hidden behind a wall or roof
function viewLanterns(ids, { min = 6.5 } = {}) {
  const pts = [], out = new THREE.Vector3()
  for (const id of ids) {
    const L = ENT.lanterns.get(id); if (!L) continue
    const p = lanternWorldPos(L); pts.push(p)
    const b = L.row.building_id != null ? ENT.buildings.get(L.row.building_id) : null
    const islC = L.island.getWorldPosition(new THREE.Vector3())
    const o = p.clone().sub(b ? b.group.getWorldPosition(new THREE.Vector3()) : islC).setY(0)
    const o2 = p.clone().sub(islC).setY(0)      // pull toward the island's rim as well, away from neighbouring towers
    if (o.lengthSq() > 1e-4) out.add(o.normalize()); if (o2.lengthSq() > 1e-4) out.add(o2.normalize().multiplyScalar(.6))
  }
  if (!pts.length) return false
  const c = new THREE.Vector3(); pts.forEach(p => c.add(p)); c.divideScalar(pts.length)
  let r = 0; pts.forEach(p => r = Math.max(r, p.distanceTo(c)))
  if (out.lengthSq() < 1e-4) out.set(camera.position.x - c.x, 0, camera.position.z - c.z)
  out.normalize()
  const d = Math.max(min, r * 2.4), az0 = Math.atan2(out.x, out.z)
  // try angles around the preferred one (and a little higher each round) until every lamp has a clear line of sight
  const occ = occluders(), pos = new THREE.Vector3()
  let best = null
  search: for (const el of [.28, .12, .5, .75, 1.05, .02]) for (let k = 0; k < 24; k++) {
    const off = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * Math.PI / 12, az = az0 + off
    pos.copy(c).add(new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(d))
    if (pts.every(p => clearLine(pos, p, occ))) { best = pos.clone(); break search }
  }
  if (!best) best = c.clone().add(new THREE.Vector3(Math.sin(az0) * .45, .9, Math.cos(az0) * .45).normalize().multiplyScalar(d * 1.4))
  flyTo(best, c.clone().add(new THREE.Vector3(0, .15, 0)))
  return true
}
const _ray = new THREE.Raycaster()
function occluders() { const list = []; scene.traverseVisible(o => { if (o.isMesh && !o.userData.lampPart && o.material?.visible !== false && !o.material?.transparent) list.push(o) }); return list }
function clearLine(from, to, occ) {
  // walls only register hits on their front faces, so test both ways (catches a camera spot inside a building too)
  const dir = to.clone().sub(from), dist = dir.length(); dir.divideScalar(dist)
  _ray.camera = camera; _ray.near = 0
  _ray.set(from, dir); _ray.far = dist - .04
  if (_ray.intersectObjects(occ, false).length) return false
  _ray.set(to.clone().addScaledVector(dir, -.04), dir.clone().negate()); _ray.far = dist - .04
  return _ray.intersectObjects(occ, false).length === 0
}
function focusEntities(table, ids, how) {
  if (how === 'lantern' && table === 'lanterns' && viewLanterns(ids)) return
  const pts = entityPoints(table, ids.length ? ids : allIds(table))
  if (!pts.length) return
  if (how === 'close') frameAround(pts, { elevation: .32, distance: .9, min: 11 })
  else if (how === 'readable') frameAround(pts, { elevation: .55, distance: 1.05, min: 20 })
  else if (how === 'aerial') frameAround(pts, { elevation: 1.0, distance: 1.05, min: 30 })
  else if (how === 'high') frameAround(pts, { elevation: 1.18, distance: 1.15, min: 34 })
  else if (how === 'lantern') frameAround(pts, { elevation: .3, distance: 1, min: 6 })
}

// in a JOIN, an island is reached at its "heart" on the ground, marked by a soft ring
function joinAnchor(table, id) {
  if (table !== 'islands') return anchorOf[table]?.(id)
  const isl = ENT.islands.get(id); if (!isl) return null
  if (!VIZ.hearts.has(id)) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(id === 1 ? .9 : .6, .035, 6, 48), beaconMat()); ring.rotation.x = Math.PI / 2; ring.position.copy(isl.heart.position).add(new THREE.Vector3(0, .08, 0)); isl.group.add(ring)
    VIZ.objs.push(ring); VIZ.beacons.push({ m: ring, ring, t: 0 }); VIZ.hearts.add(id)
  }
  return v => isl.heart.getWorldPosition(v)
}
/* ---- JOIN ISLE — a temporary island that rises above the castle for a JOIN.
   Left column: rows of the FROM table. Right column: rows of the JOIN table.
   Each glowing bridge is one row of the result, coloured by the key value both rows share.
   It is a picture of the query, not a row in `islands`, so it stays out of ENT / ISLAND_ROWS. ---- */
const JOIN_COLORS = ['#f2c27b', '#8fd0e8', '#c7a3d9', '#9bd38a', '#f08f7a', '#e8a6d0', '#a9b9ff', '#e6d96f', '#7fd3bb', '#f0a860']
const JOIN_ISLE_POS = new THREE.Vector3(0, 23, 5)
function rowLabel(table, row) {
  if (!row) return ''
  if (table === 'lanterns') return `Lantern · ${row.color}`
  if (table === 'routes') return `${row.route_type} ${row.from_island_id}→${row.to_island_id}`
  return String(row[ENT_FIELD[table]] ?? '')
}
function canvasPlane(w, h, px, draw) {
  const c = document.createElement('canvas'); c.width = px; c.height = Math.round(px * h / w)
  const g = c.getContext('2d'); draw(g, c.width, c.height)
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }))
  return m
}
function fitText(g, s, w) { s = String(s); if (g.measureText(s).width <= w) return s; while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…' }
function drawRowPlaque(g, W, H, { side, id, name, keyCol, keyVal, color, dim }) {
  g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, H * .22); g.fillStyle = 'rgba(11,13,24,.94)'; g.fill()
  g.lineWidth = 4; g.strokeStyle = dim ? 'rgba(255,255,255,.16)' : color; g.stroke()
  const fs = Math.round(H * .4), chipW = W * .36, chipH = H * .62, chipY = (H - chipH) / 2
  const chipX = side === 'A' ? W - chipW - H * .2 : H * .2
  g.beginPath(); g.roundRect(chipX, chipY, chipW, chipH, chipH / 2); g.fillStyle = dim ? 'rgba(255,255,255,.12)' : color; g.fill()
  g.font = `600 ${Math.round(fs * .82)}px "Geist Mono", monospace`; g.fillStyle = dim ? '#9a9ca8' : '#0b0d18'; g.textBaseline = 'middle'
  g.fillText(fitText(g, `${keyCol} = ${keyVal ?? 'NULL'}`, chipW - H * .5), chipX + H * .25, H / 2 + 2)
  const tx = side === 'A' ? H * .3 : chipX + chipW + H * .3, tw = W - chipW - H * .9
  g.font = `400 ${Math.round(fs * .8)}px "Geist Mono", monospace`; g.fillStyle = '#8f8a82'; g.fillText(`#${id}`, tx, H / 2 + 2)
  const idW = g.measureText(`#${id}`).width + H * .2
  g.font = `500 ${fs}px "Geist", "IBM Plex Sans Thai", sans-serif`; g.fillStyle = dim ? '#8f8a82' : '#ece6d8'; g.fillText(fitText(g, name, tw - idW), tx + idW, H / 2 + 2)
}
function joinIsle(plan, pairs, { aKey, bKey, rel }) {
  const A = plan.A, B = plan.B, MAX = 18
  const rowsA = SNAP[A] ?? [], rowsB = SNAP[B] ?? [], byA = new Map(rowsA.map(r => [r.id, r])), byB = new Map(rowsB.map(r => [r.id, r]))
  const usedA = new Set(pairs.map(p => p[0])), usedB = new Set(pairs.filter(p => p[1] != null).map(p => p[1]))
  const cmp = (x, y) => (x == null) - (y == null) || (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? '')))
  // matched rows first, grouped by key value, so bridges run side by side instead of crossing
  const order = (rows, used, key) => [...rows].sort((x, y) => used.has(y.id) - used.has(x.id) || cmp(x[key], y[key]) || x.id - y.id).slice(0, MAX)
  const showA = order(rowsA, usedA, aKey), showB = order(rowsB, usedB, bKey)
  const keys = [...new Set(pairs.filter(p => p[1] != null).map(p => byB.get(p[1])?.[bKey]))].sort(cmp)
  const colorOf = v => JOIN_COLORS[Math.max(0, keys.indexOf(v)) % JOIN_COLORS.length]

  const n = Math.max(showA.length, showB.length, 1), sp = n > 12 ? .52 : .64, ph = sp * .8, pw = 3.6, cx = 3.5
  const y0 = 1.5, top = y0 + (n - 1) * sp, rowY = i => top - i * sp
  const g = new THREE.Group(); g.position.copy(JOIN_ISLE_POS).add(new THREE.Vector3(0, -7, 0)); scene.add(g); VIZ.objs.push(g)
  const add = o => { g.add(o); VIZ.objs.push(o); return o }
  // the island itself: same rock + grass recipe as the town's islands
  const def = { r: 6.4, depth: 6.5, seed: 919 }, rad = outline(def)
  add(mesh(islandBody(def, rad), MAT.rock, false, true)); const cap = add(mesh(capShape(rad), MAT.grass, false, true)); cap.position.y = .02
  for (const s of [-1, 1]) add(box(pw * .7, 1.0, .7, MAT.stone, s * cx, .5, -.25))
  const lamp = add(new THREE.PointLight('#ffc98a', 7, 16, 2)); lamp.position.set(0, top * .6, 4)

  const plaques = []
  const plaque = (w, h, px, x, y, draw, { dim = false, delay = 0 } = {}) => { const m = add(canvasPlane(w, h, px, draw)); m.position.set(x, y, 0); m.userData.dim = dim; m.userData.delay = delay; plaques.push(m); return m }
  const posA = new Map(), posB = new Map()
  showA.forEach((row, i) => {
    const dim = !usedA.has(row.id), matchedB = pairs.find(p => p[0] === row.id && p[1] != null)
    posA.set(row.id, rowY(i))
    plaque(pw, ph, 1024, -cx, rowY(i), (c, W, H) => drawRowPlaque(c, W, H, { side: 'A', id: row.id, name: rowLabel(A, row), keyCol: aKey, keyVal: row[aKey], color: matchedB ? colorOf(byB.get(matchedB[1])?.[bKey]) : '#f08f7a', dim }), { dim, delay: i * .04 })
  })
  showB.forEach((row, i) => {
    const dim = !usedB.has(row.id)
    posB.set(row.id, rowY(i))
    plaque(pw, ph, 1024, cx, rowY(i), (c, W, H) => drawRowPlaque(c, W, H, { side: 'B', id: row.id, name: rowLabel(B, row), keyCol: bKey, keyVal: row[bKey], color: colorOf(row[bKey]), dim }), { dim, delay: i * .04 })
  })
  // column headers + the ON condition
  const header = (x, kick, name, sub) => plaque(pw, .78, 1024, x, top + .95, (c, W, H) => {
    c.textBaseline = 'alphabetic'; c.font = '500 40px "Geist Mono", monospace'; c.fillStyle = '#8f8a82'; c.fillText(kick, 24, 56)
    c.font = '600 78px "Geist", sans-serif'; c.fillStyle = '#f2c27b'; c.fillText(name, 24, 150)
    c.font = '400 38px "Geist Mono", monospace'; c.fillStyle = '#b9b2a6'; c.textAlign = 'right'; c.fillText(sub, W - 24, 150)
  })
  header(-cx, 'FROM · ตารางซ้าย', A, `${rowsA.length} rows`)
  header(cx, `${plan.left ? 'LEFT JOIN' : 'JOIN'} · ตารางขวา`, B, `${rowsB.length} rows`)
  const matched = pairs.filter(p => p[1] != null).length, nulls = pairs.length - matched
  plaque(8.2, .9, 1400, 0, top + 2.15, (c, W, H) => {
    c.textAlign = 'center'; c.font = '500 30px "Geist Mono", monospace'; c.fillStyle = '#8f8a82'; c.fillText('JOIN ISLE · เกาะเชื่อมตาราง', W / 2, 40)
    c.font = '600 54px "Geist Mono", monospace'; c.fillStyle = '#ece6d8'; c.fillText(`ON ${plan.k1} = ${plan.k2}`, W / 2, 104)
    c.font = '400 30px "Geist Mono", monospace'; c.fillStyle = '#f2c27b'; c.fillText(`${matched} matched pair${matched === 1 ? '' : 's'}${nulls ? ` · ${nulls} NULL (no match)` : ''} · faded = not in result`, W / 2, 148)
  })
  // bridges: one per result row
  let i = 0
  for (const [a, b] of pairs.slice(0, 160)) {
    if (!posA.has(a)) continue
    const ya = posA.get(a), rowA = byA.get(a), from = new THREE.Vector3(-cx + pw / 2, ya, .02)
    if (b == null) {
      const to = new THREE.Vector3(-.2, ya, .02), m = add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 8, .03, 6), trailMat('#f08f7a')))
      m.userData.trail = { src: `${esc(A)} #${esc(a)} · ${esc(rowLabel(A, rowA))}`, dst: `NULL — ไม่มีแถวใน ${esc(B)} ที่ ${esc(bKey)} = ${esc(rowA?.[aKey])}`, key: `${esc(plan.k1)} = ${esc(plan.k2)}`, rel: 'LEFT JOIN keeps the left row, fills the right side with NULL' }
      VIZ.hoverables.push(m); VIZ.trails.push({ m, delay: 1 + i * .05, t: 0 })
      plaque(.95, ph * .9, 300, .35, ya, (c, W, H) => { c.beginPath(); c.roundRect(3, 3, W - 6, H - 6, H * .3); c.strokeStyle = '#f08f7a'; c.lineWidth = 4; c.stroke(); c.font = '600 40px "Geist Mono", monospace'; c.fillStyle = '#f08f7a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('NULL', W / 2, H / 2 + 2) }, { delay: 1 + i * .05 })
      i++; continue
    }
    if (!posB.has(b)) continue
    const yb = posB.get(b), rowB = byB.get(b), to = new THREE.Vector3(cx - pw / 2, yb, .02), col = colorOf(rowB?.[bKey])
    const curve = new THREE.CubicBezierCurve3(from, from.clone().add(new THREE.Vector3(1.3, 0, .35)), to.clone().add(new THREE.Vector3(-1.3, 0, .35)), to)
    const m = add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, .032, 6), trailMat(col)))
    m.userData.trail = { src: `${esc(A)} #${esc(a)} · ${esc(rowLabel(A, rowA))}`, dst: `${esc(B)} #${esc(b)} · ${esc(rowLabel(B, rowB))}`, key: `${esc(aKey)} ${esc(rowA?.[aKey])} = ${esc(bKey)} ${esc(rowB?.[bKey])}`, rel: esc(rel) }
    VIZ.hoverables.push(m); VIZ.trails.push({ m, delay: 1 + i * .05, t: 0 })
    i++
  }
  // rise out of the clouds, then bob gently like the other islands; plaques fade in top to bottom
  const t0 = time
  UPDATERS.push(function u() {
    if (!g.parent) { UPDATERS.splice(UPDATERS.indexOf(u), 1); return }
    const k = INSTANT ? 1 : ease(clamp01((time - t0) / 1.5))
    g.position.y = JOIN_ISLE_POS.y - 7 * (1 - k) + Math.sin(time * .32) * .08
    for (const p of plaques) p.material.opacity = (p.userData.dim ? .4 : 1) * (INSTANT ? 1 : clamp01((time - t0 - .7 - p.userData.delay) / .5))
  })
  // frame both columns from the front
  // on wide screens the SQL dock covers the left: fit the board into the free area to its right
  const W = innerWidth, wide = W > 860, panelR = wide ? Math.min(W * .5, $('sqlPanel').getBoundingClientRect().right + 20) : 0
  const freeFrac = (W - panelR) / W, h = top + 3, aspect = W / innerHeight, tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  const dist = Math.max(12, (h / 2 + .8) / tan, (cx + pw / 2 + .8) / (tan * aspect * freeFrac)) * (wide ? 1.04 : 1.2)
  // viewShift already pushes the image right by 13% of the width; move the camera sideways for the rest
  const extraPx = wide ? (panelR + W) / 2 - W * .63 : 0, dx = extraPx * (2 * dist * tan * aspect / W)
  const target = JOIN_ISLE_POS.clone().add(new THREE.Vector3(-dx, h / 2, 0))
  flyTo(target.clone().add(new THREE.Vector3(0, 1.2, dist)), target, 2.4)
  return { matched, nulls }
}
function visualize(plan, out) {
  const main = out.res.results.filter(r => r.columns.length).at(-1)
  const rowCount = main ? main.rows.length : 0
  const comp = out.comp[0]
  const summary = { kind: plan.kind, rows: rowCount }
  if (['select', 'where', 'order'].includes(plan.kind)) {
    if (!comp?.ok) return { ...summary, note: 'visual mapping query failed: ' + comp?.error }
    const ids = comp.rows.map(r => r[0]), T = plan.table
    illuminate(T, ids, { dimOthers: plan.kind === 'where' })
    if (plan.kind !== 'order') comp.rows.forEach(r => { const get = anchorOf[T]?.(r[0]); if (get) label(`viz:${T}:${r[0]}`, (plan.kind === 'where' ? '◆ ' : '') + (fieldsHtml(comp.columns, r, T, plan.list.trim() === '*').join('') || `#${esc(r[0])}`), get) })
    if (plan.kind === 'where') { scanWave(); hud(`MATCHED ${NOUN[T]}: ${rowCount}`); focusEntities(T, [], 'readable') }
    else if (plan.kind === 'select') { hud(`${NOUN[T]} RETURNED: ${rowCount}`); focusEntities(T, ids, T === 'buildings' ? 'close' : 'readable') }
    else { VIZ.ordName = plan.orderExpr; orderPath(T, ids, comp.rows.map(r => r[plan.ordCol ?? 1])); hud(`ORDER BY ${plan.orderExpr.toUpperCase()} · ${rowCount} ${NOUN[T]}`); focusEntities(T, ids, 'aerial') }
    return { ...summary, ids }
  }
  if (plan.kind === 'join') {
    if (!comp?.ok) return { ...summary, note: 'visual mapping query failed: ' + comp?.error }
    const aliasTable = { [plan.ra.toLowerCase()]: plan.A, [plan.rb.toLowerCase()]: plan.B, [plan.A]: plan.A, [plan.B]: plan.B }
    const side = (k, fallback) => { const [al, col] = k.includes('.') ? k.split('.') : [fallback, k]; return { table: aliasTable[al.toLowerCase()] ?? plan.A, alias: al.toLowerCase(), col } }
    const s1 = side(plan.k1, plan.ra), s2 = side(plan.k2, plan.rb)
    // which ON column belongs to the left table (FROM) and which to the right (JOIN)
    const firstIsA = s1.alias === plan.ra.toLowerCase() || s2.alias !== plan.ra.toLowerCase()
    const aKey = firstIsA ? s1.col : s2.col, bKey = firstIsA ? s2.col : s1.col
    const one = s1.col === 'id' ? s1 : s2.col === 'id' ? s2 : null, many = one === s1 ? s2 : s1
    const rel = one ? `${many.table}.${many.col} → ${one.table}.id · many-to-one` : `${s1.table}.${s1.col} = ${s2.table}.${s2.col}`
    const r = joinIsle(plan, comp.rows, { aKey, bKey, rel })
    hud(`JOIN ISLE · ${r.matched} PAIR${r.matched === 1 ? '' : 'S'} MATCHED${r.nulls ? ` · ${r.nulls} WITHOUT MATCH (NULL)` : ''}`)
    return { ...summary, trails: r.matched, nulls: r.nulls }
  }
  if (plan.kind === 'group') {
    if (!comp?.ok) return { ...summary, note: 'visual mapping query failed: ' + comp?.error }
    const counts = new Map(main.rows.map(r => [String(r[0]), r[1]]))   // from the real GROUP BY result
    const groups = new Map(); comp.rows.forEach(([id, v]) => { const k = String(v); if (counts.has(k)) { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(id) } })
    let gi = 0
    for (const [val, ids] of groups) {
      const lightCol = plan.table === 'lanterns' && /colou?r$/i.test(plan.col)
      const color = lightCol ? lightColor(val).hex : (hasOwn(GROUP_COLORS, val) ? GROUP_COLORS[val] : PALETTE[gi++ % PALETTE.length]), pts = entityPoints(plan.table, ids)
      ids.forEach((id, j) => { const get = anchorOf[plan.table]?.(id); if (!get) return; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color, transparent: true, opacity: .9, depthWrite: false, blending: THREE.AdditiveBlending })); sp.scale.setScalar(1.3); scene.add(sp); VIZ.objs.push(sp); UPDATERS.push(function u() { if (!sp.parent) { UPDATERS.splice(UPDATERS.indexOf(u), 1); return } get(sp.position).y += .5 }) })
      if (plan.table === 'buildings') ids.forEach(id => STATE.hl.set(id, 'on'))
      if (!pts.length) continue
      const c = new THREE.Vector3(); pts.forEach(p => c.add(p)); c.divideScalar(pts.length); c.y = Math.max(...pts.map(p => p.y)) + 3.2
      // spread indicators in a ring so groups whose centroids fall close together stay readable
      const ga = groups.size > 1 ? [...groups.keys()].indexOf(val) / groups.size * Math.PI * 2 : 0
      c.x += Math.cos(ga) * 4.2; c.z += Math.sin(ga) * 4.2; c.y += ([...groups.keys()].indexOf(val) % 2) * 1.4
      label(`viz:group:${val}`, `${esc(counts.get(val))}<small>${esc(plan.col)} = ${cellHtml(plan.col, val)}</small>`, v => v.copy(c), 'group').el.style.setProperty('--gc', color)
    }
    hud(`GROUPS: ${counts.size} · ROWS COUNTED: ${[...counts.values()].reduce((a, b) => a + Number(b), 0)}`)
    focusEntities(plan.table, [], 'high')
    return { ...summary, groups: Object.fromEntries(counts) }
  }
  return summary
}

/* mutations: the world already changed through applySnapshot — narrate it */
function narrate(ch) {
  const focus = []; let n = 0
  for (const id of ch.lanternsAdded) { const L = ENT.lanterns.get(id); if (!L) continue; n++; focus.push(['lanterns', id]); label(`viz:lnew:${id}`, `${swatch(L.row.color)}NEW LANTERN #${esc(id)}<small>building ${esc(L.row.building_id)} · brightness ${esc(L.row.brightness)} · color ${esc(L.row.color)}</small>`, anchorOf.lanterns(id), 'delta') }
  const many = ch.lanternsChanged.length > 4
  for (const c of ch.lanternsChanged) {
    n++; focus.push(['lanterns', c.id])
    if (many) { if (!lampTags) label(`viz:lchg:${c.id}`, `${swatch(c.to.color)}#${esc(c.id)}`, anchorOf.lanterns(c.id), 'delta').el.style.borderLeftColor = lightColor(c.to.color).hex; continue }
    const diff = ['color', 'brightness', 'active', 'building_id'].filter(f => c.from[f] !== c.to[f]).map(f => f === 'color' ? `color ${swatch(c.from.color)}${esc(c.from.color)} → ${swatch(c.to.color)}${esc(c.to.color)}${lightColor(c.to.color).ok ? '' : ' (unknown colour · shown warm)'}` : `${esc(f)} ${esc(c.from[f])} → ${esc(c.to[f])}`).join(' · ')
    label(`viz:lchg:${c.id}`, `${swatch(c.to.color)}LANTERN #${esc(c.id)}<small>${diff}</small>`, anchorOf.lanterns(c.id), 'delta').el.style.borderLeftColor = lightColor(c.to.color).hex
  }
  for (const id of ch.lanternsRemoved) { const L = ENT.lanterns.get(id); if (!L) continue; n++; const p = L.group.getWorldPosition(new THREE.Vector3()); focus.push(p); label(`viz:ldel:${id}`, `LANTERN #${esc(id)} DELETED<small>light removed from the world</small>`, v => v.copy(p).add(new THREE.Vector3(0, .5, 0)), 'ghost') }
  for (const c of ch.buildingFields) { n++; focus.push(['buildings', c.id]); STATE.hl.set(c.id, 'on'); label(`viz:bchg:${c.id}:${c.field}`, `#${esc(c.id)} ${esc(STATE.buildings.get(c.id)?.name)}<small>${esc(c.field)} ${esc(c.from)} → ${esc(c.to)}</small>`, anchorOf.buildings(c.id), 'delta') }
  for (const id of ch.buildingsDeleted) { n++; focus.push(['buildings', id]) }
  for (const id of ch.buildingsAdded) {
    n++; const st = STATE.buildings.get(id); if (!ENT.buildings.has(id)) continue
    focus.push(['buildings', id]); STATE.hl.set(id, 'on')
    label(`viz:bnew:${id}`, `NEW BUILDING #${esc(id)} · ${esc(st?.name)}<small>${esc(st?.type)} · roof ${roofSwatch(st?.roof_color)}${esc(st?.roof_color)}</small>`, anchorOf.buildings(id), 'delta')
  }
  for (const c of ch.residents) { if (!ENT.buildings.has(c.id)) continue; n++; focus.push(['buildings', c.id]); STATE.hl.set(c.id, 'on'); label(`viz:res:${c.id}`, `#${esc(c.id)} ${esc(STATE.buildings.get(c.id)?.name)}<small>residents ${esc(c.from)} → ${esc(c.to)} · lit windows follow</small>`, anchorOf.buildings(c.id), 'delta') }
  for (const c of ch.islands) { n++; focus.push(['islands', c.id]) }
  for (const c of ch.routes) n++
  // something new was created: go and look at it
  const inserted = [...ch.islands.filter(c => c.what === 'inserted').map(c => ['islands', c.id]), ...ch.buildingsAdded.map(id => ['buildings', id])]
  if (inserted.length && flyToInserted(inserted)) return n
  const pts = focus.map(f => f.isVector3 ? f : anchorOf[f[0]]?.(f[1])?.(new THREE.Vector3())).filter(Boolean)
  const lampIds = focus.every(f => !f.isVector3 && f[0] === 'lanterns') ? focus.map(f => f[1]) : []
  const oneIsland = new Set(lampIds.map(id => ENT.lanterns.get(id)?.island)).size === 1
  if (lampIds.length && lampIds.length <= 3 && oneIsland) viewLanterns(lampIds)   // close-up with a clear line of sight
  else if (lampIds.length) frameAround(pts, { elevation: .5, distance: .75, min: 12 })
  else if (pts.length) frameAround(pts, { elevation: .32, distance: 1, min: pts.length === 1 ? 7 : 12 })
  return n
}

/* =====================================================================
   22. SQL DOCK · CATEGORIES · RUN
   ===================================================================== */
const CATS = [
  { id: 'select', name: 'SELECT', tag: 'ILLUMINATE THE CASTLE', sql: 'SELECT name, type\nFROM buildings;', thai: 'เลือกคอลัมน์ที่ต้องการจากตาราง ทุกอาคารที่อยู่ในผลลัพธ์จะสว่างขึ้นเล็กน้อย และมีป้ายบอกค่าที่เลือกไว้ใกล้หลังคา', explain: 'แต่ละอาคารในเมืองคือหนึ่งแถวในตาราง buildings (id ตรงกับวัตถุ 3D) หน้าต่างที่สว่างคือห้องที่มีผู้อยู่อาศัยในตาราง residents ส่วนตะเกียงแต่ละดวงคือหนึ่งแถวใน lanterns', focus: () => focusEntities('buildings', WORLD.buildings.filter(b => b.island_id === 1).map(b => b.id), 'close') },
  { id: 'where', name: 'WHERE', tag: 'FILTER THE FLOATING WORLD', sql: "SELECT *\nFROM buildings\nWHERE roof_color = 'red';", thai: 'กรองเฉพาะแถวที่ตรงเงื่อนไข อาคารที่ตรงจะเรืองแสงพร้อมเครื่องหมาย ◆ ส่วนที่ไม่ตรงจะจางลงแต่ยังอยู่ครบ จำนวนที่แสดงมาจากผลลัพธ์จริง', explain: "ลองเปลี่ยนเงื่อนไข เช่น WHERE occupied = 0 หรือ WHERE type = 'cottage' หรือกรองตารางอื่น เช่น SELECT * FROM lanterns WHERE brightness > 0.7", focus: () => focusEntities('buildings', [], 'readable') },
  { id: 'order', name: 'ORDER BY', tag: 'REVEAL ORDER IN SPACE', sql: 'SELECT *\nFROM islands\nORDER BY altitude DESC;', thai: 'เรียงลำดับผลลัพธ์ เกาะไม่ถูกย้ายจริง แต่จะมีป้ายลำดับลอยขึ้นตามลำดับที่ SQLite คืนมา และแสงนำทางจะไล่จากอันดับแรกไปอันดับสุดท้าย', explain: 'ความสูงของเกาะในฉากคำนวณจากคอลัมน์ altitude จริง ลอง ORDER BY name หรือเปลี่ยนเป็น ASC แล้วดูลำดับเปลี่ยน', focus: () => focusEntities('islands', [], 'aerial') },
  { id: 'join', name: 'JOIN', tag: 'RAISE THE JOIN ISLE', sql: 'SELECT buildings.name AS building,\n       islands.name   AS island\nFROM buildings\nJOIN islands\n  ON buildings.island_id = islands.id;', thai: 'จับคู่แถวจากสองตารางด้วยคีย์ที่ตรงกัน เมื่อกด RUN เกาะใหม่ "JOIN Isle" จะลอยขึ้นเหนือปราสาท ซ้ายคือแถวของตาราง FROM ขวาคือแถวของตาราง JOIN สะพานแสงแต่ละเส้นคือหนึ่งแถวของผลลัพธ์ สีเดียวกัน = ค่าคีย์เดียวกัน แถวที่จางคือแถวที่ไม่ได้อยู่ในผลลัพธ์', explain: 'เกาะ JOIN Isle เป็นภาพของผลลัพธ์ ไม่ใช่แถวในตาราง islands ชี้เมาส์ที่สะพานเพื่อดูคู่แถวและค่าคีย์ ลองกดตัวอย่างด้านบน: lanterns LEFT JOIN buildings จะเห็นตะเกียงที่ไม่มีอาคาร (NULL) และ islands LEFT JOIN buildings จะเห็นเกาะที่ไม่มีอาคารเลย', focus: () => focusEntities('islands', [], 'aerial') },
  { id: 'group', name: 'GROUP BY', tag: 'ORGANIZE THE VILLAGE', sql: 'SELECT roof_color, COUNT(*)\nFROM buildings\nGROUP BY roof_color;', thai: 'รวมแถวที่มีค่าเหมือนกันเป็นกลุ่มแล้วนับ อาคารจะมีจุดสีตามกลุ่มของตัวเอง และตัวเลขลอยเหนือแต่ละกลุ่มคือ COUNT จริง ไม่มีอาคารไหนถูกย้าย', explain: 'ลอง GROUP BY island_id หรือ GROUP BY type ก็ได้ ตัวเลขทุกตัวมาจากผลลัพธ์ของ GROUP BY จริง', focus: () => focusEntities('buildings', [], 'high') },
  { id: 'insert', name: 'INSERT', tag: 'BRING SOMETHING INTO THE WORLD', sql: 'INSERT INTO lanterns\n(building_id, brightness, active)\nVALUES (3, 0.8, 1);', thai: 'เพิ่มแถวใหม่ลงตาราง แล้วกล้องจะพาไปดูของที่เพิ่งสร้าง: ตะเกียงประกอบขึ้นบนอาคาร เกาะใหม่ลอยขึ้นจากทะเลเมฆ อาคารใหม่ถูกสร้างขึ้นจริงบนเกาะของมัน (รูปทรงตาม type, สีหลังคาตาม roof_color) กดตัวอย่างด้านบนได้เลย', explain: 'เกาะใหม่ลอยที่ความสูงตามคอลัมน์ altitude (ประมาณ 1180–1240) type ที่สร้างได้: cottage, house, tower, keep, hall, barn, stall (อย่างอื่นจะเป็น cottage) · roof_color ใช้ชื่อสีแบบเดียวกับตะเกียงได้ เช่น blue, น้ำเงิน หรือรหัสสี #3060c0 · ตะเกียงที่ใส่ island_id ของเกาะใหม่จะแขวนที่เสาไฟบนเกาะนั้น ลองใส่ building_id ที่ไม่มีอยู่ เช่น 99 จะเห็นว่า FOREIGN KEY ไม่ยอมให้เพิ่ม · ลบเกาะ: DELETE FROM islands WHERE id = 8 (อาคารบนเกาะถูกลบตามด้วย ON DELETE CASCADE)', focus: () => focusEntities('buildings', [3], 'lantern') },
  { id: 'update', name: 'UPDATE', tag: 'CHANGE THE WORLD', sql: 'UPDATE lanterns\nSET brightness = 1.0\nWHERE id = 2;', thai: 'แก้ค่าในแถวที่มีอยู่ ตะเกียงดวงที่ 2 จะค่อย ๆ สว่างขึ้นตามค่าใหม่ และมีป้ายบอกค่าก่อนและหลัง', explain: "ลอง UPDATE buildings SET roof_color = 'green' WHERE id = 7 หลังคาจะค่อย ๆ เปลี่ยนสี หรือ UPDATE buildings SET occupied = 0 WHERE id = 5 หน้าต่างจะดับ ถ้าอยากเปลี่ยนสีหลอดไฟ ไปที่หมวด LIGHT COLOR", focus: () => focusEntities('lanterns', [2], 'lantern') },
  { id: 'color', name: 'LIGHT COLOR', tag: 'PAINT THE LANTERNS', cls: 'color', sql: "UPDATE lanterns\nSET color = 'red'\nWHERE id = 3;", thai: 'เปลี่ยนสีหลอดไฟด้วย UPDATE ตะเกียงดวงที่ 3 (หน้า Porch House) จะค่อย ๆ เปลี่ยนเป็นสีที่เขียนใน SQL ทั้งตัวโคม แสงรอบโคม และแสงที่ตกกระทบผนัง กดสีด้านล่างเพื่อใส่ลงใน SQL แล้วรันทันที', explain: "ใช้ชื่อสีได้ทั้งอังกฤษ (red, orange, yellow, green, blue, cyan, purple, pink, white, warm) ภาษาไทย (แดง ส้ม เหลือง เขียว น้ำเงิน ฟ้า ม่วง ชมพู ขาว อุ่น) ชื่อสี CSS อื่น ๆ (gold, magenta) หรือรหัสสี เช่น '#00e0ff' · เปลี่ยนหลายดวงพร้อมกัน: UPDATE lanterns SET color = 'green' WHERE building_id IN (11, 12); · ดูว่าดวงไหนสีอะไร: SELECT id, color FROM lanterns WHERE color <> 'warm'; · นับตามสี: SELECT color, COUNT(*) FROM lanterns GROUP BY color; · ถ้าใส่ชื่อสีที่ไม่รู้จัก ฐานข้อมูลยังเก็บค่าไว้ แต่ในฉากจะแสดงเป็นสี warm และมีป้ายเตือน", focus: () => focusEntities('lanterns', [3], 'lantern') },
  { id: 'delete', name: 'DELETE', tag: 'REMOVE AN OBJECT', sql: 'DELETE FROM lanterns\nWHERE id = 2;', thai: 'ลบแถวออกจากตาราง ตะเกียงจะกะพริบ หรี่ลง แล้วสลายเป็นละอองแสง ตัวปราสาทยังอยู่ครบ', explain: 'ถ้าลบแถวที่เป็นโครงสร้าง เช่น DELETE FROM buildings WHERE id = 8 ตัวบ้านจะยังอยู่แต่ไฟดับ และมีป้ายบอกว่าแถวถูกลบ (ตะเกียงและผู้อยู่อาศัยของบ้านนั้นจะถูกลบตาม ON DELETE CASCADE)', focus: () => focusEntities('lanterns', [2], 'lantern') },
  { id: 'lab', name: 'SQL INJECTION LAB', tag: 'THE HIDDEN TOWER', lab: true },
]
let currentCat = CATS[0]
const catsNav = $('cats')
const CAT_GROUPS = [
  ['อ่านข้อมูล · READ', ['select', 'where', 'order', 'join', 'group']],
  ['เปลี่ยนข้อมูล · WRITE', ['insert', 'update', 'delete', 'color']],
  ['', ['guide', 'lab']],
]
const catButtons = []
for (const [title, ids] of CAT_GROUPS) {
  const grp = document.createElement('div'); grp.className = 'cat-group'
  if (title) { const t = document.createElement('span'); t.textContent = title; grp.appendChild(t) }
  for (const id of ids) {
    const b = document.createElement('button')
    if (id === 'guide') { b.textContent = 'TABLE GUIDE · คู่มือตาราง'; b.className = 'guide-btn'; b.onclick = () => openGuide() }
    else { const c = CATS.find(x => x.id === id); b.textContent = c.name; b.dataset.id = c.id; if (c.lab) b.className = 'lab-btn'; if (c.cls) b.className = c.cls; b.setAttribute('aria-pressed', 'false'); b.onclick = () => chooseCat(c.id); catButtons.push(b) }
    grp.appendChild(b)
  }
  catsNav.appendChild(grp)
}
const CHIP_COLORS = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink', 'white', 'warm']
{
  const box = $('chips')
  for (const name of CHIP_COLORS) {
    const b = document.createElement('button'); b.className = 'chip'; b.innerHTML = `<i style="--c:${LIGHT_COLORS[name]}"></i>${name}`
    b.title = `SET color = '${name}'`
    b.onclick = () => {
      const ta = $('sqlInput'), re = /(color\s*=\s*)'(?:[^']|'')*'/i
      ta.value = re.test(ta.value) ? ta.value.replace(re, `$1'${name}'`) : currentCat.sql.replace(re, `$1'${name}'`)
      runSQL(ta.value)
    }
    box.appendChild(b)
  }
}
// example buttons only fill the editor: nothing in the world changes until RUN is pressed
function fillExample(sql, chip) {
  $('sqlInput').value = sql
  for (const c of chip.parentElement.children) c.setAttribute('aria-pressed', c === chip)
  setStatus('ใส่ SQL แล้ว · กด <b>RUN</b> (หรือ ⌘/Ctrl + Enter) เพื่อรัน')
  $('runBtn').classList.add('ready')
  $('sqlInput').focus({ preventScroll: true })
}
const JOIN_EXAMPLES = [
  ['buildings ⋈ islands', 'SELECT buildings.name AS building,\n       islands.name   AS island\nFROM buildings\nJOIN islands\n  ON buildings.island_id = islands.id;'],
  ['residents ⋈ buildings', 'SELECT residents.name  AS resident,\n       buildings.name  AS home\nFROM residents\nJOIN buildings\n  ON residents.building_id = buildings.id;'],
  ['lanterns LEFT ⋈ buildings', 'SELECT lanterns.id,\n       lanterns.color,\n       buildings.name AS building\nFROM lanterns\nLEFT JOIN buildings\n  ON lanterns.building_id = buildings.id;'],
  ['islands LEFT ⋈ buildings', 'SELECT islands.name   AS island,\n       buildings.name AS building\nFROM islands\nLEFT JOIN buildings\n  ON buildings.island_id = islands.id;'],
]
for (const [name, sql] of JOIN_EXAMPLES) {
  const b = document.createElement('button'); b.className = 'chip'; b.textContent = name; b.title = sql.replace(/\s+/g, ' ')
  b.onclick = () => fillExample(sql, b)
  $('joinChips').appendChild(b)
}
const INSERT_EXAMPLES = [
  ['ตะเกียง · lantern', 'INSERT INTO lanterns\n(building_id, brightness, active)\nVALUES (3, 0.8, 1);'],
  ['เกาะใหม่ · island', "INSERT INTO islands\n(name, altitude, district)\nVALUES ('Starfall Isle', 1210, 'Observatory');"],
  ['อาคารบนเกาะล่าสุด · building', "-- (SELECT MAX(id) FROM islands) = เกาะที่เพิ่งสร้างล่าสุด\nINSERT INTO buildings\n(island_id, name, type, roof_color)\nVALUES ((SELECT MAX(id) FROM islands), 'Star House', 'cottage', 'blue');"],
]
for (const [name, sql] of INSERT_EXAMPLES) {
  const b = document.createElement('button'); b.className = 'chip'; b.textContent = name; b.title = sql.replace(/\s+/g, ' ')
  b.onclick = () => fillExample(sql, b)
  $('insertChips').appendChild(b)
}
function chooseCat(id, { focus = true } = {}) {
  const c = CATS.find(x => x.id === id); if (!c) return
  if (c.lab) { enterLab(); return }
  currentCat = c
  for (const b of catButtons) b.setAttribute('aria-pressed', b.dataset.id === id)
  $('catName').textContent = c.name; $('catTag').textContent = c.tag; $('catThai').textContent = c.thai
  $('sqlInput').value = c.sql; $('explain').textContent = c.explain
  $('chips').hidden = c.id !== 'color'
  $('joinChips').hidden = c.id !== 'join'
  $('insertChips').hidden = c.id !== 'insert'
  if (c.id === 'color' && !lampTags) setLampTags(true)
  $('textview').hidden = true; setStatus('')
  clearViz(); hideInspector()
  if (focus) { interrupt(); c.focus() }
}

/* lantern tags: a small pill under every data lantern with its id and colour, so you can tell which lights are rows */
let lampTags = false
function refreshLampTags() {
  clearLabels('lamp:')
  if (!lampTags) return
  for (const L of ENT.lanterns.values()) {
    if (L.dying) continue
    const id = L.id
    label(`lamp:${id}`, `${swatch(L.row.color, L.row.active ? '' : 'off')}#${esc(id)}`, v => { const e = ENT.lanterns.get(id); return e && !e.dying ? e.group.getWorldPosition(v).add(new THREE.Vector3(0, -.2, 0)) : null }, 'lamp')
  }
}
function setLampTags(on) { lampTags = on; $('lampTagBtn').setAttribute('aria-pressed', on); refreshLampTags() }
$('lampTagBtn').onclick = () => setLampTags(!lampTags)
function setStatus(html, err = false) { const s = $('status'); s.innerHTML = html; s.classList.toggle('err', err) }
let lastResult = null
// the user's SQL, then the companion query that tells which 3D object each row is, then a fresh copy of every table
async function runUserSQL(sql, companion) {
  const res = await castleDb.run(sql)
  const comp = companion ? [await castleDb.query(companion)] : []
  return { res, ms: res.ms, comp, snapshot: await castleDb.snapshot() }
}
async function runSQL(sql) {
  $('runBtn').classList.remove('ready')
  if (!sqlReady) { setStatus('SQLite is still loading…'); return null }
  const plan = planQuery(sql)
  clearViz(); hideInspector(); $('textview').hidden = true
  $('runBtn').disabled = true
  let out
  try { out = await runUserSQL(sql, plan.companion) }
  catch (e) { $('runBtn').disabled = false; setStatus(e.message === 'timeout' ? `Query took longer than 5 s and was stopped. The database was reloaded from ${dbSource === 'file' ? DB_FILE : 'its seed state'}.` : esc(e.message), true); return { ok: false, error: e.message } }
  $('runBtn').disabled = false
  const ch = applySnapshot(out.snapshot, { animate: true })
  // any statement that is not a SELECT may have changed the database (even if a later one failed): write the file
  const wrote = out.res.results.some(r => r.changes !== undefined)
  lastResult = out.res
  const main = out.res.results.filter(r => r.columns.length).at(-1)
  // rows changed by INSERT / UPDATE / DELETE / REPLACE (also … RETURNING and WITH … UPDATE): the worker marks them `write`
  const writes = out.res.results.filter(r => r.write)
  const changes = writes.reduce((a, r) => a + r.changes, 0)
  const worldChanged = Object.values(ch).some(list => list.length)
  // BEGIN without COMMIT: saving now would silently roll the transaction back, so wait for COMMIT / ROLLBACK
  const txOpen = !!out.res.inTransaction
  const txNote = () => { if (txOpen) $('status').insertAdjacentHTML('beforeend', ` · <span style="color:#ffcf8a"><b>TRANSACTION OPEN</b> — ยังไม่บันทึกลง ${DB_FILE} · รัน COMMIT เพื่อบันทึก หรือ ROLLBACK เพื่อยกเลิก</span>`) }
  const unplacedNote = () => ch.unplaced.length ? ` · <span style="color:#f0a49a">lantern #${ch.unplaced.map(esc).join(', #')} has no building_id / island_id — it is a row in the table but has nowhere to hang in the scene</span>` : ''
  if (!out.res.ok) {
    setStatus(`<b>SQL ERROR</b> · ${esc(out.res.error)}`, true)
    narrate(ch); txNote()
    if (wrote && !txOpen) saveDb()
    return { ok: false, error: out.res.error, plan: plan.kind }
  }
  let summary = { ok: true, plan: plan.kind, rows: main?.rows.length ?? 0, changes, ms: +out.ms.toFixed(2) }
  if (plan.kind === 'mutation' || writes.length || worldChanged) {
    const n = narrate(ch)
    summary = { ...summary, lanternsAdded: ch.lanternsAdded, lanternsChanged: ch.lanternsChanged.map(c => c.id), lanternsRemoved: ch.lanternsRemoved, buildingFields: ch.buildingFields.length, buildingsDeleted: ch.buildingsDeleted, residents: ch.residents.length }
    const bad = ch.lanternsChanged.concat(ch.lanternsAdded.map(id => ({ to: ENT.lanterns.get(id)?.row ?? {} }))).filter(c => c.to.color != null && !lightColor(c.to.color).ok).map(c => c.to.color)
    const warn = bad.length ? ` · <span style="color:#f0a49a">unknown colour ${esc(bad[0])} — shown as warm (ลองใช้ red, blue, '#00e0ff')</span>` : ''
    const verb = plan.verb ?? (writes.length ? cleanSQL(writes[0].sql).replace(/^with\b[\s\S]*?\)\s*(?=insert|update|delete|replace)/i, '').split(/\s+/)[0].toLowerCase() : null)
    setStatus(`<b>${esc(verb?.toUpperCase() ?? 'SQL')}</b> · ${changes} row${changes === 1 ? '' : 's'} changed · ${out.ms.toFixed(1)} ms${n ? ` · ${n} world change${n === 1 ? '' : 's'}` : ' · nothing in the world needed to change'}${warn}${unplacedNote()}`)
    if (main) showResult(main, 'RESULT')
    else showChangedRows(ch)
  } else if (['select', 'where', 'order', 'join', 'group'].includes(plan.kind)) {
    const v = visualize(plan, out); summary = { ...summary, ...v }
    setStatus(`<b>${plan.kind.toUpperCase()}</b> · ${summary.rows} row${summary.rows === 1 ? '' : 's'} · ${out.ms.toFixed(1)} ms${v.note ? ` · ${esc(v.note)}` : ''}`)
    showResult(main, 'RESULT ROWS · แถวที่ได้')
  } else if (plan.kind === 'multi') {
    // several SELECTs: nothing changed, the last result is the one shown
    const n = out.res.results.length
    setStatus(`<b>${n} STATEMENTS</b> · ${out.ms.toFixed(1)} ms — showing the result of the last one (${summary.rows} row${summary.rows === 1 ? '' : 's'}) · run one SELECT at a time to see it in 3D`)
    showResult(main, `LAST RESULT · ผลลัพธ์ของคำสั่งสุดท้าย`)
  } else {
    setStatus(`Executed · ${summary.rows} row${summary.rows === 1 ? '' : 's'} · ${out.ms.toFixed(1)} ms — no 3D mapping for this query${plan.why ? ` (${esc(plan.why)})` : ''}, rows shown below`)
    showResult(main, 'RESULT ROWS · แถวที่ได้')
  }
  txNote()
  if (wrote && !txOpen) saveDb()
  return summary
}
function showResult(res, caption) {
  const tv = $('textview')
  if (!res) { tv.innerHTML = `<div class="cap">${esc(caption)}</div>${lastResult?.results.length ?? 0} statement(s) executed, no rows returned.`; tv.hidden = false; return }
  tv.innerHTML = `<div class="cap">${esc(caption)} · ${res.rows.length}</div><div class="scroll"><table><thead><tr>${res.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${res.rows.slice(0, 40).map(r => `<tr>${r.map((v, i) => `<td>${cellHtml(res.columns[i], v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${res.rows.length > 40 ? `<div>+ ${res.rows.length - 40} more rows</div>` : ''}`
  tv.hidden = false
}
// after INSERT / UPDATE: show the touched rows as they are now in the table
function showChangedRows(ch) {
  const pick = (table, ids) => { const rows = (SNAP[table] ?? []).filter(r => ids.includes(r.id)); return rows.length ? { columns: Object.keys(rows[0]), rows: rows.map(r => Object.values(r)) } : null }
  const lids = [...ch.lanternsAdded, ...ch.lanternsChanged.map(c => c.id)], bids = [...new Set(ch.buildingFields.map(c => c.id).concat(ch.buildingsAdded))]
  const iids = [...new Set(ch.islands.map(c => c.id))]
  const table = lids.length ? 'lanterns' : bids.length ? 'buildings' : iids.length ? 'islands' : null
  const res = table && pick(table, { lanterns: lids, buildings: bids, islands: iids }[table])
  if (res) showResult(res, `ROWS NOW IN ${table} · ข้อมูลหลังเปลี่ยน`)
}
$('runBtn').onclick = () => runSQL($('sqlInput').value)
$('sqlInput').addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); runSQL($('sqlInput').value) } })
$('exportDbBtn').onclick = async () => {
  try {
    const bytes = await castleDb.exportFile()
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.sqlite3' }))
    const link = document.createElement('a')
    link.href = url
    link.download = DB_FILE
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (error) {
    setStatus(esc(error.message), true)
  }
}
$('resetBtn').onclick = async () => {
  if (!sqlReady) return
  clearViz(); hideInspector()
  await castleDb.reset()
  applySnapshot(await castleDb.snapshot()); $('sqlInput').value = currentCat.sql
  setStatus('Database restored to its seed state · the world follows')
  if (dbSource !== 'seed-fallback') { dbSource = 'file'; await saveDb() }  // Reset also rewrites castle.db
}
$('explainBtn').onclick = e => { const ex = $('explain'); ex.hidden = !ex.hidden; e.currentTarget.setAttribute('aria-expanded', !ex.hidden) }
$('exploreBtn').onclick = () => { document.body.classList.add('sql-mode'); chooseCat(currentCat.id); $('sqlInput').focus({ preventScroll: true }) }
$('leaveBtn').onclick = () => { document.body.classList.remove('sql-mode'); setLampTags(false); clearViz(); hideInspector(); interrupt(); flyTo(HERO.pos, HERO.target, 2.6) }
$('collapseBtn').onclick = e => { const p = $('sqlPanel'); p.classList.toggle('collapsed'); e.currentTarget.setAttribute('aria-expanded', !p.classList.contains('collapsed')) }
castleDb.onRestart = async () => {
  try { const r = await openDb(25000); applySnapshot(r.snapshot, { animate: false }); clearViz() } catch { /* status already shows the timeout */ }
}

/* =====================================================================
   22b. TABLE GUIDE — every table, and which rows belong to each building
   Rendered from the live database snapshot, so it follows INSERT / UPDATE / DELETE.
   ===================================================================== */
const TABLE_INFO = {
  islands: { c: '#bcd2ff', th: 'เกาะลอยฟ้า แต่ละแถวคือเกาะหนึ่งเกาะ', scene: 'ในฉาก: ก้อนหินลอยแต่ละก้อน ความสูงของเกาะมาจากคอลัมน์ altitude', cols: { id: 'รหัสเกาะ', name: 'ชื่อเกาะ', altitude: 'ความสูง (เมตร)', district: 'ย่าน' } },
  buildings: { c: '#f2c27b', th: 'อาคารบนเกาะ แต่ละแถวคืออาคารหนึ่งหลัง', scene: 'ในฉาก: บ้าน หอคอย ห้องโถง สีหลังคามาจาก roof_color', cols: { id: 'รหัสอาคาร', island_id: 'อยู่บนเกาะไหน', name: 'ชื่ออาคาร', type: 'ประเภท (keep, tower, cottage …)', roof_color: 'สีหลังคา', occupied: '1 = มีคนอยู่ · 0 = ว่าง (หน้าต่างดับ)' } },
  residents: { c: '#9fd8b8', th: 'ผู้อยู่อาศัย แต่ละแถวคือคนหนึ่งคน', scene: 'ในฉาก: หน้าต่างที่สว่าง หนึ่งคนต่อหนึ่งหน้าต่าง', cols: { id: 'รหัสคน', building_id: 'อยู่ในอาคารไหน', name: 'ชื่อ', occupation: 'อาชีพ', age: 'อายุ' } },
  lanterns: { c: '#ff9f5a', th: 'ตะเกียง / หลอดไฟ แต่ละแถวคือไฟหนึ่งดวง', scene: 'ในฉาก: ตะเกียงที่ติดบนอาคาร สีของแสงมาจากคอลัมน์ color', cols: { id: 'รหัสตะเกียง', building_id: 'ติดอยู่ที่อาคารไหน (หรือ NULL)', island_id: 'แขวนบนเกาะ (ถ้าไม่ได้ติดกับอาคาร)', brightness: 'ความสว่าง 0 – 1', active: '1 = เปิด · 0 = ปิด', color: 'สีไฟ: red, blue, แดง, #00e0ff …' } },
  routes: { c: '#c7a3d9', th: 'เส้นทางระหว่างเกาะ แต่ละแถวคือเส้นทางหนึ่งเส้น', scene: 'ในฉาก: จุดแสงจาง ๆ ที่โค้งเชื่อมระหว่างเกาะ', cols: { id: 'รหัสเส้นทาง', from_island_id: 'จากเกาะ', to_island_id: 'ไปเกาะ', route_type: 'ประเภท (sky ferry, timber bridge …)' } },
}
let guideTab = 'tables', guideSeq = 0
function openGuide(tab) { if (labMode) return; if (tab) guideTab = tab; $('guide').hidden = false; renderGuide(); $('guideClose').focus({ preventScroll: true }) }
function closeGuide() { $('guide').hidden = true }
$('guideClose').onclick = closeGuide
$('guideHeroBtn').onclick = () => openGuide()
$('gTabTables').onclick = () => { guideTab = 'tables'; renderGuide() }
$('gTabBuildings').onclick = () => { guideTab = 'buildings'; renderGuide() }
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('guide').hidden) closeGuide() })
$('guide').addEventListener('click', e => {
  const t = e.target.closest('[data-sql],[data-goto]'); if (!t) return
  if (t.dataset.sql) guideRun(t.dataset.sql)
  else { const id = Number(t.dataset.goto); closeGuide(); interrupt(); const get = anchorOf.buildings(id); if (get) frameAround([get(new THREE.Vector3())], { elevation: .32, min: 9 }); if (sqlReady) inspect({ table: 'buildings', id }) }
})
function guideRun(sql) {
  closeGuide(); document.body.classList.add('sql-mode')
  chooseCat(/set\s+color/i.test(sql) ? 'color' : /^(update|insert|delete)/i.test(sql) ? 'update' : /\bwhere\b/i.test(sql) ? 'where' : 'select', { focus: false })
  $('sqlInput').value = sql; runSQL(sql)
}
const pills = items => items.length ? items.join('') : '<span class="none">ไม่มีแถว · no rows</span>'
async function renderGuide() {
  const seq = ++guideSeq, body = $('guideBody')
  $('gTabTables').setAttribute('aria-selected', guideTab === 'tables'); $('gTabBuildings').setAttribute('aria-selected', guideTab === 'buildings')
  if (!SNAP) { body.innerHTML = '<p class="lead">Loading SQLite…</p>'; return }
  if (guideTab === 'tables') {
    const info = {}
    for (const t of MAPPED) {
      const cols = await castleDb.query(GUIDE.columns(t)).catch(() => ({}))
      const fks = await castleDb.query(GUIDE.foreignKeys(t)).catch(() => ({}))
      info[t] = { cols: cols.ok ? cols.rows : [], colNames: cols.columns ?? [], fks: fks.ok ? fks.rows.map(r => Object.fromEntries(fks.columns.map((c, i) => [c, r[i]]))) : [] }
    }
    if (seq !== guideSeq) return
    const cards = MAPPED.map(t => {
      const T = TABLE_INFO[t], I = info[t], ci = n => I.colNames.indexOf(n)
      const cols = I.cols.map(r => {
        const name = r[ci('name')], type = r[ci('type')], pk = r[ci('pk')], fk = I.fks.find(f => f.from === name)
        const colDesc = hasOwn(T.cols, name) ? T.cols[name] : ''
        return `<dt class="${pk ? 'pk' : ''}">${esc(name)}</dt><dd title="${esc(colDesc)}">${esc(type)}${fk ? ` → ${esc(fk.table)}.${esc(fk.to)}` : ''}${colDesc ? ` · <span style="font-family:var(--thai)">${esc(colDesc)}</span>` : ''}</dd>`
      }).join('')
      return `<article class="gcard t" style="--tc:${T.c}"><header><b>${t}</b><span>${SNAP[t]?.length ?? 0} ROWS</span></header>
        <p>${T.th}</p><div class="scene">${T.scene}</div><dl class="cols">${cols}</dl>
        <div class="acts"><button data-sql="SELECT * FROM ${t};">SELECT * FROM ${t} →</button>${t === 'lanterns' ? `<button data-sql="UPDATE lanterns SET color = 'blue' WHERE id = 3;">SET color = 'blue' →</button>` : ''}</div></article>`
    }).join('')
    body.innerHTML = `<div class="legend">${MAPPED.map(t => `<span><i style="--tc:${TABLE_INFO[t].c}"></i>${t}</span>`).join('')}</div>
      <h3>ความสัมพันธ์ <small>RELATIONSHIPS</small></h3>
      <ul class="rels">${[
        ['buildings.island_id', 'islands.id', 'ตึกนี้อยู่บนเกาะไหน'],
        ['residents.building_id', 'buildings.id', 'คนนี้อยู่ตึกไหน'],
        ['lanterns.building_id', 'buildings.id', 'ไฟดวงนี้ติดที่ตึกไหน'],
        ['lanterns.island_id', 'islands.id', 'ไฟที่แขวนบนเกาะ (ไม่มีตึก)'],
        ['routes.from_island_id / to_island_id', 'islands.id', 'เส้นทางจากเกาะไหนไปเกาะไหน'],
      ].map(([a, b, th]) => `<li><code>${a}</code> → <code>${b}</code><span>${th}</span></li>`).join('')}</ul>
      <p class="lead" style="margin-top:10px">ลบอาคาร (DELETE FROM buildings) แล้ว แถวใน residents และ lanterns ที่ชี้มาที่อาคารนั้นจะถูกลบตาม (ON DELETE CASCADE)</p>
      <h3>ตารางทั้งหมด <small>${MAPPED.length} TABLES</small></h3><div class="gcards">${cards}</div>`
    return
  }
  // BY BUILDING: one card per building, with its row in buildings and the rows that point at it from residents / lanterns
  const C = TABLE_INFO
  const trow = (t, n, html) => `<div class="trow" style="--tc:${C[t].c}"><b>${t}<small>${n} row${n === 1 ? '' : 's'}</small></b><div>${html}</div></div>`
  const lampPill = l => `<span class="pill">${swatch(l.color, l.active ? '' : 'off')}#${esc(l.id)} ${esc(l.color)} · ${l.active ? esc(l.brightness) : 'off'}</span>`
  const islands = [...ISLAND_ROWS.values()].sort((a, b) => a.id - b.id)
  let html = `<p class="lead" style="margin-top:0">ข้อมูลของแต่ละตึกกระจายอยู่ใน 3 ตาราง: แถวของตึกเองใน <b style="color:${C.buildings.c};font-weight:500">buildings</b> · คนที่อยู่ใน <b style="color:${C.residents.c};font-weight:500">residents</b> (building_id = id ของตึก) · ไฟใน <b style="color:${C.lanterns.c};font-weight:500">lanterns</b> (building_id = id ของตึก) กด “VIEW” เพื่อบินไปดูตึกนั้นในฉาก</p>`
  for (const isl of islands) {
    const bl = [...STATE.buildings.values()].filter(b => b.island_id === isl.id).sort((a, b) => a.id - b.id)
    const islandLamps = SNAP.lanterns.filter(l => l.building_id == null && l.island_id === isl.id)
    const islIdSql = Number.isFinite(Number(isl.id)) ? String(Number(isl.id)) : `'${String(isl.id).replace(/'/g, "''")}'`
    html += `<div class="island-head"><b>${esc(isl.name)}</b><span>ISLAND #${esc(isl.id)} · ${esc(isl.altitude)} M · ${esc(isl.district)} · ${bl.filter(b => !b.deleted).length} BUILDING${bl.length === 1 ? '' : 'S'}${isl.deleted ? ' · ROW DELETED' : isl.virtual ? ' · NEW ROW' : ''}</span></div><div class="gcards">`
    for (const b of bl) {
      const bIdSql = Number.isFinite(Number(b.id)) ? String(Number(b.id)) : `'${String(b.id).replace(/'/g, "''")}'`
      if (b.deleted) { html += `<article class="gcard deleted"><header><b>${esc(b.name)}</b><span>#${esc(b.id)}</span></header><div class="flagrow"><span class="flag del">ROW DELETED</span></div><p>แถวนี้ถูกลบออกจาก buildings แล้ว (residents และ lanterns ของตึกนี้ถูกลบตามด้วย) ตัวอาคารในฉากยังอยู่เป็นภาพจำลอง</p><div class="acts"><button data-sql="${esc(`SELECT * FROM buildings WHERE id = ${bIdSql};`)}">SELECT … WHERE id = ${esc(b.id)} →</button></div></article>`; continue }
      const res = SNAP.residents.filter(r => r.building_id === b.id), lamps = SNAP.lanterns.filter(l => l.building_id === b.id)
      html += `<article class="gcard"><header><b>${esc(b.name)}</b><span>BUILDING #${esc(b.id)}</span></header>
        <div class="flagrow"><span class="flag">${esc(b.type)}</span><span class="flag">${b.occupied ? 'OCCUPIED' : 'VACANT'}</span>${b.virtual ? '<span class="flag new">NEW ROW · INSERTED</span>' : ''}</div>
        ${trow('buildings', 1, `${roofSwatch(b.roof_color)} roof_color ${esc(b.roof_color)} · type ${esc(b.type)} · occupied ${esc(b.occupied)}`)}
        ${trow('residents', res.length, pills(res.map(r => `<span class="pill">${esc(r.name)} · ${esc(r.occupation)}</span>`)))}
        ${trow('lanterns', lamps.length, pills(lamps.map(lampPill)))}
        <div class="acts">${ENT.buildings.has(b.id) ? `<button data-goto="${esc(b.id)}">VIEW · ดูในฉาก</button>` : ''}<button data-sql="${esc(`SELECT * FROM residents WHERE building_id = ${bIdSql};`)}">residents →</button><button data-sql="${esc(`SELECT * FROM lanterns WHERE building_id = ${bIdSql};`)}">lanterns →</button></div></article>`
    }
    if (islandLamps.length) html += `<article class="gcard"><header><b>Island lanterns</b><span>NO BUILDING</span></header><p>ไฟที่แขวนบนเกาะโดยตรง (building_id เป็น NULL, island_id = ${esc(isl.id)})</p>${trow('lanterns', islandLamps.length, pills(islandLamps.map(lampPill)))}<div class="acts"><button data-sql="${esc(`SELECT * FROM lanterns WHERE island_id = ${islIdSql};`)}">lanterns →</button></div></article>`
    if (!bl.length && !islandLamps.length) html += `<article class="gcard"><p>เกาะนี้ไม่มีอาคารหรือตะเกียง</p></article>`
    html += '</div>'
  }
  body.innerHTML = html
}

/* =====================================================================
   23. INSPECTOR · HOVER · CLICK
   ===================================================================== */
let inspectorAnchor = null
function hideInspector() { $('inspector').hidden = true; inspectorAnchor = null }
async function inspect(pick) {
  const box = $('inspector'); let html = ''
  const { table, id } = pick
  if (table === 'buildings') {
    const b = await castleDb.query(INSPECT.building, [id])
    const r = await castleDb.query(INSPECT.residentsOfBuilding, [id])
    const l = await castleDb.query(INSPECT.lanternsOfBuilding, [id])
    if (!b.rows?.length) html = `<header>BUILDING #${esc(id)}<button class="icon-btn" data-close>✕</button></header><h3>${esc(STATE.buildings.get(id)?.name)}</h3><div class="sub">This row is no longer in the database. The architecture is kept as a simulation overlay.</div>`
    else {
      const [bid, name, type, roof, occ, island] = b.rows[0]
      html = `<header>BUILDINGS · ID ${esc(bid)}<button class="icon-btn" data-close aria-label="Close">✕</button></header><h3>${esc(name)}</h3><dl><dt>type</dt><dd>${esc(type)}</dd><dt>roof_color</dt><dd>${cellHtml('roof_color', roof)}</dd><dt>occupied</dt><dd>${esc(occ)}</dd><dt>island</dt><dd>${esc(island)}</dd></dl>
      <div class="sub"><b style="font-weight:400;color:var(--muted)">residents</b> · ${r.rows.length ? r.rows.map(x => `${esc(x[0])} (${esc(x[1])}, ${esc(x[2])})`).join(', ') : 'none'}</div>
      <div class="sub"><b style="font-weight:400;color:var(--muted)">lanterns</b> · ${l.rows.length ? l.rows.map(x => `${swatch(x[3], x[2] ? '' : 'off')} #${esc(x[0])} ${esc(x[3])} · ${x[2] ? esc(x[1]) : 'off'}`).join(', ') : 'none'}</div>`
    }
  } else if (table === 'islands') {
    const i = await castleDb.query(INSPECT.island, [id])
    if (!i.rows?.length) html = `<header>ISLAND #${esc(id)}<button class="icon-btn" data-close>✕</button></header><div class="sub">This row is no longer in the database.</div>`
    else { const [iid, name, alt, district, nb] = i.rows[0]; html = `<header>ISLANDS · ID ${esc(iid)}<button class="icon-btn" data-close aria-label="Close">✕</button></header><h3>${esc(name)}</h3><dl><dt>altitude</dt><dd>${esc(alt)} m</dd><dt>district</dt><dd>${esc(district)}</dd><dt>buildings</dt><dd>${esc(nb)}</dd></dl>` }
  } else if (table === 'lanterns') {
    const l = await castleDb.query(INSPECT.lantern, [id])
    if (!l.rows?.length) return
    const [lid, br, act, bname, iid, col] = l.rows[0]
    html = `<header>LANTERNS · ID ${esc(lid)}<button class="icon-btn" data-close aria-label="Close">✕</button></header><h3>${swatch(col)} Lantern #${esc(lid)}</h3><dl><dt>color</dt><dd>${cellHtml('color', col)}${lightColor(col).ok ? '' : ' <span style="color:#f0a49a">(unknown · shown warm)</span>'}</dd><dt>brightness</dt><dd>${esc(br)}</dd><dt>active</dt><dd>${esc(act)}</dd><dt>building</dt><dd>${esc(bname ?? '—')}</dd>${iid ? `<dt>island_id</dt><dd>${esc(iid)}</dd>` : ''}</dl>
      <div class="sub">ลองเปลี่ยนสี: <code>UPDATE lanterns SET color = 'red' WHERE id = ${esc(lid)};</code></div>`
  }
  box.innerHTML = html; box.hidden = false
  box.querySelector('[data-close]')?.addEventListener('click', hideInspector)
  inspectorAnchor = anchorOf[table]?.(id) ?? null
}
UPDATERS.push(() => {
  if (!inspectorAnchor || $('inspector').hidden) return
  const p = inspectorAnchor(new THREE.Vector3()).project(camera), box = $('inspector')
  const x = Math.min(innerWidth - 280, Math.max(12, (p.x * .5 + .5) * innerWidth + 24)), y = Math.min(innerHeight - box.offsetHeight - 12, Math.max(12, (-p.y * .5 + .5) * innerHeight - 40))
  box.style.left = x + 'px'; box.style.top = y + 'px'
})
const tip = $('tooltip')
canvas.addEventListener('pointermove', ev => {
  if (labMode) return
  pointer.set(ev.clientX / innerWidth * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1); raycaster.setFromCamera(pointer, camera)
  const th = VIZ.hoverables.length ? raycaster.intersectObjects(VIZ.hoverables, false)[0] : null
  if (th) {
    const m = th.object.userData.trail; hover.key = th.object.uuid; hover.building = null
    tip.innerHTML = `<b>SOURCE</b> ${m.src}<br><b>TARGET</b> ${m.dst}<br><b>KEY</b> ${m.key}<br><b>RELATIONSHIP</b> ${m.rel}`
  } else {
    hover.key = null
    const pick = raycaster.intersectObjects(pickables, false)[0]?.object.userData.pick
    hover.building = pick?.table === 'buildings' ? pick.id : null
    if (pick) {
      const lr = pick.table === 'lanterns' ? ENT.lanterns.get(pick.id)?.row : null
      const name = pick.table === 'buildings' ? esc(STATE.buildings.get(pick.id)?.name) : pick.table === 'islands' ? esc(ISLAND_ROWS.get(pick.id)?.name) : lr ? `${swatch(lr.color, lr.active ? '' : 'off')} color ${esc(lr.color)} · brightness ${esc(lr.brightness)}${lr.active ? '' : ' · off'}` : `Lantern #${esc(pick.id)}`
      tip.innerHTML = `<b>${esc(String(pick.table).toUpperCase())} · ${esc(pick.id)}</b><br>${name}<br><span style="color:var(--muted)">click to inspect</span>`
    }
    if (!pick) { tip.hidden = true; canvas.style.cursor = ''; return }
  }
  tip.hidden = false; canvas.style.cursor = 'pointer'
  tip.style.left = Math.min(innerWidth - 330, ev.clientX + 16) + 'px'; tip.style.top = (ev.clientY + 16) + 'px'
})
canvas.addEventListener('pointerleave', () => { tip.hidden = true; hover.building = null; hover.key = null })
canvas.addEventListener('pointerdown', ev => { downAt = [ev.clientX, ev.clientY] })
canvas.addEventListener('pointerup', ev => {
  if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5 || labMode) return
  const pick = pickAt(ev)
  if (!pick) { hideInspector(); return }
  interrupt()
  const get = anchorOf[pick.table]?.(pick.id)
  if (pick.table === 'lanterns') viewLanterns([pick.id], { min: 5.5 })
  else if (get) { const p = get(new THREE.Vector3()); frameAround([p], { elevation: .32, min: pick.table === 'islands' ? 16 : 9 }) }
  if (sqlReady) inspect(pick)
})

/* =====================================================================
   24. SQL INJECTION LAB — a small chamber inside the Moon Tower
   ===================================================================== */
const CHAMBER_Y = -150
const chamber = new THREE.Group(); chamber.position.set(0, CHAMBER_Y, 0); chamber.visible = false; scene.add(chamber)
const gate = { bars: new THREE.Group(), lift: 0, want: 0 }
const labLights = { warmA: new THREE.PointLight('#ffb067', 0, 9, 2), warmB: new THREE.PointLight('#ffb067', 0, 9, 2), sec: new THREE.PointLight('#ff6a4a', 0, 8, 2), moon: new THREE.SpotLight('#9fb4ff', 0, 14, .32, .6, 1.2) }
scene.add(labLights.warmA, labLights.warmB, labLights.sec, labLights.moon, labLights.moon.target)
const holo = [], board = { c: null, tex: null, m: null, want: 0 }
{
  const R = 4.2, H = 5.2
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 40, 1, true), new THREE.MeshStandardMaterial({ map: TEX.stone, color: '#a8957e', roughness: .9, side: THREE.BackSide }))
  { const uv = wall.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 9, uv.getY(i) * 3.4) }
  wall.position.y = H / 2; wall.receiveShadow = true; chamber.add(wall)
  const floor = mesh(new THREE.CircleGeometry(R, 40), MAT.wood, false, true); floor.rotation.x = -Math.PI / 2; chamber.add(floor)
  const ceil = mesh(new THREE.CircleGeometry(R, 40), MAT.woodDark, false, true); ceil.rotation.x = Math.PI / 2; ceil.position.y = H; chamber.add(ceil)
  for (let i = -2; i <= 2; i++) chamber.add(box(R * 2, .22, .26, MAT.woodDark, 0, H - .2, i * 1.5, false))
  // slit windows with moonlight
  for (const a of [-2.25, -1.55, 1.75, 2.35]) {
    const slit = new THREE.Mesh(new THREE.PlaneGeometry(.16, 1.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(.55, .65, 1.1), toneMapped: false }))
    slit.position.set(Math.sin(a) * (R - .03), 3.1, Math.cos(a) * (R - .03)); slit.lookAt(0, 3.1, 0); chamber.add(slit)
  }
  const beam = new THREE.Mesh(new THREE.ConeGeometry(1.1, 4.2, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#8fa6e6', transparent: true, opacity: .07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }))
  beam.position.set(-1.0, 1.6, 2.3); beam.rotation.set(.55, 0, .45); chamber.add(beam)
  // archway + portcullis gate on the back wall
  chamber.add(box(.5, 3.0, .5, MAT.stone, -1.3, 1.5, -3.75)); chamber.add(box(.5, 3.0, .5, MAT.stone, 1.3, 1.5, -3.75)); chamber.add(box(3.1, .5, .55, MAT.stone, 0, 3.2, -3.75))
  const door = box(2.1, 2.9, .1, new THREE.MeshStandardMaterial({ color: '#141017', roughness: 1 }), 0, 1.45, -3.95, false); chamber.add(door)
  for (let i = 0; i < 7; i++) gate.bars.add(cyl(.035, .035, 2.9, MAT.iron, -.9 + i * .3, 1.45, 0, 6))
  for (let j = 0; j < 4; j++) gate.bars.add(box(2.0, .05, .05, MAT.iron, 0, .4 + j * .75, 0))
  gate.bars.position.set(0, 0, -3.6); chamber.add(gate.bars)
  // desk, terminal, lamps
  chamber.add(box(1.8, .08, .8, MAT.wood, 1.9, .95, .4)); for (const [x, z] of [[1.1, .1], [2.7, .1], [1.1, .7], [2.7, .7]]) chamber.add(cyl(.04, .04, .95, MAT.woodDark, x, .47, z, 6))
  for (const [x, z, L] of [[-3.2, -1.6, labLights.warmA], [3.2, -1.6, labLights.warmB]]) { const l = makeLanternMesh('wall'); l.group.position.set(x, 2.2, z); l.group.lookAt(0, 2.2, 0); l.glass.emissiveIntensity = 2.6; chamber.add(l.group); L.position.set(x * .85, CHAMBER_Y + 2.2, z * .85) }
  // holographic teaching panels (canvas, updated with the real assembled query)
  for (const [x, ry, title, tint] of [[-1.7, .5, 'VULNERABLE QUERY', '#ff9a7a'], [1.7, -.5, 'PREPARED STATEMENT', '#8fe0c6']]) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 320
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.0), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: .9, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }))
    m.position.set(x, 2.15, -2.2); m.rotation.y = ry; chamber.add(m)
    holo.push({ c, tex, m, title, tint, base: 2.15 }); drawHolo(holo.at(-1), '—')
  }
  // the records board behind the gate: the rows the login query returned, revealed as the bars rise
  const c = document.createElement('canvas'); c.width = 768; c.height = 1080
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.92, 2.7), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }))
  m.position.set(0, 1.45, -3.88); chamber.add(m)
  Object.assign(board, { c, tex, m })
  drawBoard(null)
}
function drawBoard(r) {
  const g = board.c.getContext('2d'), W = 768, H = 1080
  g.clearRect(0, 0, W, H)
  g.fillStyle = 'rgba(10,8,12,.92)'; g.fillRect(0, 0, W, H)
  if (!r) { board.tex.needsUpdate = true; return }
  const leaked = r.leaked > 0, accent = !r.ok ? '#e8b46a' : leaked ? '#ff7a62' : r.rows.length ? '#e9c58f' : '#7fd3bb'
  g.strokeStyle = accent; g.lineWidth = 3; g.strokeRect(10, 10, W - 20, H - 20)
  g.fillStyle = accent; g.font = '600 46px "Geist Mono", monospace'
  g.fillText(!r.ok ? 'SQL ERROR' : leaked ? 'DATA LEAKED' : r.rows.length ? 'RECORDS RETURNED' : 'NO RECORDS', 36, 72)
  g.font = '26px "Geist Mono", monospace'; g.fillStyle = '#b9b2a6'
  g.fillText(r.ok ? `${r.rows.length} row${r.rows.length === 1 ? '' : 's'} from the login query${leaked ? ` · ${r.leaked} secret value${r.leaked === 1 ? '' : 's'}` : ''}` : 'the query could not run', 36, 112)
  if (!r.ok || !r.rows.length) {
    g.font = '26px "Geist Mono", monospace'; g.fillStyle = '#8f8a82'
    g.fillText(r.ok ? 'the gate stays shut — nothing to show' : String(r.error).slice(0, 44), 36, 200)
    board.tex.needsUpdate = true; return
  }
  const cols = r.columns, x0 = 32, colW = [64, 300, 360], top = 190, rowH = Math.min(104, (H - top - 60) / (r.rows.length + 1))
  g.font = '500 26px "Geist Mono", monospace'; g.fillStyle = '#8f8a82'
  let x = x0; cols.forEach((col, i) => { g.fillText(col.toUpperCase(), x, top); x += colW[i] ?? 200 })
  g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, top + 16); g.lineTo(W - 36, top + 16); g.stroke()
  const fit = (s, w) => { s = String(s ?? 'NULL'); if (g.measureText(s).width <= w - 16) return s; while (s.length > 1 && g.measureText(s + '…').width > w - 16) s = s.slice(0, -1); return s + '…' }
  r.rows.slice(0, 12).forEach((row, j) => {
    const y = top + rowH * (j + 1) + 6; let x = x0
    row.forEach((v, i) => {
      const w = colW[i] ?? 200, secret = r.isSecret(v)
      g.font = `${secret ? '600' : '400'} 28px "Geist Mono", monospace`
      if (secret) { g.fillStyle = 'rgba(255,90,60,.22)'; g.fillRect(x - 8, y - 32, w - 6, 44) }
      g.fillStyle = secret ? '#ff8a78' : '#e8e2d4'; g.fillText(fit(v, w), x, y); x += w
    })
  })
  if (r.rows.length > 12) { g.fillStyle = '#8f8a82'; g.font = '22px "Geist Mono", monospace'; g.fillText(`+ ${r.rows.length - 12} more`, x0, H - 40) }
  board.tex.needsUpdate = true
}
function drawHolo(h, text, state = '') {
  const g = h.c.getContext('2d'); g.clearRect(0, 0, 512, 320)
  g.strokeStyle = h.tint; g.globalAlpha = .55; g.strokeRect(6, 6, 500, 308); g.globalAlpha = 1
  g.fillStyle = h.tint; g.font = '500 22px "Geist Mono", monospace'; g.fillText(h.title, 22, 44)
  g.font = '18px "Geist Mono", monospace'; g.globalAlpha = .85
  const words = text.split(/(?<=\s)/); let line = '', y = 92
  for (const w of words) { if (g.measureText(line + w).width > 466) { g.fillText(line, 22, y); y += 28; line = w } else line += w }
  g.fillText(line, 22, y); g.globalAlpha = 1
  if (state) { g.font = '500 20px "Geist Mono", monospace'; g.fillText(state, 22, 290) }
  h.tex.needsUpdate = true
}
UPDATERS.push(dt => {
  if (!chamber.visible) return
  gate.lift += (gate.want - gate.lift) * Math.min(1, dt * 1.6); gate.bars.position.y = gate.lift * 2.4
  board.m.material.opacity += (board.want - board.m.material.opacity) * Math.min(1, dt * 2.2)
  holo.forEach((h, i) => { h.m.position.y = h.base + Math.sin(time * 1.2 + i) * .03 })
  labLights.warmA.intensity = labLights.warmB.intensity = 5 + Math.sin(time * 9) * .25
})
let labProtected = false
function setLabMode(p) { labProtected = p; $('modeVuln').setAttribute('aria-pressed', !p); $('modeSafe').setAttribute('aria-pressed', p); previewLab() }
$('modeVuln').onclick = () => setLabMode(false)
$('modeSafe').onclick = () => setLabMode(true)
$('presetValid').onclick = () => { $('labUser').value = 'warden'; $('labPass').value = 'moonlight-42'; previewLab() }
$('presetInject').onclick = () => { $('labUser').value = "' OR 1=1 --"; $('labPass').value = 'anything'; previewLab() }
$('presetUnion').onclick = () => { $('labUser').value = "' UNION SELECT id, username, password FROM accounts --"; $('labPass').value = 'anything'; previewLab() }
$('presetVault').onclick = () => { $('labUser').value = "' UNION SELECT id, item, secret FROM vault --"; $('labPass').value = 'anything'; previewLab() }
$('labUser').oninput = $('labPass').oninput = previewLab
function assembledHtml(u, p, prot) {
  if (prot) return `SELECT id, username, role FROM accounts\nWHERE username = <span class="ph">?</span> AND password = <span class="ph">?</span>`
  const { beforeUser: head, betweenUserAndPass: mid, afterPass: tail } = LOGIN_SQL_PARTS
  const full = head + u + mid + p + tail, ci = full.indexOf('--', head.length)
  // render the user-supplied parts highlighted; anything after an injected -- is a comment to SQLite
  const parts = [[head, ''], [u, 'inp'], [mid, ''], [p, 'inp'], [tail, '']]
  let pos = 0, html = ''
  for (const [txt, cls] of parts) {
    let seg = ''
    for (const ch of txt) { const inComment = ci >= 0 && pos >= ci + 2; seg += `<span class="${[cls, inComment ? 'cm' : ''].filter(Boolean).join(' ')}">${esc(ch)}</span>`; pos++ }
    html += seg
  }
  return html
}
function previewLab() {
  const u = $('labUser').value, p = $('labPass').value
  $('labSql').innerHTML = assembledHtml(u, p, labProtected)
  const bound = $('labBound'); bound.hidden = !labProtected
  if (labProtected) bound.textContent = `bound parameters → [ ${JSON.stringify(u)}, ${JSON.stringify(p)} ]  (sent as data, never parsed as SQL)`
}
async function labTest(u, p, prot) {
  const r = prot ? await lab.loginProtected(u, p) : await lab.loginVulnerable(u, p)
  const granted = r.ok && r.rows.length > 0, injected = /['"]|--|;/.test(u + p), union = /\bunion\b/i.test(u + p)
  // stacked query: a ; in the input ended the login SELECT and SQLite ran the next statement too (DROP, UPDATE …)
  const stacked = !prot && (r.statements?.length ?? 0) > 1
  const secrets = new Set(r.secrets ?? []), isSecret = v => v != null && secrets.has(String(v))
  const leaked = r.ok ? r.rows.reduce((a, row) => a + row.filter(isSecret).length, 0) : 0
  const extra = stacked ? r.statements.slice(1).map(s => s.trim().replace(/\s+/g, ' ')).join(' ; ') : ''
  let thai
  if (!r.ok && /no such table/i.test(r.error ?? '')) thai = `ตารางที่คำสั่ง login ต้องใช้ไม่มีอยู่แล้ว — ถูกลบไปโดย payload ก่อนหน้า (เช่น <code>'; DROP TABLE accounts; --</code>) ไม่ใช่เพราะข้อความที่พิมพ์ครั้งนี้ กด RESET LAB เพื่อสร้างตารางใหม่`
  else if (!r.ok && prot) thai = 'ฐานข้อมูลตอบกลับเป็น error แต่ไม่ได้เกิดจากข้อความที่พิมพ์ เพราะในโหมด PROTECTED ค่าที่พิมพ์ถูกส่งเป็นพารามิเตอร์ ไม่เคยถูกอ่านเป็น SQL'
  else if (!r.ok) thai = 'SQL ผิดรูปแบบ เพราะข้อความที่พิมพ์ไปทำลายโครงสร้างคำสั่ง นี่คือสัญญาณว่าคำสั่งถูกสร้างด้วยการต่อสตริง (ไม่ปลอดภัย)'
  else if (stacked) thai = `เครื่องหมาย ; ปิดคำสั่ง login แล้วข้อความที่เหลือกลายเป็น <b>คำสั่ง SQL ใหม่ที่ถูกรันจริง</b>: <code>${esc(extra)}</code> — ประตูอาจยังปิด แต่ฐานข้อมูลถูกแก้ไปแล้ว (ถ้าเป็น DROP TABLE ตารางหายจริง กด RESET LAB เพื่อสร้างใหม่) โหมด PROTECTED ป้องกันได้เพราะ ; ในพารามิเตอร์เป็นแค่ตัวอักษร`
  else if (!prot && granted && union) thai = `UNION SELECT ต่อผลลัพธ์ของคำสั่งที่สองเข้าไปท้ายคำสั่ง login เดิม (จำนวนคอลัมน์ต้องเท่ากัน คือ 3 คอลัมน์) ข้อมูลจากคอลัมน์หรือตารางที่ไม่ควรถูกอ่านจึงโผล่ออกมาในผลลัพธ์ — ช่องสีแดงคือค่าลับ ${leaked} ค่าที่หลุดออกมา ทั้งที่หัวคอลัมน์ยังชื่อ username / role เหมือนเดิม`
  else if (!prot && granted && injected && /\bor\b/i.test(u + p)) thai = `ข้อความที่พิมพ์มีเครื่องหมาย ' ไปปิดสตริงเอง แล้วต่อเงื่อนไขใหม่ (เช่น OR 1=1) ทำให้ WHERE เป็นจริงกับทุกแถว ส่วน -- ทำให้การตรวจรหัสผ่านกลายเป็นคอมเมนต์ ประตูจึงเปิดทั้งที่ไม่รู้รหัสผ่าน${r.rows.length > 1 ? ' และได้รายชื่อบัญชีทุกบัญชีกลับมาด้วย (ตารางด้านล่าง และบนกระดานหลังประตู)' : ''}`
  else if (!prot && granted && injected) thai = `เครื่องหมาย ' ปิดสตริงชื่อผู้ใช้ แล้ว -- ทำให้ส่วน <code>AND password = …</code> กลายเป็นคอมเมนต์ SQLite จึงไม่ตรวจรหัสผ่านเลย — เข้าระบบเป็น ${esc(r.rows[0]?.[1])} ได้ทั้งที่ไม่รู้รหัสผ่าน`
  else if (prot && !granted && injected) thai = 'ค่าที่พิมพ์ถูกส่งเป็นพารามิเตอร์ (bound value) SQLite มองทั้งก้อนเป็นข้อความธรรมดา ไม่ใช่คำสั่ง จึงไม่มีผู้ใช้ชื่อนี้ ประตูไม่เปิด — นี่คือเหตุผลที่ prepared statement ป้องกัน SQL injection ได้'
  else if (granted) thai = 'ชื่อผู้ใช้และรหัสผ่านตรงกับบัญชีสมมติในฐานข้อมูลจริง จึงเข้าสู่ระบบได้ตามปกติ'
  else thai = 'ไม่พบบัญชีที่ตรงกับชื่อผู้ใช้และรหัสผ่านนี้ ประตูยังปิดอยู่'
  return { ...r, granted, injected: injected || stacked, union, stacked, leaked, isSecret, thai }
}
function leakTable(r, prot) {
  if (!r.ok) return ''
  const cap = !r.rows.length ? 'RETURNED ROWS · 0 · ไม่มีข้อมูลออกมา' : r.leaked ? `LEAKED ROWS · ข้อมูลที่หลุด · ${r.rows.length} rows · ${r.leaked} secret` : `RETURNED ROWS · ข้อมูลที่ได้ · ${r.rows.length}`
  if (!r.rows.length) return `<div class="leak${prot ? ' safe' : ''}"><div class="cap">${cap}</div></div>`
  return `<div class="leak${prot ? ' safe' : ''}"><div class="cap">${cap}</div><table><thead><tr>${r.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.rows.map(row => `<tr>${row.map(v => `<td${r.isSecret(v) ? ' class="secret" title="secret value"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}
$('labRun').onclick = async () => {
  const u = $('labUser').value, p = $('labPass').value
  $('labRun').disabled = true
  const r = await labTest(u, p, labProtected).finally(() => { $('labRun').disabled = false })
  previewLab()
  const v = $('labVerdict'); v.hidden = false
  v.className = 'verdict ' + (!r.ok ? 'err' : r.stacked ? 'err' : r.granted ? 'ok' : 'no')
  v.innerHTML = `<strong>${!r.ok ? 'SQL ERROR' : r.stacked ? `${r.granted ? 'ACCESS GRANTED' : 'ACCESS DENIED'} · EXTRA STATEMENT RAN` : r.leaked ? 'ACCESS GRANTED · DATA LEAKED' : r.granted ? 'ACCESS GRANTED' : 'ACCESS DENIED'}</strong>
    ${r.ok ? '' : `<div class="rows">${esc(r.error)}</div>`}${leakTable(r, labProtected)}<p>${r.thai}</p>`
  gate.want = r.granted ? 1 : 0
  drawBoard(r); board.want = r.granted ? 1 : .55
  labLights.sec.color.set(!r.ok ? '#ffb347' : (r.granted && r.injected) || r.stacked ? '#ff5a3c' : r.granted ? '#ffc27a' : '#5fd6b8')
  labLights.sec.intensity = 9
  drawHolo(holo[labProtected ? 1 : 0], labProtected ? 'SELECT id, username, role FROM accounts WHERE username = ? AND password = ?   bound: ' + JSON.stringify([u, p]) : r.sql, !r.ok ? 'ERROR' : r.granted ? 'GATE OPEN' : 'GATE SHUT')
}
$('labReset').onclick = async () => { await lab.reset(); gate.want = 0; board.want = 0; drawBoard(null); labLights.sec.intensity = 0; $('labVerdict').hidden = true; holo.forEach(h => drawHolo(h, '—')); $('labUser').value = 'warden'; $('labPass').value = ''; previewLab() }
$('labExit').onclick = exitLab
async function enterLab() {
  if (labMode) return
  labMode = true; clearViz(); hideInspector(); interrupt()
  for (const b of catButtons) b.setAttribute('aria-pressed', b.dataset.id === 'lab')
  const tower = ENT.buildings.get(2)
  const slitP = tower?.slitView ? tower.slitView.getWorldPosition(new THREE.Vector3()) : HERO.pos.clone().lerp(HERO.target, .6)
  const tc = tower?.anchor ? tower.anchor.getWorldPosition(new THREE.Vector3()).setY(slitP.y - .2) : HERO.target.clone()
  STATE.hl.set(2, 'on')
  flyTo(slitP, tc, INSTANT ? 0 : 2.4)
  await wait(INSTANT ? 0 : 2300)
  $('veil').classList.add('on'); await wait(INSTANT ? 0 : 900)
  document.body.classList.add('lab-mode'); chamber.visible = true
  const C = chamber.position
  // on wide screens the terminal sits on the right: aim right of the gate so the records board stays visible
  const sx = innerWidth > 860 ? 1.1 : 0
  camera.position.set(C.x + .5 + sx, C.y + 1.8, C.z + 3.5); controls.target.set(C.x + sx, C.y + 1.7, C.z - 1.6)
  Object.assign(controls, { minDistance: 1.5, maxDistance: 5.6, maxPolarAngle: Math.PI * .62 })
  labLights.sec.position.set(C.x, C.y + 2.6, C.z - 2.9)
  labLights.moon.position.set(C.x - 2.4, C.y + 3.8, C.z + 3.4); labLights.moon.target.position.set(C.x + .4, C.y, C.z - .6); labLights.moon.intensity = 40
  scene.fog.density = .03
  $('lab').hidden = false; previewLab()
  $('veil').classList.remove('on')
}
async function exitLab() {
  if (!labMode) return
  $('veil').classList.add('on'); await wait(INSTANT ? 0 : 900)
  chamber.visible = false; $('lab').hidden = true; document.body.classList.remove('lab-mode')
  labLights.moon.intensity = labLights.sec.intensity = labLights.warmA.intensity = labLights.warmB.intensity = 0
  Object.assign(controls, { minDistance: 6, maxDistance: 95, maxPolarAngle: Math.PI * .62 }); scene.fog.density = .0105
  const tower = ENT.buildings.get(2)
  const slitP = tower?.slitView ? tower.slitView.getWorldPosition(new THREE.Vector3()) : HERO.pos.clone()
  const tc = tower?.anchor ? tower.anchor.getWorldPosition(new THREE.Vector3()).setY(slitP.y) : HERO.target.clone()
  camera.position.copy(slitP); controls.target.copy(tc)
  labMode = false; STATE.hl.delete(2)
  $('veil').classList.remove('on')
  flyTo(HERO.pos, HERO.target, 2.8)
  chooseCat(currentCat.id, { focus: false })
}
const wait = ms => new Promise(r => setTimeout(r, ms))

/* =====================================================================
   25. BOOT · SELF TEST
   ===================================================================== */
setStatus('Loading SQLite (WebAssembly)…')
openDb(30000).then(async r => {
  applySnapshot(r.snapshot, { animate: false }); sqlReady = true; setStatus('')
  if (r.source === 'seed-fallback') setStatus(`Could not open ${DB_FILE} (${esc(r.error)}) — showing the seed data; the file will not be changed.`, true)
  if (SELFTEST) {
    // sql/01_seed_data.sql must describe the same rows the 3D world was built from
    const sameRows = (t, cols) => JSON.stringify(SNAP[t].map(r => cols.map(c => r[c]))) === JSON.stringify(WORLD[t].map(r => cols.map(c => r[c] ?? null)))
    const seedMatchesWorld = sameRows('islands', ['id', 'name', 'altitude', 'district']) && sameRows('buildings', ['id', 'island_id', 'name', 'type', 'roof_color', 'occupied']) && sameRows('residents', ['id', 'building_id', 'name', 'occupation', 'age']) && sameRows('lanterns', ['id', 'building_id', 'island_id', 'brightness', 'active', 'color']) && sameRows('routes', ['id', 'from_island_id', 'to_island_id', 'route_type'])
    const out = { seedMatchesWorld, world: { buildings: ENT.buildings.size, islands: ENT.islands.size, lanterns: ENT.lanterns.size, routes: ENT.routes.size, windows: winBatches.reduce((a, b) => a + b.items.length, 0) } }
    for (const c of CATS.filter(c => !c.lab)) { chooseCat(c.id, { focus: false }); out[c.id] = await runSQL(c.sql) }
    out.lantern2AfterDeleteGone = !SNAP.lanterns.some(l => l.id === 2)
    out.join_lanterns = await runSQL('SELECT lanterns.id, buildings.name FROM lanterns LEFT JOIN buildings ON lanterns.building_id = buildings.id;')
    out.join_islands_left = await runSQL('SELECT islands.name AS island, buildings.name AS building FROM islands LEFT JOIN buildings ON buildings.island_id = islands.id;')
    out.join_residents = await runSQL('SELECT residents.name, buildings.name FROM residents JOIN buildings ON residents.building_id = buildings.id;')
    out.where_lanterns = await runSQL('SELECT * FROM lanterns WHERE brightness > 0.7;')
    out.unsupported = await runSQL('SELECT COUNT(*) FROM residents;')
    out.fk_error = await runSQL('INSERT INTO lanterns (building_id, brightness, active) VALUES (99, 0.5, 1);')
    out.roof_update = await runSQL("UPDATE buildings SET roof_color = 'green' WHERE id = 7;")
    out.color_blue = await runSQL("UPDATE lanterns SET color = 'blue' WHERE id = 3;")
    out.color_blue_row = ENT.lanterns.get(3)?.row.color
    out.color_thai = await runSQL("UPDATE lanterns SET color = 'แดง' WHERE id = 4;")
    out.color_hex = await runSQL("UPDATE lanterns SET color = '#00e0ff' WHERE id = 6;")
    out.color_bad = await runSQL("UPDATE lanterns SET color = 'sparkly' WHERE id = 7;")
    out.color_parse = Object.fromEntries(['red', 'แดง', '#0f0', '#00e0ff', 'gold', 'sparkly', 'warm'].map(c => [c, lightColor(c)]))
    out.color_group = await runSQL('SELECT color, COUNT(*) FROM lanterns GROUP BY color;')
    out.color_where = await runSQL("SELECT * FROM lanterns WHERE color <> 'warm';")
    out.color_insert = await runSQL("INSERT INTO lanterns (building_id, brightness, active, color) VALUES (16, 0.9, 1, 'pink');")
    await wait(1100)
    out.color_lit = { l3: '#' + ENT.lanterns.get(3)?.col.getHexString(), l4: '#' + ENT.lanterns.get(4)?.col.getHexString(), l6: '#' + ENT.lanterns.get(6)?.col.getHexString(), l7: '#' + ENT.lanterns.get(7)?.col.getHexString() }
    out.delete_building = await runSQL('DELETE FROM buildings WHERE id = 8;')
    out.island_insert = await runSQL("INSERT INTO islands (name, altitude, district) VALUES ('Starfall Isle', 1210, 'Observatory');")
    const newId = Math.max(...SNAP.islands.map(i => i.id))
    out.island_raised = { id: newId, inScene: ENT.islands.has(newId), pickable: pickables.some(p => p.userData.pick?.table === 'islands' && p.userData.pick.id === newId), cameraTarget: (cine.t1 ?? controls.target).toArray().map(v => +v.toFixed(1)), islandAt: ENT.islands.get(newId)?.group.position.toArray().map(v => +v.toFixed(1)) }
    out.island_building = await runSQL("INSERT INTO buildings (island_id, name, type, roof_color) VALUES ((SELECT MAX(id) FROM islands), 'Star House', 'cottage', 'blue');")
    out.island_lantern = await runSQL("INSERT INTO lanterns (island_id, brightness, active, color) VALUES ((SELECT MAX(id) FROM islands), 0.9, 1, 'cyan');")
    const newB = Math.max(...SNAP.buildings.map(b => b.id)), entB = ENT.buildings.get(newB)
    out.island_children = { built: !!entB, onNewIsland: entB?.island === ENT.islands.get(newId)?.group, windows: entB?.windows.length, pickable: pickables.includes(entB?.proxy), roof: '#' + roofMats.get(newB)?.color.getHexString(), lanternOnIsland: [...ENT.lanterns.values()].some(L => L.row.island_id === newId) }
    out.building_castle = await runSQL("INSERT INTO buildings (island_id, name, type, roof_color) VALUES (1, 'Watch Tower', 'tower', 'green');")
    const castleB = ENT.buildings.get(Math.max(...SNAP.buildings.map(b => b.id)))
    out.building_castle_spot = castleB && { at: castleB.group.position.toArray().map(v => +v.toFixed(1)), windows: castleB.windows.length }
    out.building_lantern = await runSQL('INSERT INTO lanterns (building_id, brightness, active, color) VALUES ((SELECT MAX(id) FROM buildings), 0.9, 1, \'pink\');')
    out.building_lantern_on = [...ENT.lanterns.values()].some(L => L.row.building_id === castleB?.id && !L.dying)
    out.island_join = await runSQL('SELECT islands.name, buildings.name FROM islands JOIN buildings ON buildings.island_id = islands.id;')
    out.island_delete = await runSQL(`DELETE FROM islands WHERE id = ${newId};`)
    out.island_gone = { inScene: ENT.islands.has(newId), buildingGone: !ENT.buildings.has(newB), islandGroups: islandGroups.length }
    out.ghost8 = STATE.buildings.get(8)?.deleted
    out.labValid = await labTest('warden', 'moonlight-42', false)
    out.labInjectVuln = await labTest("' OR 1=1 --", 'anything', false)
    out.labInjectSafe = await labTest("' OR 1=1 --", 'anything', true)
    out.labWrong = await labTest('warden', 'nope', true)
    out.labUnion = await labTest("' UNION SELECT id, username, password FROM accounts --", 'x', false)
    out.labUnionSafe = await labTest("' UNION SELECT id, username, password FROM accounts --", 'x', true)
    out.labVault = await labTest("' UNION SELECT id, item, secret FROM vault --", 'x', false)
    await $('resetBtn').onclick()
    await wait(1100)
    out.afterReset = { lanterns: [...ENT.lanterns.values()].filter(L => !L.dying).length, ghost8: STATE.buildings.get(8)?.deleted, roof7: STATE.buildings.get(7)?.roof_color, color3: ENT.lanterns.get(3)?.row.color, col3: '#' + ENT.lanterns.get(3)?.col.getHexString(), color5: ENT.lanterns.get(5)?.row.color }
    openGuide('tables'); await wait(400); out.guideTables = $('guideBody').querySelectorAll('.gcard').length
    openGuide('buildings'); await wait(100); out.guideBuildings = $('guideBody').querySelectorAll('.gcard').length; closeGuide()
    const pre = $('selftest'); pre.textContent = JSON.stringify(out, (k, v) => k === 'thai' ? undefined : v, 1); pre.hidden = false
  }
}).catch(e => setStatus('Could not load SQLite: ' + esc(e.message) + ' — the castle remains explorable.', true))

camera.position.copy(HERO.pos); controls.target.copy(HERO.target)
if (!INSTANT && !REDUCED) startOpening()
requestAnimationFrame(frame)
setTimeout(() => $('loading').classList.add('done'), 350)
