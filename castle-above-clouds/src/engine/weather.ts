import * as THREE from 'three'
import type { WeatherPreset } from '../sql/types'
import type { MaterialBundle } from './materials'
import { mulberry32 } from './noise'
import type { TextureBundle } from './textures'

export interface WeatherMeta {
  id: WeatherPreset
  label: string
  thaiLabel: string
  skyTop: string
  skyMid: string
  skyHorizon: string
  fogColor: string
  fogDensity: number
  keyColor: string
  keyIntensity: number
  hemiSky: string
  hemiGround: string
  hemiIntensity: number
  fillColor: string
  fillIntensity: number
  celestialPos: [number, number, number]
  celestialColor: string
  celestialHalo: string
  celestialScale: number
  cloudTint: string
  starOpacity: number
  auroraStrength: number
  rainOpacity: number
  snowOpacity: number
  snowGround: number
  windSpeed: number
  bloomStrength: number
  exposure: number
  eclipseStrength?: number
  lockedKey?: string
}

export const WEATHER_PRESETS: Record<WeatherPreset, WeatherMeta> = {
  moonlit: {
    id: 'moonlit',
    label: 'Moonlit',
    thaiLabel: 'คืนแสงจันทร์',
    skyTop: '#02040a',
    skyMid: '#060c1b',
    skyHorizon: '#111a31',
    fogColor: '#0e1528',
    fogDensity: 0.0102,
    keyColor: '#b8c6ff',
    keyIntensity: 2.1,
    hemiSky: '#3d4c7c',
    hemiGround: '#0c0d14',
    hemiIntensity: 0.65,
    fillColor: '#7d8cc4',
    fillIntensity: 0.85,
    celestialPos: [-0.44, 0.18, -0.88],
    celestialColor: '#f8f4ea',
    celestialHalo: '#8fa3d8',
    celestialScale: 1.0,
    cloudTint: '#7d8db6',
    starOpacity: 0.8,
    auroraStrength: 0,
    rainOpacity: 0,
    snowOpacity: 0,
    snowGround: 0,
    windSpeed: 1.0,
    bloomStrength: 0.62,
    exposure: 1.22,
  },
  dawn: {
    id: 'dawn',
    label: 'Golden Dawn',
    thaiLabel: 'รุ่งสางสีทอง',
    skyTop: '#1e2c52',
    skyMid: '#685b86',
    skyHorizon: '#f2a87c',
    fogColor: '#c9937e',
    fogDensity: 0.0082,
    keyColor: '#ffd2a1',
    keyIntensity: 2.65,
    hemiSky: '#f7c5a8',
    hemiGround: '#3e324a',
    hemiIntensity: 0.92,
    fillColor: '#98a6de',
    fillIntensity: 0.72,
    celestialPos: [0.55, 0.14, -0.82],
    celestialColor: '#ffe0a3',
    celestialHalo: '#ffae70',
    celestialScale: 1.25,
    cloudTint: '#e8baa8',
    starOpacity: 0.12,
    auroraStrength: 0,
    rainOpacity: 0,
    snowOpacity: 0,
    snowGround: 0,
    windSpeed: 0.85,
    bloomStrength: 0.48,
    exposure: 1.15,
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset Twilight',
    thaiLabel: 'ยามสนธยา',
    skyTop: '#151230',
    skyMid: '#592c54',
    skyHorizon: '#e86f4c',
    fogColor: '#663448',
    fogDensity: 0.0095,
    keyColor: '#ff9666',
    keyIntensity: 2.45,
    hemiSky: '#d46c72',
    hemiGround: '#1c1224',
    hemiIntensity: 0.78,
    fillColor: '#7862a8',
    fillIntensity: 0.68,
    celestialPos: [-0.62, 0.12, -0.77],
    celestialColor: '#ffab66',
    celestialHalo: '#ff6644',
    celestialScale: 1.35,
    cloudTint: '#b86c70',
    starOpacity: 0.35,
    auroraStrength: 0,
    rainOpacity: 0,
    snowOpacity: 0,
    snowGround: 0,
    windSpeed: 1.15,
    bloomStrength: 0.6,
    exposure: 1.18,
  },
  storm: {
    id: 'storm',
    label: 'Storm & Lightning',
    thaiLabel: 'พายุฝนฟ้าแลบ',
    skyTop: '#060910',
    skyMid: '#121926',
    skyHorizon: '#232e3f',
    fogColor: '#192230',
    fogDensity: 0.0138,
    keyColor: '#8aa4cc',
    keyIntensity: 1.35,
    hemiSky: '#3b4a64',
    hemiGround: '#090b10',
    hemiIntensity: 0.52,
    fillColor: '#5d6e8f',
    fillIntensity: 0.6,
    celestialPos: [-0.44, 0.18, -0.88],
    celestialColor: '#8d9bb8',
    celestialHalo: '#506080',
    celestialScale: 0.7,
    cloudTint: '#465268',
    starOpacity: 0.0,
    auroraStrength: 0,
    rainOpacity: 0.62,
    snowOpacity: 0,
    snowGround: 0,
    windSpeed: 2.75,
    bloomStrength: 0.7,
    exposure: 1.16,
  },
  aurora: {
    id: 'aurora',
    label: 'Aurora Borealis',
    thaiLabel: 'แสงเหนือ',
    skyTop: '#020612',
    skyMid: '#071b2a',
    skyHorizon: '#103546',
    fogColor: '#0c2130',
    fogDensity: 0.0098,
    keyColor: '#90f2dc',
    keyIntensity: 1.95,
    hemiSky: '#44b3a6',
    hemiGround: '#0a1220',
    hemiIntensity: 0.78,
    fillColor: '#8a6ef0',
    fillIntensity: 0.85,
    celestialPos: [-0.36, 0.25, -0.9],
    celestialColor: '#e2fff8',
    celestialHalo: '#52e6c8',
    celestialScale: 0.92,
    cloudTint: '#5995a8',
    starOpacity: 0.92,
    auroraStrength: 1.0,
    rainOpacity: 0,
    snowOpacity: 0.18,
    snowGround: 0.22,
    windSpeed: 1.25,
    bloomStrength: 0.74,
    exposure: 1.22,
  },
  snow: {
    id: 'snow',
    label: 'Snowy Clouds',
    thaiLabel: 'หิมะโปรยเหนือเมฆ',
    skyTop: '#16243d',
    skyMid: '#374d6e',
    skyHorizon: '#8ca3bf',
    fogColor: '#768ca8',
    fogDensity: 0.0112,
    keyColor: '#e0eeff',
    keyIntensity: 2.25,
    hemiSky: '#b4cde8',
    hemiGround: '#2f3d52',
    hemiIntensity: 0.95,
    fillColor: '#9ab4d9',
    fillIntensity: 0.85,
    celestialPos: [0.35, 0.28, -0.89],
    celestialColor: '#ffffff',
    celestialHalo: '#bdd8ff',
    celestialScale: 0.95,
    cloudTint: '#c6d6eb',
    starOpacity: 0.22,
    auroraStrength: 0.12,
    rainOpacity: 0,
    snowOpacity: 0.88,
    snowGround: 0.88,
    windSpeed: 1.3,
    bloomStrength: 0.52,
    exposure: 1.12,
  },
  eclipse: {
    id: 'eclipse',
    label: 'Solar Eclipse',
    thaiLabel: 'สุริยุปราคา ✨',
    skyTop: '#03020a',
    skyMid: '#18091a',
    skyHorizon: '#591c1e',
    fogColor: '#260d16',
    fogDensity: 0.0108,
    keyColor: '#ff9052',
    keyIntensity: 2.2,
    hemiSky: '#a84438',
    hemiGround: '#120810',
    hemiIntensity: 0.65,
    fillColor: '#7a3ec4',
    fillIntensity: 0.8,
    celestialPos: [-0.34, 0.24, -0.9],
    celestialColor: '#0c0810',
    celestialHalo: '#ff6428',
    celestialScale: 1.18,
    cloudTint: '#7a3b42',
    starOpacity: 0.9,
    auroraStrength: 0.15,
    rainOpacity: 0,
    snowOpacity: 0,
    snowGround: 0,
    windSpeed: 1.45,
    bloomStrength: 0.82,
    exposure: 1.24,
    eclipseStrength: 1.0,
    lockedKey: 'weather:eclipse',
  },
}

