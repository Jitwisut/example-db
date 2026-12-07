import * as THREE from 'three'
import type { DecorationRow } from '../../sql/types'
import { lightColor } from '../colors'
import { box, cone, cyl, marker, mesh, pebbleGeometry } from '../geometry'
import type { MaterialBundle } from '../materials'
import { mulberry32 } from '../noise'
import type { TextureBundle } from '../textures'

export interface DecorationBuildContext {
  mats: MaterialBundle
  TEX: TextureBundle
  registerAnimator: (fn: (dt: number, elapsed: number, wind: number) => void) => () => void
  isGhost?: boolean
}

export interface BuiltDecoration {
  group: THREE.Group
  cleanupAnimators: (() => void)[]
}

export function buildDecorationMesh(row: DecorationRow, ctx: DecorationBuildContext): BuiltDecoration {
  const { mats, TEX } = ctx
  const g = new THREE.Group()
  const cleanupAnimators: (() => void)[] = []
  const kind = String(row.kind ?? 'sakura_tree').trim().toLowerCase()
  const rnd = mulberry32(row.id * 97 + 13)
  const accentHex = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#ff8fd4'

  const addAnim = (fn: (dt: number, elapsed: number, wind: number) => void) => {
    if (!ctx.isGhost) cleanupAnimators.push(ctx.registerAnimator(fn))
  }

  if (kind === 'waterfall') {
    const waterHex = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#66dfff'
    // Upper spring pool + rocky rim
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 1.4 - Math.PI * 0.7
      const rock = mesh(pebbleGeometry(0.32 + rnd() * 0.16, i * 1.7 + 0.4), mats.stoneDark)
      rock.position.set(Math.sin(a) * 0.95, 0.18, Math.cos(a) * 0.65 - 0.55)
      rock.scale.set(1.2, 0.85, 1)
      g.add(rock)
    }
    const pool = mesh(new THREE.CircleGeometry(0.85, 48), mats.water, false, false)
    pool.rotation.x = -Math.PI / 2
    pool.position.set(0, 0.08, -0.35)
    g.add(pool)

    // Animated pouring waterfall curtain spilling past the island cliff edge (+Z forward)
    const fallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(waterHex) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.z += sin(uv.y * 8.0) * 0.06;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float flow = vUv.y * 5.0 + uTime * 2.8;
          float streak = 0.55 + 0.45 * sin(vUv.x * 22.0 + sin(flow) * 1.5) * cos(flow * 2.2);
          float foam = smoothstep(0.75, 1.0, streak) + smoothstep(0.85, 1.0, vUv.y) * 0.65;
          float fade = smoothstep(0.0, 0.22, vUv.y) * smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
          vec3 col = mix(uColor, vec3(1.0), clamp(foam * 0.65, 0.0, 1.0));
          gl_FragColor = vec4(col * 1.25, fade * 0.85);
        }
      `,
    })
    const curvePts = [
      new THREE.Vector3(0, 0.08, 0.15),
      new THREE.Vector3(0, -0.45, 0.65),
      new THREE.Vector3(0, -2.5, 0.92),
      new THREE.Vector3(0, -6.5, 1.05),
    ]
    const fallGeo = new THREE.PlaneGeometry(1.15, 6.8, 8, 22)
    const posAttr = fallGeo.attributes.position
    const curve = new THREE.CatmullRomCurve3(curvePts)
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i)
      const t = 1 - (posAttr.getY(i) + 3.4) / 6.8
      const pt = curve.getPoint(Math.max(0, Math.min(1, t)))
      const widen = 1 + t * 0.35
      posAttr.setXYZ(i, vx * widen, pt.y, pt.z)
    }
    fallGeo.computeVertexNormals()
    const curtain = new THREE.Mesh(fallGeo, fallMat)
    g.add(curtain)

    // Mist sprite at bottom & lip
    const mist = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.cloud,
        color: '#d8f4ff',
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      }),
    )
    mist.position.set(0, -5.8, 1.1)
    mist.scale.set(3.2, 1.8, 1)
    g.add(mist)

    addAnim((_dt, elapsed) => {
      fallMat.uniforms.uTime.value = elapsed
      mist.scale.set(3.0 + Math.sin(elapsed * 2) * 0.3, 1.6 + Math.cos(elapsed * 1.7) * 0.2, 1)
    })
    marker(g, 'anchor', 0, 1.2, 0)
  } else if (kind === 'sakura_tree') {
    const blossomColor = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#f4a8c8'
    const blossomMat = new THREE.MeshStandardMaterial({ color: blossomColor, roughness: 0.76 })
    // Twisted trunk + branches
    g.add(cyl(0.11, 0.18, 1.6, mats.woodDark, 0, 0.8, 0, 8))
    const br1 = cyl(0.06, 0.1, 0.95, mats.woodDark, 0.25, 1.65, 0.1, 6)
    br1.rotation.z = -0.45
    g.add(br1)
    const br2 = cyl(0.05, 0.09, 0.85, mats.woodDark, -0.22, 1.55, -0.12, 6)
    br2.rotation.z = 0.5
    g.add(br2)

    // Multi-cluster pink sakura clouds
    const puffs: [number, number, number, number][] = [
      [0, 2.25, 0, 0.88],
      [0.62, 1.95, 0.25, 0.65],
      [-0.58, 1.9, -0.18, 0.64],
      [0.15, 2.0, -0.52, 0.58],
      [-0.2, 2.08, 0.48, 0.56],
    ]
    for (const [x, y, z, r] of puffs) {
      const c = mesh(new THREE.IcosahedronGeometry(r, 5), blossomMat, !ctx.isGhost, true)
      c.position.set(x, y, z)
      c.scale.set(1.15, 0.78, 1.1)
      g.add(c)
    }

    // Drifting sakura petals
    if (!ctx.isGhost) {
      const n = 22
      const pos = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) pos.set([(rnd() - 0.5) * 2.2, 0.2 + rnd() * 2.3, (rnd() - 0.5) * 2.2], i * 3)
      const pg = new THREE.BufferGeometry()
      pg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      const petals = new THREE.Points(
        pg,
        new THREE.PointsMaterial({ color: blossomColor, size: 0.1, transparent: true, opacity: 0.85 }),
      )
      g.add(petals)
      addAnim((dt, elapsed, wind) => {
        const attr = pg.attributes.position as THREE.BufferAttribute
        for (let i = 0; i < n; i++) {
          let y = attr.getY(i) - dt * 0.45
          let x = attr.getX(i) + (Math.sin(elapsed * 2 + i) * 0.25 + 0.22 * wind) * dt
          if (y < 0.05) {
            y = 2.2 + (i % 3) * 0.18
            x = (rnd() - 0.5) * 1.6
          }
          attr.setXY(i, x, y)
        }
        attr.needsUpdate = true
      })
    }
    marker(g, 'anchor', 0, 3.0, 0)
  } else if (kind === 'glow_tree') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#32e6ff'
    const glowLeafMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.9,
      roughness: 0.4,
    })
    g.add(cyl(0.1, 0.17, 1.75, mats.stoneDark, 0, 0.88, 0, 8))
    const clusters: [number, number, number, number][] = [
      [0, 2.35, 0, 0.85],
      [0.55, 1.95, 0.2, 0.55],
      [-0.5, 2.0, -0.25, 0.58],
      [0.1, 1.9, -0.45, 0.5],
    ]
    for (const [x, y, z, r] of clusters) {
      const m = mesh(new THREE.IcosahedronGeometry(r, 5), glowLeafMat, !ctx.isGhost, false)
      m.position.set(x, y, z)
      g.add(m)
    }
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: col,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    halo.position.set(0, 2.2, 0)
    halo.scale.setScalar(3.4)
    g.add(halo)
    addAnim((_dt, elapsed) => {
      glowLeafMat.emissiveIntensity = 0.85 + Math.sin(elapsed * 2.1 + row.id) * 0.25
    })
    marker(g, 'anchor', 0, 3.1, 0)
  } else if (kind === 'crystal_cluster') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#a855ff'
    const crysMat = new THREE.MeshPhysicalMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 1.35,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.9,
    })
    // Mossy stone pedestal
    g.add(mesh(new THREE.CylinderGeometry(0.62, 0.78, 0.28, 40), mats.stoneDark, !ctx.isGhost, true))
    const floatGroup = new THREE.Group()
    floatGroup.position.y = 0.95
    const shards: [number, number, number, number, number, number][] = [
      [0, 0.35, 0, 0.22, 1.35, 0],
      [0.34, 0.05, 0.18, 0.15, 0.85, -0.3],
      [-0.32, 0.0, 0.12, 0.14, 0.78, 0.32],
      [0.08, -0.05, -0.34, 0.13, 0.72, 0.22],
    ]
    for (const [x, y, z, r, h, tilt] of shards) {
      const geo = new THREE.OctahedronGeometry(r, 0)
      geo.scale(1, h / (r * 2), 1)
      const s = mesh(geo, crysMat, false, false)
      s.position.set(x, y, z)
      s.rotation.z = tilt
      floatGroup.add(s)
    }
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: col,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    halo.scale.setScalar(2.6)
    floatGroup.add(halo)
    g.add(floatGroup)
    addAnim((dt, elapsed) => {
      floatGroup.rotation.y += dt * 0.55
      floatGroup.position.y = 0.95 + Math.sin(elapsed * 1.9 + row.id) * 0.14
    })
    marker(g, 'anchor', 0, 2.2, 0)
  } else if (kind === 'flower_garden') {
    // Low stone border + clear pond + blooming flower beds
    g.add(mesh(new THREE.TorusGeometry(0.95, 0.12, 14, 56), mats.stone, !ctx.isGhost, true).rotateX(Math.PI / 2))
    const pond = mesh(new THREE.CircleGeometry(0.88, 56), mats.water, false, false)
    pond.rotation.x = -Math.PI / 2
    pond.position.y = 0.07
    g.add(pond)
    // Lily pads & blossoms around edge
    const bloomHexes = [accentHex, '#ffd166', '#ff8fab', '#a8dadc']
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const r = 0.95 + (i % 2) * 0.18
      const fMat = new THREE.MeshStandardMaterial({ color: bloomHexes[i % bloomHexes.length], roughness: 0.7 })
      const fl = mesh(new THREE.IcosahedronGeometry(0.11, 3), fMat, false, false)
      fl.position.set(Math.cos(a) * r, 0.2, Math.sin(a) * r)
      g.add(fl)
    }
    marker(g, 'anchor', 0, 1.1, 0)
  } else if (kind === 'pine_tree') {
    g.add(cyl(0.08, 0.13, 0.9, mats.woodDark, 0, 0.45, 0, 7))
    g.add(cone(0.85, 1.35, mats.pine, 0, 1.25, 0, 9))
    g.add(cone(0.65, 1.15, mats.pine, 0, 1.95, 0, 9))
    g.add(cone(0.42, 0.9, mats.pine, 0, 2.55, 0, 9))
    marker(g, 'anchor', 0, 3.1, 0)
  } else if (kind === 'banner_pole') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#f2c27b'
    const flagMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.7, side: THREE.DoubleSide })
    g.add(cyl(0.08, 0.12, 0.25, mats.stone, 0, 0.12, 0, 8))
    g.add(cyl(0.04, 0.05, 3.4, mats.iron, 0, 1.7, 0, 8))
    const finial = mesh(new THREE.SphereGeometry(0.1, 24, 16), mats.brass, false, false)
    finial.position.set(0, 3.45, 0)
    g.add(finial)
    const bannerGeo = new THREE.PlaneGeometry(0.75, 1.65, 4, 10)
    bannerGeo.translate(0.42, -0.82, 0)
    const basePos = new Float32Array(bannerGeo.attributes.position.array)
    const cloth = mesh(bannerGeo, flagMat, !ctx.isGhost, false)
    cloth.position.set(0, 3.25, 0)
    g.add(cloth)
    g.add(box(0.85, 0.04, 0.04, mats.brass, 0.42, 3.26, 0))
    addAnim((_dt, elapsed, wind) => {
      const pos = bannerGeo.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const y = basePos[i * 3 + 1]
        const wave = Math.sin(y * 3.5 - elapsed * 3.6 * wind + row.id) * 0.12 * (-y / 1.65)
        pos.setZ(i, wave)
      }
      pos.needsUpdate = true
    })
    marker(g, 'anchor', 0, 3.6, 0)
  } else if (kind === 'torch_brazier') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#ff8c2e'
    g.add(cyl(0.32, 0.42, 0.25, mats.stone, 0, 0.12, 0, 8))
    g.add(cyl(0.08, 0.12, 1.0, mats.iron, 0, 0.65, 0, 8))
    g.add(cyl(0.36, 0.2, 0.28, mats.iron, 0, 1.2, 0, 10))
    const flameMat = new THREE.MeshBasicMaterial({ color: col, toneMapped: false })
    const flame = mesh(new THREE.ConeGeometry(0.22, 0.56, 24), flameMat, false, false)
    flame.position.y = 1.56
    g.add(flame)
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: col,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    halo.position.y = 1.58
    halo.scale.setScalar(1.9)
    g.add(halo)
    addAnim((_dt, elapsed) => {
      const f = 1 + Math.sin(elapsed * 12 + row.id) * 0.12 + Math.cos(elapsed * 19) * 0.07
      flame.scale.set(1, f, 1)
      halo.scale.setScalar(1.85 * f)
    })
    marker(g, 'anchor', 0, 2.0, 0)
  } else if (kind === 'arch_gate') {
    for (const s of [-1, 1]) {
      g.add(box(0.45, 2.2, 0.5, mats.stone, s * 1.05, 1.1, 0))
      g.add(box(0.56, 0.2, 0.6, mats.stoneDark, s * 1.05, 2.2, 0))
    }
    const arch = mesh(new THREE.TorusGeometry(1.05, 0.22, 16, 48, Math.PI), mats.stone, !ctx.isGhost, true)
    arch.position.y = 2.15
    g.add(arch)
    // Hanging warm lamp under keystone
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#ffb35c'
    const lamp = mesh(new THREE.SphereGeometry(0.14, 24, 16), new THREE.MeshBasicMaterial({ color: col, toneMapped: false }), false, false)
    lamp.position.y = 2.85
    g.add(lamp)
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: col,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    halo.position.y = 2.85
    halo.scale.setScalar(1.5)
    g.add(halo)
    marker(g, 'anchor', 0, 3.6, 0)
  } else if (kind === 'statue') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#ffd166'
    g.add(box(1.1, 0.3, 1.1, mats.stoneDark, 0, 0.15, 0))
    g.add(box(0.78, 0.9, 0.78, mats.stone, 0, 0.75, 0))
    g.add(cyl(0.24, 0.32, 1.1, mats.stone, 0, 1.75, 0, 10))
    const head = mesh(new THREE.IcosahedronGeometry(0.24, 4), mats.stone, !ctx.isGhost, true)
    head.position.set(0, 2.52, 0)
    g.add(head)
    // Stylized wings + glowing orb held aloft
    for (const s of [-1, 1]) {
      const wing = box(0.75, 0.45, 0.08, mats.brass, s * 0.48, 2.05, -0.18)
      wing.rotation.z = s * 0.35
      g.add(wing)
    }
    const orb = mesh(
      new THREE.OctahedronGeometry(0.2, 0),
      new THREE.MeshBasicMaterial({ color: col, toneMapped: false }),
      false,
      false,
    )
    orb.position.set(0, 3.1, 0)
    g.add(orb)
    addAnim((dt, elapsed) => {
      orb.rotation.y += dt * 1.4
      orb.position.y = 3.1 + Math.sin(elapsed * 2.3) * 0.08
    })
    marker(g, 'anchor', 0, 3.5, 0)
  } else if (kind === 'magic_fountain') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#5be4ff'
    // Round stone basin
    const basin = mesh(new THREE.CylinderGeometry(1.18, 1.28, 0.38, 56), mats.stone, !ctx.isGhost, true)
    basin.position.set(0, 0.19, 0)
    g.add(basin)
    const waterDisc = mesh(new THREE.CircleGeometry(1.04, 56), mats.water, false, false)
    waterDisc.rotation.x = -Math.PI / 2
    waterDisc.position.y = 0.39
    g.add(waterDisc)
    g.add(cyl(0.18, 0.26, 1.2, mats.stone, 0, 0.85, 0, 10))
    g.add(cyl(0.58, 0.25, 0.22, mats.stone, 0, 1.4, 0, 10))
    g.add(cyl(0.1, 0.14, 0.65, mats.stone, 0, 1.8, 0, 8))

    // Sparkling magic fountain droplets rising and arching outward
    if (!ctx.isGhost) {
      const n = 36
      const pos = new Float32Array(n * 3)
      const dirs = Array.from({ length: n }, (_, i) => ({
        a: (i / n) * Math.PI * 2 + rnd() * 0.3,
        phase: rnd(),
        r: 0.55 + rnd() * 0.42,
      }))
      const pg = new THREE.BufferGeometry()
      pg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      const spray = new THREE.Points(
        pg,
        new THREE.PointsMaterial({
          map: TEX.glow,
          color: col,
          size: 0.2,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      )
      g.add(spray)
      addAnim((dt) => {
        const attr = pg.attributes.position as THREE.BufferAttribute
        for (let i = 0; i < n; i++) {
          const d = dirs[i]
          d.phase = (d.phase + dt * 0.72) % 1
          const t = d.phase
          const r = t * d.r
          const y = 2.1 + 1.15 * Math.sin(t * Math.PI) - t * 1.7
          attr.setXYZ(i, Math.cos(d.a) * r, Math.max(0.4, y), Math.sin(d.a) * r)
        }
        attr.needsUpdate = true
      })
    }
    marker(g, 'anchor', 0, 2.8, 0)
  } else if (kind === 'bridge_arch') {
    const segs = 9
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1) - 0.5
      const y = 0.14 + Math.cos(t * Math.PI) * 0.58
      const plank = box(1.15, 0.1, 0.38, mats.wood, 0, y, t * 3.0)
      plank.rotation.x = Math.sin(t * Math.PI) * 0.42
      g.add(plank)
      if (i % 2 === 0) {
        for (const s of [-1, 1]) {
          g.add(cyl(0.04, 0.045, 0.65, mats.woodDark, s * 0.54, y + 0.32, t * 3.0, 6))
        }
      }
    }
    for (const s of [-1, 1]) {
      const railCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(s * 0.54, 0.75, -1.5),
        new THREE.Vector3(s * 0.54, 1.55, 0),
        new THREE.Vector3(s * 0.54, 0.75, 1.5),
      )
      g.add(mesh(new THREE.TubeGeometry(railCurve, 16, 0.04, 6), mats.wood, !ctx.isGhost, false))
    }
    marker(g, 'anchor', 0, 1.8, 0)
  } else if (kind === 'airship') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#b53a32'
    const hullMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.68 })
    const ship = new THREE.Group()
    // Dirigible balloon
    const envGeo = new THREE.SphereGeometry(0.95, 48, 28)
    envGeo.scale(1.0, 0.86, 2.15)
    ship.add(mesh(envGeo, hullMat, !ctx.isGhost, true))
    // Brass bands
    for (const z of [-0.75, 0, 0.75]) {
      const band = mesh(new THREE.TorusGeometry(z === 0 ? 0.94 : 0.82, 0.035, 10, 56), mats.brass, false, false)
      band.position.z = z
      ship.add(band)
    }
    // Tail fins
    ship.add(box(1.5, 0.06, 0.6, mats.sail, 0, 0, -1.75))
    ship.add(box(0.06, 1.25, 0.65, mats.sail, 0, 0.1, -1.75))
    // Gondola underneath
    ship.add(box(0.56, 0.42, 1.25, mats.wood, 0, -1.25, 0.05))
    // Glowing cabin lantern
    const cabinGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: '#ffbe6b',
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    cabinGlow.position.set(0, -1.22, 0.68)
    cabinGlow.scale.setScalar(1.3)
    ship.add(cabinGlow)
    // Spinning propeller
    const prop = new THREE.Group()
    prop.position.set(0, -1.2, -0.68)
    prop.add(box(0.65, 0.08, 0.03, mats.brass, 0, 0, 0))
    prop.add(box(0.08, 0.65, 0.03, mats.brass, 0, 0, 0))
    ship.add(prop)

    const orbitRadius = 11.5 + (row.id % 3) * 2.5
    if (ctx.isGhost) {
      ship.position.y = 2.0
      g.add(ship)
    } else {
      g.add(ship)
      addAnim((dt, elapsed, wind) => {
        const a = elapsed * 0.22 * Math.max(0.7, wind * 0.7) + row.id * 1.7
        ship.position.set(Math.cos(a) * orbitRadius, Math.sin(elapsed * 0.7 + row.id) * 0.55, Math.sin(a) * orbitRadius)
        ship.rotation.y = -a
        prop.rotation.z += dt * 16
      })
    }
    marker(g, 'anchor', 0, 2.2, 0)
  } else if (kind === 'hot_air_balloon') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#f2b84b'
    const balloon = new THREE.Group()
    const envMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.35,
      roughness: 0.65,
    })
    const env = mesh(new THREE.SphereGeometry(0.92, 44, 28), envMat, !ctx.isGhost, true)
    env.scale.set(1, 1.18, 1)
    env.position.y = 1.4
    balloon.add(env)
    balloon.add(cone(0.55, 0.65, envMat, 0, 0.35, 0, 14).rotateX(Math.PI))
    balloon.add(box(0.42, 0.35, 0.42, mats.wood, 0, -0.55, 0))
    const burner = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: '#ffb454',
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    burner.position.y = -0.05
    burner.scale.setScalar(1.1)
    balloon.add(burner)

    const orbitR = 5.5 + (row.id % 4) * 1.4
    g.add(balloon)
    if (!ctx.isGhost) {
      addAnim((_dt, elapsed) => {
        const a = elapsed * 0.14 + row.id * 2.1
        balloon.position.set(Math.cos(a) * orbitR, Math.sin(elapsed * 0.85 + row.id) * 0.85, Math.sin(a) * orbitR)
        envMat.emissiveIntensity = 0.28 + Math.sin(elapsed * 4.5 + row.id) * 0.14
      })
    }
    marker(g, 'anchor', 0, 2.6, 0)
  } else if (kind === 'birds') {
    const flock = new THREE.Group()
    const birdMat = new THREE.MeshBasicMaterial({ color: '#e6ecfa', side: THREE.DoubleSide })
    const birds: { grp: THREE.Group; lWing: THREE.Mesh; rWing: THREE.Mesh; offset: number; r: number; y: number }[] = []
    for (let i = 0; i < 6; i++) {
      const bGrp = new THREE.Group()
      const wingGeo = new THREE.PlaneGeometry(0.28, 0.12)
      wingGeo.translate(0.14, 0, 0)
      const lWing = new THREE.Mesh(wingGeo, birdMat)
      const rWing = new THREE.Mesh(wingGeo, birdMat)
      rWing.scale.x = -1
      bGrp.add(lWing, rWing)
      const offset = i * 0.55
      const r = 5.5 + (i % 3) * 1.6
      const y = (i % 3) * 0.65
      // Spread initial flock formation so ghosts & static thumbnails show distinct silhouettes
      const initR = ctx.isGhost ? 0.55 + (i % 3) * 0.45 : r * 0.25
      const initA = offset + row.id
      bGrp.position.set(Math.cos(initA) * initR, y, Math.sin(initA) * initR)
      bGrp.rotation.y = -initA
      const initFlap = Math.sin(offset * 4) * 0.35
      lWing.rotation.z = initFlap
      rWing.rotation.z = -initFlap
      flock.add(bGrp)
      birds.push({ grp: bGrp, lWing, rWing, offset, r, y })
    }
    g.add(flock)
    if (!ctx.isGhost) {
      addAnim((_dt, elapsed) => {
        for (const b of birds) {
          const a = elapsed * 0.52 + b.offset + row.id
          b.grp.position.set(Math.cos(a) * b.r, b.y + Math.sin(elapsed * 1.3 + b.offset) * 0.45, Math.sin(a) * b.r)
          b.grp.rotation.y = -a
          const flap = Math.sin(elapsed * 9.5 + b.offset * 4) * 0.55
          b.lWing.rotation.z = flap
          b.rWing.rotation.z = -flap
        }
      })
    }
    marker(g, 'anchor', 0, 1.5, 0)
  } else if (kind === 'sky_dragon') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#b66dff'
    const bodyMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.42,
      roughness: 0.35,
      metalness: 0.2,
    })
    const wingMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    })
    const dragon = new THREE.Group()

    // Sculpted horned head + glowing eyes
    const head = mesh(new THREE.ConeGeometry(0.32, 0.95, 24), bodyMat, !ctx.isGhost, false)
    head.rotation.x = Math.PI / 2
    head.position.set(0, 0.08, 1.35)
    dragon.add(head)
    for (const s of [-1, 1]) {
      const horn = cone(0.06, 0.55, mats.brass, s * 0.16, 0.3, 1.0, 6)
      horn.rotation.x = -0.65
      horn.rotation.z = -s * 0.25
      dragon.add(horn)
    }

    // Undulating spine segments
    const segs: THREE.Mesh[] = []
    for (let i = 0; i < 7; i++) {
      const r = Math.max(0.08, 0.34 - i * 0.038)
      const seg = mesh(new THREE.OctahedronGeometry(r, 1), bodyMat, !ctx.isGhost, false)
      seg.position.set(0, 0, 0.8 - i * 0.46)
      dragon.add(seg)
      segs.push(seg)
    }

    // Sweeping articulated wings
    const wingGeo = new THREE.BufferGeometry()
    wingGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0.45, 2.5, 0.35, 0.05, 1.65, -0.1, -1.1, 0, 0, -0.55], 3),
    )
    wingGeo.setIndex([0, 1, 2, 0, 2, 3])
    wingGeo.computeVertexNormals()
    const lWing = new THREE.Mesh(wingGeo, wingMat)
    const rWing = new THREE.Mesh(wingGeo, wingMat)
    rWing.scale.x = -1
    lWing.position.set(0.18, 0.1, 0.45)
    rWing.position.set(-0.18, 0.1, 0.45)
    dragon.add(lWing, rWing)

    const aura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: col,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    aura.scale.setScalar(3.4)
    aura.position.set(0, 0.1, 0.4)
    dragon.add(aura)

    const orbitR = 13.5 + (row.id % 3) * 2.2
    g.add(dragon)
    if (!ctx.isGhost) {
      addAnim((_dt, elapsed, wind) => {
        const a = elapsed * 0.34 * Math.max(0.85, wind * 0.65) + row.id * 1.9
        const dy = Math.sin(elapsed * 1.1 + row.id) * 1.35
        dragon.position.set(Math.cos(a) * orbitR, dy, Math.sin(a) * orbitR)
        dragon.rotation.y = -a
        dragon.rotation.z = Math.sin(elapsed * 0.8) * 0.18
        const flap = Math.sin(elapsed * 4.6 + row.id) * 0.62
        lWing.rotation.z = flap
        rWing.rotation.z = -flap
        segs.forEach((s, idx) => {
          s.position.y = Math.sin(elapsed * 4.6 - idx * 0.65) * 0.14
        })
      })
    }
    marker(g, 'anchor', 0, 2.2, 0)
  } else if (kind === 'sky_beacon') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#ffd870'
    g.add(cyl(0.82, 1.05, 0.55, mats.stoneDark, 0, 0.28, 0, 8))
    g.add(cyl(0.55, 0.78, 3.6, mats.stone, 0, 2.35, 0, 8))
    g.add(cyl(0.75, 0.62, 0.28, mats.brass, 0, 4.28, 0, 12))
    // Four brass pillars framing spinning crystal prism
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2
      g.add(cyl(0.05, 0.05, 1.1, mats.brass, Math.cos(a) * 0.52, 4.95, Math.sin(a) * 0.52, 8))
    }
    g.add(cone(0.72, 0.85, mats.brass, 0, 5.9, 0, 12))

    const prism = mesh(
      new THREE.OctahedronGeometry(0.36, 0),
      new THREE.MeshBasicMaterial({ color: col, toneMapped: false }),
      false,
      false,
    )
    prism.position.y = 4.95
    g.add(prism)

    // Towering volumetric additive sky beam
    const beamMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.52, 26, 16, 1, true), beamMat)
    beam.position.y = 18.2
    g.add(beam)

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: col,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    halo.position.y = 4.95
    halo.scale.setScalar(3.2)
    g.add(halo)

    addAnim((dt, elapsed) => {
      prism.rotation.y += dt * 1.4
      prism.position.y = 4.95 + Math.sin(elapsed * 2.5) * 0.08
      beamMat.opacity = 0.18 + Math.sin(elapsed * 2.1 + row.id) * 0.06
    })
    marker(g, 'anchor', 0, 6.8, 0)
  } else if (kind === 'rune_ring') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#f2c27b'
    const ringMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    const outer = new THREE.Group()
    const inner = new THREE.Group()
    outer.add(new THREE.Mesh(new THREE.TorusGeometry(9.6, 0.055, 8, 72), ringMat).rotateX(Math.PI / 2))
    inner.add(new THREE.Mesh(new THREE.TorusGeometry(8.5, 0.035, 8, 64), ringMat).rotateX(Math.PI / 2))
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2
      const tick = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), ringMat)
      tick.position.set(Math.cos(a) * 9.6, 0, Math.sin(a) * 9.6)
      outer.add(tick)
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.22), ringMat)
      tick.position.set(Math.cos(a) * 8.5, 0, Math.sin(a) * 8.5)
      inner.add(tick)
    }
    outer.position.y = 1.6
    inner.position.y = 1.2
    g.add(outer, inner)
    addAnim((dt, elapsed) => {
      outer.rotation.y += dt * 0.22
      inner.rotation.y -= dt * 0.35
      outer.position.y = 1.6 + Math.sin(elapsed * 1.1) * 0.22
      inner.position.y = 1.2 + Math.cos(elapsed * 1.3) * 0.2
    })
    marker(g, 'anchor', 0, 2.4, 0)
  } else if (kind === 'floating_obelisk') {
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#7be8ff'
    g.add(box(1.1, 0.28, 1.1, mats.stoneDark, 0, 0.14, 0))
    const core = mesh(
      new THREE.OctahedronGeometry(0.26, 0),
      new THREE.MeshBasicMaterial({ color: col, toneMapped: false }),
      false,
      false,
    )
    core.position.y = 1.5
    g.add(core)

    const p1 = box(0.66, 0.9, 0.66, mats.stone, 0, 0.9, 0)
    const p2 = box(0.56, 0.85, 0.56, mats.stone, 0, 2.1, 0)
    const p3 = cone(0.42, 0.95, mats.stoneDark, 0, 3.25, 0, 4)
    p3.rotation.y = Math.PI / 4
    g.add(p1, p2, p3)

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: col,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    halo.position.y = 1.5
    halo.scale.setScalar(2.2)
    g.add(halo)

    addAnim((dt, elapsed) => {
      core.rotation.y += dt * 1.8
      p1.position.y = 0.9 + Math.sin(elapsed * 1.8 + row.id) * 0.08
      p2.position.y = 2.1 + Math.sin(elapsed * 1.8 + row.id + 1.0) * 0.12
      p3.position.y = 3.25 + Math.sin(elapsed * 1.8 + row.id + 2.0) * 0.15
      p2.rotation.y += dt * 0.25
    })
    marker(g, 'anchor', 0, 3.9, 0)
  } else if (kind === 'star_orrery') {
    const brassMat = new THREE.MeshStandardMaterial({ color: '#e6b85c', metalness: 0.72, roughness: 0.25 })
    const coreGlow = new THREE.MeshBasicMaterial({ color: accentHex || '#ffd978', toneMapped: false })
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 2), coreGlow)
    core.position.y = 2.6
    g.add(core)

    const rings: THREE.Mesh[] = []
    const radii = [1.15, 1.7, 2.25]
    radii.forEach((rad, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.045, 12, 56), brassMat)
      ring.position.y = 2.6
      ring.rotation.x = 0.55 + i * 0.48
      ring.rotation.z = i * 0.65
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.14 + i * 0.03, 14, 14), coreGlow)
      orb.position.set(rad, 0, 0)
      ring.add(orb)
      g.add(ring)
      rings.push(ring)
    })
    addAnim((dt, elapsed) => {
      core.rotation.y += dt * 0.9
      core.position.y = 2.6 + Math.sin(elapsed * 1.6) * 0.14
      rings.forEach((r, i) => {
        r.rotation.y += dt * (0.45 - i * 0.12) * (i % 2 === 0 ? 1 : -1)
        r.rotation.z += dt * 0.18
      })
    })
    marker(g, 'anchor', 0, 3.5, 0)
  } else if (kind === 'sky_phoenix') {
    const hasCustomColor = Boolean(row.color && row.color !== 'default')
    const primaryHex = hasCustomColor ? lightColor(row.color).hex : '#ff9436'
    const tipHex = hasCustomColor ? lightColor(row.color).hex : '#ffe57f'
    const haloHex = hasCustomColor ? primaryHex : '#ff8a3d'
    const pivot = new THREE.Group()
    const bodyMat = new THREE.MeshBasicMaterial({ color: primaryHex, toneMapped: false })
    const tipMat = new THREE.MeshBasicMaterial({ color: tipHex, toneMapped: false })
    const bird = new THREE.Group()

    const torso = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.35, 10), bodyMat)
    torso.rotation.x = Math.PI / 2
    bird.add(torso)

    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.45, 6), tipMat)
    crest.position.set(0, 0.22, 0.55)
    crest.rotation.x = 0.4
    bird.add(crest)

    const wingGeo = new THREE.BoxGeometry(1.55, 0.05, 0.52)
    const wingL = new THREE.Group()
    const wingLMesh = new THREE.Mesh(wingGeo, tipMat)
    wingLMesh.position.x = -0.82
    wingL.add(wingLMesh)
    const wingR = new THREE.Group()
    const wingRMesh = new THREE.Mesh(wingGeo, tipMat)
    wingRMesh.position.x = 0.82
    wingR.add(wingRMesh)
    bird.add(wingL, wingR)

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.6, 8), tipMat)
    tail.rotation.x = -Math.PI / 2
    tail.position.set(0, -0.05, -1.25)
    bird.add(tail)

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: haloHex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    halo.scale.setScalar(2.6)
    bird.add(halo)

    const orbitR = 7.4 + (row.id % 3) * 1.1
    bird.position.set(orbitR, 0, 0)
    pivot.add(bird)
    g.add(pivot)

    addAnim((dt, elapsed) => {
      pivot.rotation.y += dt * 0.36
      const flap = Math.sin(elapsed * 5.2 + row.id) * 0.55
      wingL.rotation.z = flap
      wingR.rotation.z = -flap
      bird.position.y = Math.sin(elapsed * 1.9 + row.id) * 0.65
    })
    marker(g, 'anchor', 0, 2.5, 0)
  } else if (kind === 'astral_whale') {
    const hasCustomColor = Boolean(row.color && row.color !== 'default')
    const skinHex = hasCustomColor ? lightColor(row.color).hex : '#56c6f5'
    const bellyHex = hasCustomColor ? skinHex : '#b4f3ff'
    const auraHex = hasCustomColor ? skinHex : '#7be8ff'
    const pivot = new THREE.Group()
    const whale = new THREE.Group()
    const skinMat = new THREE.MeshStandardMaterial({
      color: skinHex,
      emissive: hasCustomColor ? skinHex : '#1e6896',
      emissiveIntensity: hasCustomColor ? 0.45 : 0.75,
      roughness: 0.35,
      metalness: 0.2,
    })
    const bellyMat = new THREE.MeshBasicMaterial({ color: bellyHex, toneMapped: false })

    const hull = new THREE.Mesh(new THREE.SphereGeometry(0.95, 22, 16), skinMat)
    hull.scale.set(0.85, 0.72, 2.35)
    whale.add(hull)

    const finL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.55), bellyMat)
    finL.position.set(-0.95, -0.1, 0.35)
    finL.rotation.y = 0.35
    const finR = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.55), bellyMat)
    finR.position.set(0.95, -0.1, 0.35)
    finR.rotation.y = -0.35
    whale.add(finL, finR)

    const fluke = new THREE.Group()
    fluke.position.set(0, 0, -2.1)
    const flukeMesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.09, 0.55), bellyMat)
    flukeMesh.position.z = -0.35
    fluke.add(flukeMesh)
    whale.add(fluke)

    const aura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: TEX.glow,
        color: auraHex,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    aura.scale.setScalar(4.4)
    whale.add(aura)

    const orbitR = 9.2 + (row.id % 3) * 1.4
    whale.position.set(orbitR, 0, 0)
    pivot.add(whale)
    g.add(pivot)

    addAnim((dt, elapsed) => {
      pivot.rotation.y -= dt * 0.16
      whale.position.y = Math.sin(elapsed * 0.9 + row.id) * 0.9
      fluke.rotation.x = Math.sin(elapsed * 2.4 + row.id) * 0.38
      finL.rotation.z = Math.sin(elapsed * 1.6 + row.id) * 0.18
      finR.rotation.z = -Math.sin(elapsed * 1.6 + row.id) * 0.18
    })
    marker(g, 'anchor', 0, 2.5, 0)
  } else {
    // fireflies (default fallback)
    const col = row.color && row.color !== 'default' ? lightColor(row.color).hex : '#ffd670'
    const n = 28
    const pos = new Float32Array(n * 3)
    const seeds = Array.from({ length: n }, () => ({
      a: rnd() * Math.PI * 2,
      r: 0.4 + rnd() * 2.1,
      y: 0.3 + rnd() * 1.8,
      sp: 0.4 + rnd() * 0.7,
    }))
    for (let i = 0; i < n; i++) {
      const s = seeds[i]
      pos[i * 3] = Math.cos(s.a) * s.r
      pos[i * 3 + 1] = s.y
      pos[i * 3 + 2] = Math.sin(s.a) * s.r
    }
    const pg = new THREE.BufferGeometry()
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const pts = new THREE.Points(
      pg,
      new THREE.PointsMaterial({
        map: TEX.glow,
        color: col,
        size: 0.24,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    g.add(pts)
    addAnim((_dt, elapsed) => {
      const attr = pg.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < n; i++) {
        const s = seeds[i]
        const a = s.a + elapsed * s.sp * 0.35
        attr.setXYZ(
          i,
          Math.cos(a) * s.r,
          s.y + Math.sin(elapsed * s.sp * 2.2 + i) * 0.28,
          Math.sin(a) * s.r,
        )
      }
      attr.needsUpdate = true
    })
    marker(g, 'anchor', 0, 1.4, 0)
  }

  return { group: g, cleanupAnimators }
}

/** Floating golden/silver/bronze crown bobbing above Top 3 Champion Castles */
export function buildChampionCrownMesh(rank: number, TEX: TextureBundle): THREE.Group {
  const g = new THREE.Group()
  const hex = rank === 1 ? '#ffd85c' : rank === 2 ? '#d6e4ff' : '#f0a668'
  const crownMat = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false })

  const band = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.11, 14, 64), crownMat)
  band.rotation.x = Math.PI / 2
  g.add(band)

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.68, 6), crownMat)
    spike.position.set(Math.cos(a) * 1.15, 0.36, Math.sin(a) * 1.15)
    g.add(spike)
  }

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: TEX.glow,
      color: hex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  halo.scale.setScalar(5.2)
  g.add(halo)
  return g
}
