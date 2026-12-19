// Signed-distance-field modeling + Surface Nets mesher (pure JS, no three.js: also runs in workers).
// Builds smooth, single-piece organic meshes (characters, hands, food...) with
// baked ambient occlusion and optional skin weights.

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
    else if (p.t === 'box') {
      // per-axis extents (rotated boxes: the rotated plane gets the diagonal)
      let [hx, hy, hz] = p.h;
      if (p.rx) { const r = Math.hypot(hy, hz); hy = r; hz = r; }
      if (p.rz) { const r = Math.hypot(hx, hy); hx = r; hy = r; }
      const e = [hx, hy, hz];
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], p.c[i] - e[i]);
        max[i] = Math.max(max[i], p.c[i] + e[i]);
      }
    }
    else if (p.t === 'torus') grow(p.c, p.R + p.r);
  }
  for (let i = 0; i < 3; i++) { min[i] -= pad; max[i] += pad; }
  return { min, max };
}

// Spatially culled SDF: the volume is split into bricks and each brick keeps only the
// primitives that can affect values within `reach` of its surface. Exact wherever
// |d| <= reach (everything the mesher needs); further away it returns a safe bound.
function localSDF(prims, min, max, cell, reach) {
  const groups = [prims.filter((p) => !p.sub && !p.post), prims.filter((p) => p.sub), prims.filter((p) => p.post && !p.sub)];
  let kmax = 0;
  for (const p of prims) kmax = Math.max(kmax, p.k ?? (p.sub || p.post ? 0.01 : 0.03));
  const B = cell * 5;
  const o0 = min[0] - reach, o1 = min[1] - reach, o2 = min[2] - reach;
  const bx = Math.max(1, Math.ceil((max[0] - min[0] + 2 * reach) / B));
  const by = Math.max(1, Math.ceil((max[1] - min[1] + 2 * reach) / B));
  const bz = Math.max(1, Math.ceil((max[2] - min[2] + 2 * reach) / B));
  const R = (Math.sqrt(3) * B) / 2;
  const T = reach + kmax;
  const A = [], S2 = [], P = [], C = [];
  for (let k = 0; k < bz; k++) for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
    const cx = o0 + (i + 0.5) * B, cy = o1 + (j + 0.5) * B, cz = o2 + (k + 0.5) * B;
    const near = (p) => primDist(p, cx, cy, cz) - R * 1.15 <= T * 1.15 + 0.01;
    const a = groups[0].filter(near), s = groups[1].filter(near), q = groups[2].filter(near);
    A.push(a); S2.push(s); P.push(q); C.push(a.concat(q));
  }
  const brick = (x, y, z) => {
    let i = Math.floor((x - o0) / B), j = Math.floor((y - o1) / B), k = Math.floor((z - o2) / B);
    i = i < 0 ? 0 : i >= bx ? bx - 1 : i;
    j = j < 0 ? 0 : j >= by ? by - 1 : j;
    k = k < 0 ? 0 : k >= bz ? bz - 1 : k;
    return i + bx * (j + by * k);
  };
  const fn = (x, y, z) => {
    const b = brick(x, y, z);
    const a = A[b], s = S2[b], q = P[b];
    let d = 1e9;
    for (let i = 0; i < a.length; i++) { const p = a[i]; d = smin(d, primDist(p, x, y, z), p.k ?? 0.03); }
    for (let i = 0; i < s.length; i++) { const p = s[i]; d = smax(d, -primDist(p, x, y, z), p.k ?? 0.01); }
    for (let i = 0; i < q.length; i++) { const p = q[i]; d = smin(d, primDist(p, x, y, z), p.k ?? 0.01); }
    return d;
  };
  // non-subtractive primitives near a point (for colours and skin weights)
  const all = groups[0].concat(groups[2]);
  fn.near = (x, y, z) => { const c = C[brick(x, y, z)]; return c.length ? c : all; };
  return fn;
}

// Global detail factor (>1 = coarser, faster meshes; used on phones).
let DETAIL = 1;
export function setMeshDetail(f) { DETAIL = f; }
export function meshDetail() { return DETAIL; }

const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];

