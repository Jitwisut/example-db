import * as THREE from 'three'
import { roofHex } from './colors'
import type { TextureBundle } from './textures'

export interface MaterialBundle {
  plaster: THREE.MeshStandardMaterial
  plasterWarm: THREE.MeshStandardMaterial
  stone: THREE.MeshStandardMaterial
  stoneDark: THREE.MeshStandardMaterial
  wood: THREE.MeshStandardMaterial
  woodDark: THREE.MeshStandardMaterial
  iron: THREE.MeshStandardMaterial
  brass: THREE.MeshStandardMaterial
  grass: THREE.MeshStandardMaterial
  path: THREE.MeshStandardMaterial
  rock: THREE.MeshStandardMaterial
  root: THREE.MeshStandardMaterial
  flag: THREE.MeshStandardMaterial
  awning: THREE.MeshStandardMaterial
  flower: THREE.MeshStandardMaterial
  sakura: THREE.MeshStandardMaterial
  leaf: THREE.MeshStandardMaterial
  pine: THREE.MeshStandardMaterial
  door: THREE.MeshStandardMaterial
  shutter: THREE.MeshStandardMaterial
  sail: THREE.MeshStandardMaterial
  water: THREE.MeshPhysicalMaterial
  glass: THREE.MeshStandardMaterial
  stringBulb: THREE.MeshBasicMaterial
  wire: THREE.LineBasicMaterial
  windowMat: THREE.MeshBasicMaterial
  sharedSet: ReadonlySet<THREE.Material>
  createRoofMaterial: (color: string) => THREE.MeshPhysicalMaterial
  updateRoofMaterial: (mat: THREE.MeshPhysicalMaterial, color: string) => void
  releaseRoofMaterial: (mat: THREE.Material) => void
  updateDynamicMaterials: (elapsed: number) => void
  setSnowFactor: (amount: number) => void
  dispose: () => void
}

