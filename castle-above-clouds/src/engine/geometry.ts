import * as THREE from 'three'

export const altY = (altitude: number): number => (altitude - 1200) * 0.38

export function mesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material | THREE.Material[],
  cast = true,
  receive = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = cast
  m.receiveShadow = receive
  return m
}

export function uvBox(geo: THREE.BoxGeometry, w: number, h: number, d: number, k = 0.9): THREE.BoxGeometry {
  const uv = geo.attributes.uv
  const dims = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ]
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v
      uv.setXY(i, uv.getX(i) * dims[f][0] * k, uv.getY(i) * dims[f][1] * k)
    }
  }
  return geo
}

export function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  cast = true,
): THREE.Mesh {
  const m = mesh(uvBox(new THREE.BoxGeometry(w, h, d), w, h, d), mat, cast)
  m.position.set(x, y, z)
  return m
}

export function cyl(
  rt: number,
  rb: number,
  h: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  seg = 22,
  cast = true,
): THREE.Mesh {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg)
  const uv = g.attributes.uv
  const k = Math.PI * 2 * Math.max(rt, rb) * 0.45
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * h * 0.45)
  const m = mesh(g, mat, cast)
  m.position.set(x, y, z)
  return m
}

export function cone(
  r: number,
  h: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  seg = 24,
): THREE.Mesh {
  const g = new THREE.ConeGeometry(r, h, seg, 1)
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 3.2, uv.getY(i) * h * 1.2)
  const m = mesh(g, mat)
  m.position.set(x, y, z)
  return m
}

export function marker(
  parent: THREE.Object3D,
  kind: string,
  x: number,
  y: number,
  z: number,
  data: Record<string, unknown> = {},
): THREE.Object3D {
  const o = new THREE.Object3D()
  o.position.set(x, y, z)
  o.userData[kind] = data
  parent.add(o)
  return o
}

export function win(
  parent: THREE.Object3D,
  b: number,
  x: number,
  y: number,
  z: number,
  ry: number,
  w = 0.32,
  h = 0.46,
): THREE.Object3D {
  const o = marker(parent, 'win', x, y, z, { b, w, h })
  o.rotation.y = ry
  return o
}

export function wallWindows(
  parent: THREE.Object3D,
  b: number,
  w: number,
  d: number,
  ys: number[],
  counts: [number, number, number, number],
  size: [number, number] = [0.32, 0.46],
) {
  const [nf, nb, nr, nl] = counts
  const put = (n: number, len: number, fn: (v: number) => void) => {
    for (let i = 0; i < n; i++) fn(((i + 1) / (n + 1)) * len - len / 2)
  }
  for (const y of ys) {
    put(nf, w, (x) => win(parent, b, x, y, d / 2 + 0.014, 0, ...size))
    put(nb, w, (x) => win(parent, b, x, y, -d / 2 - 0.014, Math.PI, ...size))
    put(nr, d, (z) => win(parent, b, w / 2 + 0.014, y, z, Math.PI / 2, ...size))
    put(nl, d, (z) => win(parent, b, -w / 2 - 0.014, y, z, -Math.PI / 2, ...size))
  }
}

export function ringWindows(
  parent: THREE.Object3D,
  b: number,
  r: number,
  ys: number[],
  n: number,
  a0 = 0,
  size: [number, number] = [0.26, 0.42],
) {
  ys.forEach((y, k) => {
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + (k % 2) * 0.5) / n) * Math.PI * 2
      win(parent, b, Math.sin(a) * (r + 0.014), y, Math.cos(a) * (r + 0.014), a, ...size)
    }
  })
}
