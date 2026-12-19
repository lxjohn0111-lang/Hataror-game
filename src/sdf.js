// Signed-distance-field modeling + Surface Nets mesher.
// Builds smooth, single-piece organic meshes (characters, hands, food...) with
// baked ambient occlusion and optional skin weights.
import * as THREE from 'three';

// ---- primitive distance functions ------------------------------------------
export function sdSphere(x, y, z, c, r) {
  return Math.hypot(x - c[0], y - c[1], z - c[2]) - r;
}
// round cone / capsule between a (radius ra) and b (radius rb)
export function sdCapsule(x, y, z, a, b, ra, rb = ra) {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const pax = x - a[0], pay = y - a[1], paz = z - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  let h = (pax * bax + pay * bay + paz * baz) / l2;
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return Math.hypot(dx, dy, dz) - (ra + (rb - ra) * h);
}
export function sdEllipsoid(x, y, z, c, r) {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 === 0 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
}
export function sdRoundBox(x, y, z, c, h, r) {
  const qx = Math.abs(x - c[0]) - h[0] + r;
  const qy = Math.abs(y - c[1]) - h[1] + r;
  const qz = Math.abs(z - c[2]) - h[2] + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.hypot(ox, oy, oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}
export function sdTorusY(x, y, z, c, R, r) {
  const qx = Math.hypot(x - c[0], z - c[2]) - R;
  return Math.hypot(qx, y - c[1]) - r;
}
export function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
export function smax(a, b, k) {
  return -smin(-a, -b, k);
}

// A "shape" is a list of primitives:
// { t:'sphere'|'capsule'|'ellipsoid'|'box'|'torus', ...params, k (blend), sub (bool),
//   mat (string|fn(x,y,z)), bone (string) }
export function primDist(p, x, y, z) {
  switch (p.t) {
    case 'sphere': return sdSphere(x, y, z, p.c, p.r);
    case 'capsule': return sdCapsule(x, y, z, p.a, p.b, p.ra, p.rb ?? p.ra);
    case 'ellipsoid': return sdEllipsoid(x, y, z, p.c, p.r);
    case 'box': {
      if (p.rx) {
        // rotate the query point around the box centre (X axis)
        const cs = p._cx ?? (p._cx = Math.cos(p.rx)), sn = p._sx ?? (p._sx = Math.sin(p.rx));
        const dy = y - p.c[1], dz = z - p.c[2];
        y = p.c[1] + cs * dy + sn * dz;
        z = p.c[2] - sn * dy + cs * dz;
      }
      if (p.rz) {
        const cs = p._cz ?? (p._cz = Math.cos(p.rz)), sn = p._sz ?? (p._sz = Math.sin(p.rz));
        const dx = x - p.c[0], dy = y - p.c[1];
        x = p.c[0] + cs * dx + sn * dy;
        y = p.c[1] - sn * dx + cs * dy;
      }
      return sdRoundBox(x, y, z, p.c, p.h, p.r ?? 0.01);
    }
    case 'torus': return sdTorusY(x, y, z, p.c, p.R, p.r);
    default: return 1e9;
  }
}

// Order: union of normal primitives, then subtractions, then 'post' primitives
// (unions applied after the subtractions, e.g. seats inside a hollowed car).
export function shapeSDF(prims) {
  const adds = prims.filter((p) => !p.sub && !p.post);
  const subs = prims.filter((p) => p.sub);
  const posts = prims.filter((p) => p.post && !p.sub);
  return (x, y, z) => {
    let d = 1e9;
    for (let i = 0; i < adds.length; i++) {
      const p = adds[i];
      d = smin(d, primDist(p, x, y, z), p.k ?? 0.03);
    }
    for (let i = 0; i < subs.length; i++) {
      const p = subs[i];
      d = smax(d, -primDist(p, x, y, z), p.k ?? 0.01);
    }
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      d = smin(d, primDist(p, x, y, z), p.k ?? 0.01);
    }
    return d;
  };
}