export const WEATHER_LIST: WeatherMeta[] = [
  WEATHER_PRESETS.moonlit,
  WEATHER_PRESETS.dawn,
  WEATHER_PRESETS.sunset,
  WEATHER_PRESETS.storm,
  WEATHER_PRESETS.aurora,
  WEATHER_PRESETS.snow,
  WEATHER_PRESETS.eclipse,
]

export class WeatherSystem {
  readonly sky: THREE.Mesh
  readonly moon: THREE.Mesh
  readonly moonHalo: THREE.Sprite
  private eclipseCorona: THREE.Mesh
  private eclipseCoronaMat: THREE.MeshBasicMaterial
  readonly keyLight: THREE.DirectionalLight
  readonly hemiLight: THREE.HemisphereLight
  readonly fillLight: THREE.DirectionalLight
  readonly lightningLight: THREE.DirectionalLight
  readonly fog: THREE.FogExp2
  readonly clouds: { sp: THREE.Sprite; speed: number; baseTint: THREE.Color }[] = []

  private stars: THREE.Points
  private starsMat: THREE.PointsMaterial
  private skyUniforms: {
    top: { value: THREE.Color }
    mid: { value: THREE.Color }
    horizon: { value: THREE.Color }
    moonDir: { value: THREE.Vector3 }
    auroraStrength: { value: number }
    uTime: { value: number }
  }
  private auroraMesh: THREE.Mesh
  private auroraMat: THREE.ShaderMaterial
  private rainPoints: THREE.Points
  private rainMat: THREE.PointsMaterial
  private snowPoints: THREE.Points
  private snowMat: THREE.PointsMaterial