// Pure-data Surface Nets mesher: returns typed arrays (safe to run in a worker).
// opts: { cell, palette: {mat: [r,g,b]}, bones: {name: index}, ao, aoStep, colorNoise, paintMats, weightSoftness, detail }
export function meshArrays(prims, opts = {}) {
  const cell = (opts.cell ?? 0.02) * (opts.detail ?? DETAIL);
  const { min, max } = boundsOf(prims, cell * 3);
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const nxy = nx * ny;
  const aoStep = opts.aoStep ?? 0.035;
  const aoOn = opts.ao !== false;
  const sdf = localSDF(prims, min, max, cell, 4.5 * cell);
  const sdfAO = aoOn ? localSDF(prims, min, max, cell, 3 * aoStep + 2 * cell) : null;
  const x0 = min[0], y0 = min[1], z0 = min[2];

  // 1) field: exact on a stride-2 grid; in between only where the surface may pass
  const cnx = ((nx - 1) >> 1) + 2, cny = ((ny - 1) >> 1) + 2, cnz = ((nz - 1) >> 1) + 2, cnxy = cnx * cny;
  const coarse = new Float32Array(cnx * cny * cnz);
  for (let c = 0; c < cnz; c++) for (let b = 0; b < cny; b++) for (let a = 0; a < cnx; a++)
    coarse[a + cnx * b + cnxy * c] = sdf(x0 + 2 * a * cell, y0 + 2 * b * cell, z0 + 2 * c * cell);
  const field = new Float32Array(nx * ny * nz);
  const band = 1.5 * cell;
  const SQ = [0, 1, Math.SQRT2, Math.sqrt(3)];
  for (let k = 0; k < nz; k++) {
    const c0 = k >> 1, fk = k & 1;
    for (let j = 0; j < ny; j++) {
      const b0 = j >> 1, fj = j & 1;
      for (let i = 0; i < nx; i++) {
        const a0 = i >> 1, fi = i & 1;
        const q = i + nx * j + nxy * k;
        const base = a0 + cnx * b0 + cnxy * c0;
        const m = fi + fj + fk;
        if (m === 0) { field[q] = coarse[base]; continue; }
        // lower bound on |d| from the 2^m surrounding coarse samples (all same sign)
        const d0 = coarse[base];
        let lb = Math.abs(d0), same = true;
        for (let t = 1; t < 8; t++) {
          if (((t & 1) && !fi) || ((t & 2) && !fj) || ((t & 4) && !fk)) continue;
          const dv = coarse[base + (t & 1) + ((t & 2) ? cnx : 0) + ((t & 4) ? cnxy : 0)];
          if ((dv < 0) !== (d0 < 0)) { same = false; break; }
          const av = Math.abs(dv);
          if (av > lb) lb = av;
        }
        lb -= SQ[m] * cell;
        field[q] = same && lb > band ? (d0 < 0 ? -lb : lb) : sdf(x0 + i * cell, y0 + j * cell, z0 + k * cell);
      }
    }
  }

  // 2) one vertex per surface cell
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const OFF = CORNERS.map(([a, b, c]) => a + nx * b + nxy * c);
  const v = new Float32Array(8);
  const skip = 2.0 * cell;
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      let q = nx * j + nxy * k;
      for (let i = 0; i < nx - 1; i++, q++) {
        const f0 = field[q];
        if (f0 > skip || f0 < -skip) continue;
        let mask = 0;
        for (let c = 0; c < 8; c++) { const fv = field[q + OFF[c]]; v[c] = fv; if (fv < 0) mask |= 1 << c; }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (let e = 0; e < 24; e += 2) {
          const a = EDGES[e], b = EDGES[e + 1];
          const va = v[a], vb = v[b];
          if ((va < 0) === (vb < 0)) continue;
          const t = va / (va - vb);
          const ca = CORNERS[a], cb = CORNERS[b];
          sx += ca[0] + (cb[0] - ca[0]) * t;
          sy += ca[1] + (cb[1] - ca[1]) * t;
          sz += ca[2] + (cb[2] - ca[2]) * t;
          n++;
        }
        cellVert[q] = pos.length / 3;
        pos.push(x0 + (i + sx / n) * cell, y0 + (j + sy / n) * cell, z0 + (k + sz / n) * cell);
      }
    }
  }

  // 3) faces: a quad for every grid edge that crosses the surface
  const indices = [];
  const fskip = 1.3 * cell;
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      let q = 1 + nx * j + nxy * k;
      for (let i = 1; i < nx - 1; i++, q++) {
        const v0 = field[q];
        if (v0 > fskip || v0 < -fskip) continue;
        const in0 = v0 < 0;
        if (in0 !== (field[q + 1] < 0)) quad(indices, cellVert[q - nx - nxy], cellVert[q - nxy], cellVert[q], cellVert[q - nx], in0);
        if (in0 !== (field[q + nx] < 0)) quad(indices, cellVert[q - 1 - nxy], cellVert[q - 1], cellVert[q], cellVert[q - nxy], in0);
        if (in0 !== (field[q + nxy] < 0)) quad(indices, cellVert[q - 1 - nx], cellVert[q - nx], cellVert[q], cellVert[q - 1], in0);
      }
    }
  }

  // 4) project onto the surface, gradient normals
  const vcount = pos.length / 3;
  const P = new Float32Array(pos);
  const N = new Float32Array(vcount * 3);
  const e = cell * 0.5;
  for (let q = 0; q < vcount; q++) {
    const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
    const d = sdf(x, y, z);
    let gx = sdf(x + e, y, z) - sdf(x - e, y, z);
    let gy = sdf(x, y + e, z) - sdf(x, y - e, z);
    let gz = sdf(x, y, z + e) - sdf(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    P[q * 3] = x - gx * d; P[q * 3 + 1] = y - gy * d; P[q * 3 + 2] = z - gz * d;
    N[q * 3] = gx; N[q * 3 + 1] = gy; N[q * 3 + 2] = gz;
  }

  // 5) colours from the nearest primitive's material + baked AO
  const palette = opts.palette || {};
  const C = new Float32Array(vcount * 3);
  const PM = opts.paintMats ? new Float32Array(vcount) : null;
  for (let q = 0; q < vcount; q++) {
    const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
    let best = null, bd = 1e9;
    const list = sdf.near(x, y, z);
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const d = primDist(p, x, y, z) - (p.prio ?? 0);
      if (d < bd) { bd = d; best = p; }
    }
    let mat = best ? best.mat : 'default';
    if (typeof mat === 'function') mat = mat(x, y, z);
    else if (mat && mat.bands) {
      const m = mat;
      mat = m.base;
      for (const b of m.bands) if (y >= b[0] && y < b[1]) { mat = b[2]; break; }
    }
    const col = palette[mat] || [0.8, 0.8, 0.8];
    let ao = 1;
    if (aoOn) {
      const nx2 = N[q * 3], ny2 = N[q * 3 + 1], nz2 = N[q * 3 + 2];
      let occ = 0;
      for (let s = 1; s <= 3; s++) {
        const dist = s * aoStep;
        const d = sdfAO(x + nx2 * dist, y + ny2 * dist, z + nz2 * dist);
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
  const out = { position: P, normal: N, color: C, paint: PM, index: vcount > 65535 ? new Uint32Array(indices) : new Uint16Array(indices) };

  // 6) skin weights from nearby primitives' bones
  if (opts.bones) {
    const SI = new Uint16Array(vcount * 4);
    const SW = new Float32Array(vcount * 4);
    const soft = opts.weightSoftness ?? 0.03;
    for (let q = 0; q < vcount; q++) {
      const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
      const adds = sdf.near(x, y, z);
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
      const tot = list.reduce((sum, e2) => sum + e2[1], 0);
      for (let i = 0; i < 4; i++) {
        SI[q * 4 + i] = list[i] ? list[i][0] : 0;
        SW[q * 4 + i] = list[i] ? list[i][1] / tot : 0;
      }
    }
    out.skinIndex = SI;
    out.skinWeight = SW;
  }
  return out;
}

function quad(out, a, b, c, d, flip) {
  if (a < 0 || b < 0 || c < 0 || d < 0) return;
  if (flip) out.push(a, b, c, a, c, d);
  else out.push(a, c, b, a, d, c);
}