export function createMaterials(TEX: TextureBundle): MaterialBundle {
  const baseGrassColor = new THREE.Color('#a9c08a')
  const snowGrassColor = new THREE.Color('#dce7f5')
  const baseLeafColor = new THREE.Color('#4d6b3a')
  const snowLeafColor = new THREE.Color('#9ab4bf')
  const auroraRoofMats = new Set<THREE.MeshPhysicalMaterial>()
  const auroraColorA = new THREE.Color('#34e8b5')
  const auroraColorB = new THREE.Color('#7f5af0')

  const mat = {
    plaster: new THREE.MeshStandardMaterial({ map: TEX.plaster, color: '#f1ebe0', roughness: 0.93 }),
    plasterWarm: new THREE.MeshStandardMaterial({ map: TEX.plaster, color: '#e9dcc6', roughness: 0.93 }),
    stone: new THREE.MeshStandardMaterial({ map: TEX.stone, color: '#d2bea3', roughness: 0.86 }),
    stoneDark: new THREE.MeshStandardMaterial({ map: TEX.stone, color: '#9c8a74', roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ map: TEX.wood, color: '#a8724a', roughness: 0.74 }),
    woodDark: new THREE.MeshStandardMaterial({ map: TEX.wood, color: '#6a4630', roughness: 0.8 }),
    iron: new THREE.MeshStandardMaterial({ color: '#2b2c31', metalness: 0.75, roughness: 0.42 }),
    brass: new THREE.MeshStandardMaterial({ color: '#d8a956', metalness: 0.82, roughness: 0.28 }),
    grass: new THREE.MeshStandardMaterial({ map: TEX.grass, color: baseGrassColor.clone(), roughness: 0.96 }),
    path: new THREE.MeshStandardMaterial({ map: TEX.stone, color: '#b8a58c', roughness: 0.9 }),
    rock: new THREE.MeshStandardMaterial({ map: TEX.rock, vertexColors: true, roughness: 0.97 }),
    root: new THREE.MeshStandardMaterial({ color: '#3a2b20', roughness: 1 }),
    flag: new THREE.MeshStandardMaterial({ color: '#e7c04a', roughness: 0.78, side: THREE.DoubleSide }),
    awning: new THREE.MeshStandardMaterial({ map: TEX.awning, roughness: 0.85, side: THREE.DoubleSide }),
    flower: new THREE.MeshStandardMaterial({ color: '#c8576a', roughness: 0.8 }),
    sakura: new THREE.MeshStandardMaterial({ color: '#f3a6c4', roughness: 0.78 }),
    leaf: new THREE.MeshStandardMaterial({ color: baseLeafColor.clone(), roughness: 0.9 }),
    pine: new THREE.MeshStandardMaterial({ color: '#2e5241', roughness: 0.92 }),
    door: new THREE.MeshStandardMaterial({ map: TEX.wood, color: '#5b3a26', roughness: 0.78 }),
    shutter: new THREE.MeshStandardMaterial({ map: TEX.wood, color: '#5f7a6a', roughness: 0.8 }),
    sail: new THREE.MeshStandardMaterial({ color: '#efe6d5', roughness: 0.82, side: THREE.DoubleSide }),
    water: new THREE.MeshPhysicalMaterial({
      map: TEX.water,
      color: '#7cdfff',
      emissive: '#1e6e9c',
      emissiveIntensity: 0.45,
      roughness: 0.18,
      metalness: 0.05,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: '#ffcf8f',
      emissive: '#ffb066',
      emissiveIntensity: 2.4,
      roughness: 0.3,
    }),
    stringBulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.55, 0.72), toneMapped: false }),
    wire: new THREE.LineBasicMaterial({ color: '#1c1a18' }),
    windowMat: new THREE.MeshBasicMaterial({ map: TEX.window, toneMapped: false }),
  }

  const applyRoofStyle = (m: THREE.MeshPhysicalMaterial, color: string) => {
    const key = String(color ?? '').trim().toLowerCase()
    auroraRoofMats.delete(m)
    if (key === 'crystal') {
      m.color.set('#7be8ff')
      m.emissive.set('#1ea8e8')
      m.emissiveIntensity = 0.45
      m.roughness = 0.14
      m.metalness = 0.18
      m.clearcoat = 1.0
      m.clearcoatRoughness = 0.12
    } else if (key === 'aurora_roof') {
      m.color.set('#4ce8be')
      m.emissive.set('#30c2a8')
      m.emissiveIntensity = 0.52
      m.roughness = 0.24
      m.metalness = 0.22
      m.clearcoat = 0.85
      m.clearcoatRoughness = 0.2
      auroraRoofMats.add(m)
    } else {
      m.color.set(roofHex(color))
      m.emissive.set('#000000')
      m.emissiveIntensity = 0
      m.roughness = 0.52
      m.metalness = 0
      m.clearcoat = 0.3
      m.clearcoatRoughness = 0.45
    }
  }

  const sharedSet = new Set<THREE.Material>(Object.values(mat))

  return {
    ...mat,
    sharedSet,
    createRoofMaterial(color: string) {
      const m = new THREE.MeshPhysicalMaterial({
        map: TEX.roof,
        color: roofHex(color),
        roughness: 0.52,
        clearcoat: 0.3,
        clearcoatRoughness: 0.45,
      })
      applyRoofStyle(m, color)
      return m
    },
    updateRoofMaterial(m: THREE.MeshPhysicalMaterial, color: string) {
      applyRoofStyle(m, color)
    },
    releaseRoofMaterial(m: THREE.Material) {
      if (m instanceof THREE.MeshPhysicalMaterial) {
        auroraRoofMats.delete(m)
      }
    },
    updateDynamicMaterials(elapsed: number) {
      if (auroraRoofMats.size === 0) return
      const mix = 0.5 + 0.5 * Math.sin(elapsed * 0.85)
      for (const m of auroraRoofMats) {
        m.color.lerpColors(auroraColorA, auroraColorB, mix)
        m.emissive.lerpColors(auroraColorA, auroraColorB, 1 - mix)
      }
    },
    setSnowFactor(amount: number) {
      mat.grass.color.lerpColors(baseGrassColor, snowGrassColor, amount)
      mat.leaf.color.lerpColors(baseLeafColor, snowLeafColor, amount)
    },
    dispose() {
      auroraRoofMats.clear()
      Object.values(mat).forEach((m) => m.dispose())
    },
  }
}