  private target: WeatherMeta = WEATHER_PRESETS.moonlit
  private curSnowGround = 0
  private lightningTimer = 3.5
  private lightningFlash = 0
  public windSpeed = 1.0
  public currentPreset: WeatherPreset = 'moonlit'

  private tmpColor = new THREE.Color()
  private tmpCloudColor = new THREE.Color()
  private tmpVec = new THREE.Vector3()
  private focusCenter = new THREE.Vector3(0, 0, 0)

  constructor(
    private scene: THREE.Scene,
    private renderer: THREE.WebGLRenderer,
    private bloomPass: { strength: number },
    private mats: MaterialBundle,
    TEX: TextureBundle,
  ) {
    const p = WEATHER_PRESETS.moonlit
    this.fog = new THREE.FogExp2(p.fogColor, p.fogDensity)
    scene.fog = this.fog

    const moonDir = new THREE.Vector3(...p.celestialPos).normalize()
    this.skyUniforms = {
      top: { value: new THREE.Color(p.skyTop) },
      mid: { value: new THREE.Color(p.skyMid) },
      horizon: { value: new THREE.Color(p.skyHorizon) },
      moonDir: { value: moonDir },
      auroraStrength: { value: 0 },
      uTime: { value: 0 },
    }

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(620, 32, 18),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: this.skyUniforms,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 top;
          uniform vec3 mid;
          uniform vec3 horizon;
          uniform vec3 moonDir;
          uniform float auroraStrength;
          uniform float uTime;
          varying vec3 vDir;
          void main() {
            float h = vDir.y;
            vec3 c = mix(horizon, mid, smoothstep(-0.05, 0.24, h));
            c = mix(c, top, smoothstep(0.24, 0.85, h));
            float m = max(dot(normalize(vDir), normalize(moonDir)), 0.0);
            c += vec3(0.30, 0.34, 0.48) * pow(m, 38.0) * 0.45 + vec3(0.16, 0.19, 0.30) * pow(m, 6.0) * 0.22;
            if (auroraStrength > 0.01 && h > 0.02) {
              float wave = sin(vDir.x * 5.0 + uTime * 0.35) * cos(vDir.z * 3.8 - uTime * 0.22);
              float band = exp(-pow((h - 0.34 - wave * 0.14) * 5.2, 2.0));
              float shimmer = 0.55 + 0.45 * sin(vDir.x * 16.0 - uTime * 1.1 + vDir.z * 9.0);
              vec3 aurCol = mix(vec3(0.12, 0.92, 0.68), vec3(0.54, 0.32, 0.96), smoothstep(0.2, 0.58, h));
              c += aurCol * band * shimmer * auroraStrength * 0.55;
            }
            c = mix(c, horizon * 0.82, smoothstep(0.0, -0.5, h));
            gl_FragColor = vec4(c, 1.0);
          }
        `,
      }),
    )
    this.sky.renderOrder = -10
    scene.add(this.sky)

    // Stars
    const rndStars = mulberry32(9)
    const starCount = 480
    const starPos = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount; i++) {
      const th = rndStars() * Math.PI * 2
      const y = 0.06 + rndStars() * 0.94
      const r = Math.sqrt(1 - y * y)
      starPos.set([Math.cos(th) * r * 570, y * 570, Math.sin(th) * r * 570], i * 3)
    }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
    this.starsMat = new THREE.PointsMaterial({
      color: '#d4dcfa',
      size: 1.6,
      sizeAttenuation: false,
      transparent: true,
      opacity: p.starOpacity,
      fog: false,
      depthWrite: false,
    })
    this.stars = new THREE.Points(starGeo, this.starsMat)
    this.stars.renderOrder = -9
    this.sky.add(this.stars)

    // Aurora 3D silk ribbon arc
    this.auroraMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
      },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.z += sin(uv.x * 12.0 + uTime * 0.7) * 8.0;
          p.y += cos(uv.x * 7.0 - uTime * 0.45) * 4.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float edgeX = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
          float edgeY = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
          float streaks = 0.55 + 0.45 * sin(vUv.x * 38.0 + uTime * 1.4) * sin(vUv.x * 17.0 - uTime * 0.9);
          vec3 col = mix(vec3(0.14, 0.98, 0.72), vec3(0.58, 0.35, 1.0), vUv.y);
          float a = edgeX * edgeY * streaks * uOpacity * 0.65;
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * 1.35, a);
        }
      `,
    })
    this.auroraMesh = new THREE.Mesh(new THREE.PlaneGeometry(240, 48, 64, 8), this.auroraMat)
    this.auroraMesh.position.set(0, 82, -165)
    this.auroraMesh.rotation.y = 0.18
    this.auroraMesh.visible = false
    this.sky.add(this.auroraMesh)

    // Moon / Sun sphere + halo
    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(17, 42, 28),
      new THREE.MeshBasicMaterial({
        map: TEX.moon,
        color: new THREE.Color(1.12, 1.1, 1.02),
        fog: false,
        toneMapped: false,
      }),
    )
    this.moon.position.copy(moonDir).multiplyScalar(330)
    scene.add(this.moon)

    this.moonHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: p.celestialHalo,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.moonHalo.scale.setScalar(135)
    this.moonHalo.position.copy(this.moon.position)
    scene.add(this.moonHalo)

    // Glowing solar eclipse corona ring around celestial body
    this.eclipseCoronaMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 0.95, 0.38),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    this.eclipseCorona = new THREE.Mesh(new THREE.RingGeometry(19.5, 25.5, 64), this.eclipseCoronaMat)
    this.eclipseCorona.position.copy(this.moon.position)
    this.eclipseCorona.visible = false
    scene.add(this.eclipseCorona)

    // Lights
    this.keyLight = new THREE.DirectionalLight(p.keyColor, p.keyIntensity)
    this.keyLight.position.set(-24, 30, -36)
    this.keyLight.castShadow = true
    this.keyLight.shadow.mapSize.set(2048, 2048)
    Object.assign(this.keyLight.shadow.camera, {
      left: -24,
      right: 24,
      top: 24,
      bottom: -24,
      near: 8,
      far: 120,
    })
    this.keyLight.shadow.bias = -0.0004
    this.keyLight.shadow.normalBias = 0.03
    scene.add(this.keyLight, this.keyLight.target)

    this.hemiLight = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity)
    scene.add(this.hemiLight)

    this.fillLight = new THREE.DirectionalLight(p.fillColor, p.fillIntensity)
    this.fillLight.position.set(30, 16, 34)
    scene.add(this.fillLight)

    this.lightningLight = new THREE.DirectionalLight('#cce4ff', 0)
    this.lightningLight.position.set(16, 48, -22)
    scene.add(this.lightningLight)

    // Cloud sea
    const rndClouds = mulberry32(5)
    const addClouds = (
      n: number,
      rMin: number,
      rMax: number,
      yMin: number,
      yMax: number,
      sMin: number,
      sMax: number,
      oMin: number,
      oMax: number,
      shade: number,
    ) => {
      for (let i = 0; i < n; i++) {
        const a = rndClouds() * Math.PI * 2
        const r = rMin + rndClouds() * (rMax - rMin)
        const x = Math.cos(a) * r
        const z = Math.sin(a) * r
        const y = yMin + rndClouds() * (yMax - yMin)
        const tint = new THREE.Color(p.cloudTint).multiplyScalar(shade)
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: TEX.cloud,
            color: tint,
            transparent: true,
            opacity: oMin + rndClouds() * (oMax - oMin),
            depthWrite: false,
            fog: true,
          }),
        )
        const s = sMin + rndClouds() * (sMax - sMin)
        sp.scale.set(s, s * 0.52, 1)
        sp.position.set(x, y, z)
        sp.material.rotation = (rndClouds() - 0.5) * 0.3
        scene.add(sp)
        this.clouds.push({ sp, speed: 0.14 + rndClouds() * 0.22, baseTint: new THREE.Color(shade, shade, shade) })
      }
    }
    addClouds(42, 8, 72, -20, -10, 18, 34, 0.5, 0.78, 1.0)
    addClouds(24, 15, 50, -5, 4, 8, 16, 0.2, 0.38, 1.15)
    addClouds(16, 85, 150, -8, 14, 46, 80, 0.3, 0.5, 0.8)

    // Rain particle field (Storm)
    const rainCount = 900
    const rainPos = new Float32Array(rainCount * 3)
    const rndRain = mulberry32(404)
    for (let i = 0; i < rainCount; i++) {
      rainPos.set([(rndRain() - 0.5) * 76, -12 + rndRain() * 44, (rndRain() - 0.5) * 76], i * 3)
    }
    const rainGeo = new THREE.BufferGeometry()
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3))
    this.rainMat = new THREE.PointsMaterial({
      color: '#a9c7eb',
      size: 0.14,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    this.rainPoints = new THREE.Points(rainGeo, this.rainMat)
    this.rainPoints.visible = false
    scene.add(this.rainPoints)

    // Snow particle field (Snow / Aurora)
    const snowCount = 720
    const snowPos = new Float32Array(snowCount * 3)
    const rndSnow = mulberry32(505)
    for (let i = 0; i < snowCount; i++) {
      snowPos.set([(rndSnow() - 0.5) * 72, -10 + rndSnow() * 42, (rndSnow() - 0.5) * 72], i * 3)
    }
    const snowGeo = new THREE.BufferGeometry()
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3))
    this.snowMat = new THREE.PointsMaterial({
      map: TEX.glow,
      color: '#eef6ff',
      size: 0.32,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.snowPoints = new THREE.Points(snowGeo, this.snowMat)
    this.snowPoints.visible = false
    scene.add(this.snowPoints)
  }

  setPreset(preset: WeatherPreset, instant = false) {
    this.currentPreset = preset
    this.target = WEATHER_PRESETS[preset] ?? WEATHER_PRESETS.moonlit
    if (instant) {
      this.update(10, 0, true)
    }
  }

  setFocusCenter(x: number, y: number, z: number) {
    this.focusCenter.set(x, y, z)
    this.keyLight.target.position.copy(this.focusCenter)
    this.keyLight.target.updateMatrixWorld()
    this.rainPoints.position.set(x, y, z)
    this.snowPoints.position.set(x, y, z)
  }

  update(dt: number, elapsed: number, snap = false) {
    const k = snap ? 1 : Math.min(1, dt * 2.1)
    const t = this.target

    this.skyUniforms.uTime.value = elapsed
    this.skyUniforms.top.value.lerp(this.tmpColor.set(t.skyTop), k)
    this.skyUniforms.mid.value.lerp(this.tmpColor.set(t.skyMid), k)
    this.skyUniforms.horizon.value.lerp(this.tmpColor.set(t.skyHorizon), k)
    this.skyUniforms.auroraStrength.value += (t.auroraStrength - this.skyUniforms.auroraStrength.value) * k

    this.tmpVec.set(...t.celestialPos).normalize()
    this.skyUniforms.moonDir.value.lerp(this.tmpVec, k).normalize()
    this.moon.position.copy(this.skyUniforms.moonDir.value).multiplyScalar(330)
    this.moonHalo.position.copy(this.moon.position)
    this.eclipseCorona.position.copy(this.moon.position)
    this.eclipseCorona.lookAt(0, 0, 0)
    const targetEclipse = t.eclipseStrength ?? 0
    this.eclipseCoronaMat.opacity += (targetEclipse * 0.92 - this.eclipseCoronaMat.opacity) * k
    this.eclipseCorona.visible = this.eclipseCoronaMat.opacity > 0.02
    if (this.eclipseCorona.visible) {
      this.eclipseCorona.scale.setScalar(1.0 + Math.sin(elapsed * 2.2) * 0.03)
    }
    this.moon.scale.setScalar(
      this.moon.scale.x + (t.celestialScale - this.moon.scale.x) * k,
    )
    ;(this.moon.material as THREE.MeshBasicMaterial).color.lerp(this.tmpColor.set(t.celestialColor), k)
    this.moonHalo.material.color.lerp(this.tmpColor.set(t.celestialHalo), k)

    this.fog.color.lerp(this.tmpColor.set(t.fogColor), k)
    this.fog.density += (t.fogDensity - this.fog.density) * k

    this.keyLight.color.lerp(this.tmpColor.set(t.keyColor), k)
    this.keyLight.intensity += (t.keyIntensity - this.keyLight.intensity) * k
    this.keyLight.target.position.copy(this.focusCenter)
    this.keyLight.position.lerp(
      this.tmpVec.set(
        this.focusCenter.x + t.celestialPos[0] * 48,
        this.focusCenter.y + Math.max(18, t.celestialPos[1] * 85),
        this.focusCenter.z + t.celestialPos[2] * 48,
      ),
      k,
    )

    this.hemiLight.color.lerp(this.tmpColor.set(t.hemiSky), k)
    this.hemiLight.groundColor.lerp(this.tmpColor.set(t.hemiGround), k)
    this.hemiLight.intensity += (t.hemiIntensity - this.hemiLight.intensity) * k

    this.fillLight.color.lerp(this.tmpColor.set(t.fillColor), k)
    this.fillLight.intensity += (t.fillIntensity - this.fillLight.intensity) * k

    this.starsMat.opacity += (t.starOpacity - this.starsMat.opacity) * k

    this.auroraMat.uniforms.uTime.value = elapsed
    this.auroraMat.uniforms.uOpacity.value += (t.auroraStrength - this.auroraMat.uniforms.uOpacity.value) * k
    this.auroraMesh.visible = this.auroraMat.uniforms.uOpacity.value > 0.02

    this.windSpeed += (t.windSpeed - this.windSpeed) * k
    this.bloomPass.strength += (t.bloomStrength - this.bloomPass.strength) * k
    this.renderer.toneMappingExposure += (t.exposure - this.renderer.toneMappingExposure) * k

    // Snow frost tint on island grass & trees
    this.curSnowGround += (t.snowGround - this.curSnowGround) * k
    this.mats.setSnowFactor(this.curSnowGround)

    // Clouds drift + tint (reuse scratch Color to avoid 82 allocations per frame)
    const targetCloud = this.tmpColor.set(t.cloudTint)
    for (const c of this.clouds) {
      c.sp.position.x += c.speed * dt * 0.65 * this.windSpeed
      if (c.sp.position.x > 150) c.sp.position.x = -150
      this.tmpCloudColor.setRGB(
        targetCloud.r * c.baseTint.r,
        targetCloud.g * c.baseTint.g,
        targetCloud.b * c.baseTint.b,
      )
      c.sp.material.color.lerp(this.tmpCloudColor, k * 0.5)
    }

    // Rain animation + lightning flashes in storm mode
    this.rainMat.opacity += (t.rainOpacity - this.rainMat.opacity) * k
    this.rainPoints.visible = this.rainMat.opacity > 0.02
    if (this.rainPoints.visible) {
      const pos = this.rainPoints.geometry.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * 28
        let x = pos.getX(i) + dt * 6.5
        if (y < -12) y = 32
        if (x > 38) x = -38
        pos.setXY(i, x, y)
      }
      pos.needsUpdate = true
    }

    if (this.currentPreset === 'storm') {
      this.lightningTimer -= dt
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 4.2 + Math.random() * 2.5
        this.lightningTimer = 3.2 + Math.random() * 6.5
      }
    }
    if (this.lightningFlash > 0.01) {
      this.lightningFlash *= Math.pow(0.06, dt)
      this.lightningLight.intensity = this.lightningFlash
    } else {
      this.lightningLight.intensity = 0
    }

    // Snowflakes drift
    this.snowMat.opacity += (t.snowOpacity - this.snowMat.opacity) * k
    this.snowPoints.visible = this.snowMat.opacity > 0.02
    if (this.snowPoints.visible) {
      const pos = this.snowPoints.geometry.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * 2.4
        let x = pos.getX(i) + Math.sin(elapsed * 0.9 + i) * dt * 0.65 + dt * 0.45
        if (y < -10) y = 32
        if (x > 36) x = -36
        pos.setXY(i, x, y)
      }
      pos.needsUpdate = true
    }
  }

  syncCameraPosition(camPos: THREE.Vector3) {
    this.sky.position.copy(camPos)
  }

  dispose() {
    this.scene.remove(this.sky, this.moon, this.moonHalo, this.eclipseCorona, this.rainPoints, this.snowPoints)
    this.scene.remove(this.keyLight, this.keyLight.target, this.hemiLight, this.fillLight, this.lightningLight)
    this.sky.geometry.dispose()
    ;(this.sky.material as THREE.Material).dispose()
    this.stars.geometry.dispose()
    this.starsMat.dispose()
    this.auroraMesh.geometry.dispose()
    this.auroraMat.dispose()
    this.moon.geometry.dispose()
    ;(this.moon.material as THREE.Material).dispose()
    this.moonHalo.material.dispose()
    this.eclipseCorona.geometry.dispose()
    this.eclipseCoronaMat.dispose()
    for (const c of this.clouds) {
      this.scene.remove(c.sp)
      c.sp.material.dispose()
    }
    this.clouds.length = 0
    this.rainPoints.geometry.dispose()
    this.rainMat.dispose()
    this.snowPoints.geometry.dispose()
    this.snowMat.dispose()
    this.keyLight.shadow.map?.dispose()
  }
}
