// Geometry helpers: world-space UVs, static batching, ribbons along curves.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export { RoundedBoxGeometry, mergeGeometries };

// Triplanar-style UVs from object-space positions (scale = texture repeats per meter)
export function worldUV(geo, scale = 1, offset = [0, 0]) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let u, v;
    if (ny >= nx && ny >= nz) { u = x; v = z; }
    else if (nx >= nz) { u = z; v = -y; }
    else { u = x; v = -y; }
    uv[i * 2] = u * scale + offset[0];
    uv[i * 2 + 1] = v * scale + offset[1];
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

export function rbox(w, h, d, r = 0.02, seg = 2) {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
}

// Collects geometries per material and merges them into few draw calls.
export class Batcher {
  constructor() { this.groups = new Map(); }
  add(geo, material, matrix, { castShadow = true, receiveShadow = true } = {}) {
    let g = geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (g.index) g = g.toNonIndexed();
    // normalize attribute sets
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const key = material.uuid + (castShadow ? 's' : '') + (receiveShadow ? 'r' : '') + (g.attributes.color ? 'c' : '');
    if (!this.groups.has(key)) this.groups.set(key, { material, geos: [], castShadow, receiveShadow });
    this.groups.get(key).geos.push(g);
  }
  addMesh(mesh, opts) {
    mesh.updateMatrixWorld(true);
    mesh.traverse((o) => {
      if (o.isMesh) this.add(o.geometry, o.material, o.matrixWorld, opts);
    });
  }
  build(parent) {
    for (const { material, geos, castShadow, receiveShadow } of this.groups.values()) {
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const m = new THREE.Mesh(merged, material);
      m.castShadow = castShadow;
      m.receiveShadow = receiveShadow;
      parent.add(m);
    }
    this.groups.clear();
  }
}

// Ribbon (road strip) along sampled points with width; returns geometry with uv.x across, uv.y along (meters*vScale)
export function ribbon(points, width, { vScale = 0.25, y = 0, heightAt = null, uOffset = 0 } = {}) {
  const pos = [], uv = [], idx = [];
  let dist = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)], next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x, dz = next.z - prev.z;
    const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l, nz = dx / l;
    if (i > 0) dist += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z);
    for (const s of [-1, 1]) {
      const x = p.x + nx * width * 0.5 * s, z = p.z + nz * width * 0.5 * s;
      const yy = (heightAt ? heightAt(x, z) : 0) + y;
      pos.push(x, yy, z);
      uv.push((s + 1) * 0.5 + uOffset, dist * vScale);
    }
    if (i > 0) {
      const a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Sagging cable between two points
export function cable(a, b, sag = 0.6, radius = 0.012, seg = 24) {
  const pts = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    pts.push(p);
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, radius, 4, false);
}

export function colorGeo(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}