function boundsOf(prims, pad) {
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  const grow = (c, r) => {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], c[i] - r);
      max[i] = Math.max(max[i], c[i] + r);
    }
  };
  for (const p of prims) {
    if (p.sub) continue;
    if (p.t === 'sphere') grow(p.c, p.r);
    else if (p.t === 'capsule') { grow(p.a, Math.max(p.ra, p.rb ?? p.ra)); grow(p.b, Math.max(p.ra, p.rb ?? p.ra)); }
    else if (p.t === 'ellipsoid') grow(p.c, Math.max(...p.r));
    else if (p.t === 'box') grow(p.c, Math.max(...p.h) * 1.5);
    else if (p.t === 'torus') grow(p.c, p.R + p.r);
  }
  for (let i = 0; i < 3; i++) { min[i] -= pad; max[i] += pad; }
  return { min, max };
}

/**
 * Mesh a primitive list.
 * opts: { cell, palette: {mat: [r,g,b]}, bones: {name: index}, ao: true, colorNoise }
 */
export function meshShape(prims, opts = {}) {
  const cell = opts.cell ?? 0.02;
  const sdf = shapeSDF(prims);
  const { min, max } = boundsOf(prims, cell * 3);
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const field = new Float32Array(nx * ny * nz);
  const idx = (i, j, k) => i + nx * (j + ny * k);
  // coarse pre-pass: skip exact evaluation far away from the surface
  const S = 4;
  const cnx = Math.ceil(nx / S) + 1, cny = Math.ceil(ny / S) + 1, cnz = Math.ceil(nz / S) + 1;
  const coarse = new Float32Array(cnx * cny * cnz);
  for (let k = 0; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++)
    coarse[i + cnx * (j + cny * k)] = sdf(min[0] + (i * S) * cell, min[1] + (j * S) * cell, min[2] + (k * S) * cell);
  const safe = S * cell * 1.0;
  for (let k = 0; k < nz; k++) {
    const z = min[2] + k * cell;
    const ck = Math.round(k / S);
    for (let j = 0; j < ny; j++) {
      const y = min[1] + j * cell;
      const cj = Math.round(j / S);
      for (let i = 0; i < nx; i++) {
        const dc = coarse[Math.round(i / S) + cnx * (cj + cny * ck)];
        field[idx(i, j, k)] = Math.abs(dc) > safe ? dc : sdf(min[0] + i * cell, y, z);
      }
    }
  }
  // vertices per cell
  const cellVert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cidx = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const cc = corners[c];
          v[c] = field[idx(i + cc[0], j + cc[1], k + cc[2])];
          if (v[c] < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (const [a, b] of edges) {
          const va = v[a], vb = v[b];
          if ((va < 0) === (vb < 0)) continue;
          const t = va / (va - vb);
          const ca = corners[a], cb = corners[b];
          sx += ca[0] + (cb[0] - ca[0]) * t;
          sy += ca[1] + (cb[1] - ca[1]) * t;
          sz += ca[2] + (cb[2] - ca[2]) * t;
          n++;
        }
        cellVert[cidx(i, j, k)] = pos.length / 3;
        pos.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell);
      }
    }
  }
  // faces
  const indices = [];
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const v0 = field[idx(i, j, k)];
        const in0 = v0 < 0;
        // x edge
        if (i < nx - 1) {
          const v1 = field[idx(i + 1, j, k)];
          if (in0 !== (v1 < 0)) {
            const a = cellVert[cidx(i, j - 1, k - 1)], b = cellVert[cidx(i, j, k - 1)];
            const c = cellVert[cidx(i, j, k)], d = cellVert[cidx(i, j - 1, k)];
            quad(indices, a, b, c, d, in0);
          }
        }
        if (j < ny - 1) {
          const v1 = field[idx(i, j + 1, k)];
          if (in0 !== (v1 < 0)) {
            const a = cellVert[cidx(i - 1, j, k - 1)], b = cellVert[cidx(i - 1, j, k)];
            const c = cellVert[cidx(i, j, k)], d = cellVert[cidx(i, j, k - 1)];
            quad(indices, a, b, c, d, in0);
          }
        }
        if (k < nz - 1) {
          const v1 = field[idx(i, j, k + 1)];
          if (in0 !== (v1 < 0)) {
            const a = cellVert[cidx(i - 1, j - 1, k)], b = cellVert[cidx(i, j - 1, k)];
            const c = cellVert[cidx(i, j, k)], d = cellVert[cidx(i - 1, j, k)];
            quad(indices, a, b, c, d, in0);
          }
        }
      }
    }
  }
  const vcount = pos.length / 3;
  const P = new Float32Array(pos);
  const N = new Float32Array(vcount * 3);
  const C = new Float32Array(vcount * 3);
  const e = cell * 0.5;
  // project onto surface + gradient normals
  for (let q = 0; q < vcount; q++) {
    let x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
    let gx = 0, gy = 0, gz = 1;
    for (let it = 0; it < 2; it++) {
      const d = sdf(x, y, z);
      gx = sdf(x + e, y, z) - sdf(x - e, y, z);
      gy = sdf(x, y + e, z) - sdf(x, y - e, z);
      gz = sdf(x, y, z + e) - sdf(x, y, z - e);
      const l = Math.hypot(gx, gy, gz) || 1;
      gx /= l; gy /= l; gz /= l;
      x -= gx * d; y -= gy * d; z -= gz * d;
    }
    P[q * 3] = x; P[q * 3 + 1] = y; P[q * 3 + 2] = z;
    N[q * 3] = gx; N[q * 3 + 1] = gy; N[q * 3 + 2] = gz;
  }
  // colors via nearest primitive material + baked AO
  const palette = opts.palette || {};
  const adds = prims.filter((p) => !p.sub);
  const aoOn = opts.ao !== false;
  const PM = opts.paintMats ? new Float32Array(vcount) : null;
  for (let q = 0; q < vcount; q++) {
    const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
    let best = null, bd = 1e9;
    for (const p of adds) {
      const d = primDist(p, x, y, z) - (p.prio ?? 0);
      if (d < bd) { bd = d; best = p; }
    }
    let mat = best ? best.mat : 'default';
    if (typeof mat === 'function') mat = mat(x, y, z);
    const col = palette[mat] || [0.8, 0.8, 0.8];
    let ao = 1;
    if (aoOn) {
      const nx2 = N[q * 3], ny2 = N[q * 3 + 1], nz2 = N[q * 3 + 2];
      let occ = 0;
      const step = opts.aoStep ?? 0.035;
      for (let s = 1; s <= 3; s++) {
        const dist = s * step;
        const d = sdf(x + nx2 * dist, y + ny2 * dist, z + nz2 * dist);
        occ += (dist - d) / dist / s;
      }
      ao = Math.max(0.35, 1 - occ * 0.55);
    }
    const nz3 = opts.colorNoise ? 1 + (Math.sin(x * 91 + y * 47) * Math.sin(z * 63 + y * 31)) * opts.colorNoise : 1;
    if (PM) PM[q] = opts.paintMats.includes(mat) ? 1 : 0;
    C[q * 3] = col[0] * ao * nz3;
    C[q * 3 + 1] = col[1] * ao * nz3;
    C[q * 3 + 2] = col[2] * ao * nz3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
  if (PM) geo.setAttribute('paint', new THREE.BufferAttribute(PM, 1));
  geo.setIndex(vcount > 65535 ? new THREE.Uint32BufferAttribute(indices, 1) : new THREE.Uint16BufferAttribute(indices, 1));

  if (opts.bones) {
    const SI = new Uint16Array(vcount * 4);
    const SW = new Float32Array(vcount * 4);
    const soft = opts.weightSoftness ?? 0.03;
    for (let q = 0; q < vcount; q++) {
      const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
      const ds = adds.map((p) => primDist(p, x, y, z));
      const dmin = Math.min(...ds);
      const acc = new Map();
      for (let i = 0; i < adds.length; i++) {
        const dd = ds[i] - dmin;
        if (dd > soft * 4) continue;
        const w = Math.exp(-dd / soft);
        const b = opts.bones[adds[i].bone ?? 'root'] ?? 0;
        acc.set(b, (acc.get(b) || 0) + w);
      }
      const list = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const tot = list.reduce((s, e2) => s + e2[1], 0);
      for (let i = 0; i < 4; i++) {
        SI[q * 4 + i] = list[i] ? list[i][0] : 0;
        SW[q * 4 + i] = list[i] ? list[i][1] / tot : 0;
      }
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  }
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

function quad(out, a, b, c, d, flip) {
  if (a < 0 || b < 0 || c < 0 || d < 0) return;
  if (flip) out.push(a, b, c, a, c, d);
  else out.push(a, c, b, a, d, c);
}

export const hex = (h) => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
