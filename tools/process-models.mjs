// Turns the raw Tripo exports in tools/raw into the game's models in public/models.
//   node tools/process-models.mjs cars [name...]
//   node tools/process-models.mjs chars [name...]
// Cars are split into named parts (body, wheels, steering wheel, boot lid, glass) and get a
// paint mask so the game can repaint them; characters are turned to face +Z, scaled, and skinned to the game's skeleton.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { CARS, CHARS } from './models.config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(HERE, 'raw');
const OUT = path.join(HERE, '..', 'public', 'models');
const DBG = path.join(HERE, 'debug');
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// ---------------------------------------------------------------- input

async function readRaw(name) {
  const doc = await io.read(path.join(RAW, `${name}_raw.glb`));
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const get = (sem) => {
    const a = prim.getAttribute(sem), n = a.getCount(), k = a.getElementSize();
    const out = new Float32Array(n * k), e = [];
    for (let i = 0; i < n; i++) { a.getElement(i, e); for (let j = 0; j < k; j++) out[i * k + j] = e[j]; }
    return out;
  };
  const tex = doc.getRoot().listTextures()[0];
  const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    pos: get('POSITION'), nor: get('NORMAL'), uv: get('TEXCOORD_0'),
    index: Uint32Array.from(prim.getIndices().getArray()),
    img: { data, w: info.width, h: info.height },
  };
}

function place(m, rot, scale) {
  const c = Math.cos(rot), s = Math.sin(rot), { pos, nor } = m;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], z = pos[i + 2];
    pos[i] = (x * c + z * s) * scale; pos[i + 1] *= scale; pos[i + 2] = (-x * s + z * c) * scale;
    const nx = nor[i], nz = nor[i + 2];
    nor[i] = nx * c + nz * s; nor[i + 2] = -nx * s + nz * c;
  }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
  // keep x/z centred and the lowest point on the ground
  const off = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) pos[i + k] -= off[k];
  for (let k = 0; k < 3; k++) { lo[k] -= off[k]; hi[k] -= off[k]; }
  return { lo, hi, off };
}

// connected components of triangles, welding coincident vertices
function components(pos, index) {
  const n = pos.length / 3, key = new Map(), id = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
    if (!key.has(k)) key.set(k, key.size);
    id[i] = key.get(k);
  }
  const par = new Int32Array(key.size).map((_, i) => i);
  const f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < index.length; t += 3) {
    const a = f(id[index[t]]), b = f(id[index[t + 1]]), c = f(id[index[t + 2]]);
    par[b] = a; par[f(c)] = a;
  }
  const comp = new Int32Array(index.length / 3);
  for (let t = 0; t < comp.length; t++) comp[t] = f(id[index[t * 3]]);
  return comp;
}

// ---------------------------------------------------------------- colour helpers

function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, mx > 0 ? d / mx : 0, mx];
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// how strongly a colour reads as the lime green the cars were generated in
function greenness(r, g, b) {
  const [h, s, v] = hsv(r, g, b);
  const dh = h < 70 ? 70 - h : h > 140 ? h - 140 : 0;
  return (1 - smooth(0, 12, dh)) * smooth(0.25, 0.4, s) * smooth(0.1, 0.2, v);
}

function texel(img, u, v) {
  const x = Math.min(img.w - 1, Math.max(0, Math.floor(u * img.w)));
  const y = Math.min(img.h - 1, Math.max(0, Math.floor(v * img.h)));
  const o = (y * img.w + x) * 4;
  return [img.data[o] / 255, img.data[o + 1] / 255, img.data[o + 2] / 255];
}

// mark the texels covered by the given triangles (UV space), grown by `grow` pixels
function rasterUV(m, tris, w, h, grow = 2) {
  const mask = new Uint8Array(w * h);
  const { uv, index } = m;
  for (const t of tris) {
    const p = [0, 1, 2].map((k) => { const i = index[t * 3 + k]; return [uv[i * 2] * w, uv[i * 2 + 1] * h]; });
    const x0 = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0]) - 1)), x1 = Math.min(w - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0]) + 1));
    const y0 = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1]) - 1)), y1 = Math.min(h - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1]) + 1));
    const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
    if (Math.abs(area) < 1e-9) { mask[Math.floor(p[0][1]) * w + Math.floor(p[0][0])] = 1; continue; }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((p[1][0] - px) * (p[2][1] - py) - (p[2][0] - px) * (p[1][1] - py)) / area;
      const w1 = ((p[2][0] - px) * (p[0][1] - py) - (p[0][0] - px) * (p[2][1] - py)) / area;
      const w2 = 1 - w0 - w1, e = -0.02;
      if (w0 >= e && w1 >= e && w2 >= e) mask[y * w + x] = 1;
    }
  }
  for (let g = 0; g < grow; g++) {
    const src = mask.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const o = y * w + x;
      if (!src[o] && (src[o - 1] || src[o + 1] || src[o - w] || src[o + w])) mask[o] = 1;
    }
  }
  return mask;
}

// ---------------------------------------------------------------- ray casting (glass test)

function buildBVH(pos, index) {
  const T = index.length / 3, cen = new Float32Array(T * 3), box = new Float32Array(T * 6);
  for (let t = 0; t < T; t++) {
    for (let k = 0; k < 3; k++) { box[t * 6 + k] = 1e9; box[t * 6 + 3 + k] = -1e9; }
    for (let j = 0; j < 3; j++) {
      const i = index[t * 3 + j];
      for (let k = 0; k < 3; k++) {
        const v = pos[i * 3 + k];
        box[t * 6 + k] = Math.min(box[t * 6 + k], v); box[t * 6 + 3 + k] = Math.max(box[t * 6 + 3 + k], v);
        cen[t * 3 + k] += v / 3;
      }
    }
  }
  const order = new Uint32Array(T).map((_, i) => i), nodes = [];
  const build = (s, e) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = s; i < e; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], box[order[i] * 6 + k]); hi[k] = Math.max(hi[k], box[order[i] * 6 + 3 + k]); }
    const node = { lo, hi, s, e, a: null, b: null };
    nodes.push(node);
    if (e - s > 8) {
      const ax = [0, 1, 2].reduce((m, k) => (hi[k] - lo[k] > hi[m] - lo[m] ? k : m), 0);
      const sub = Array.from(order.subarray(s, e)).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax]);
      order.set(sub, s);
      const mid = (s + e) >> 1;
      node.a = build(s, mid); node.b = build(mid, e);
    }
    return node;
  };
  const root = build(0, T);
  const hitBox = (n, o, d) => {
    let t0 = 0, t1 = 1e9;
    for (let k = 0; k < 3; k++) {
      const inv = 1 / d[k];
      let a = (n.lo[k] - o[k]) * inv, b = (n.hi[k] - o[k]) * inv;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return false;
    }
    return true;
  };
  const hitTri = (t, o, d) => {
    const i0 = index[t * 3] * 3, i1 = index[t * 3 + 1] * 3, i2 = index[t * 3 + 2] * 3;
    const e1 = [pos[i1] - pos[i0], pos[i1 + 1] - pos[i0 + 1], pos[i1 + 2] - pos[i0 + 2]];
    const e2 = [pos[i2] - pos[i0], pos[i2 + 1] - pos[i0 + 1], pos[i2 + 2] - pos[i0 + 2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) return -1;
    const inv = 1 / det, s = [o[0] - pos[i0], o[1] - pos[i0 + 1], o[2] - pos[i0 + 2]];
    const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv;
    if (u < 0 || u > 1) return -1;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
    if (v < 0 || u + v > 1) return -1;
    return (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
  };
  // true if the ray from o along d meets any triangle (other than `skip`) further than minT
  return (o, d, minT, skip) => {
    const stack = [root];
    while (stack.length) {
      const n = stack.pop();
      if (!hitBox(n, o, d)) continue;
      if (n.a) { stack.push(n.a, n.b); continue; }
      for (let i = n.s; i < n.e; i++) {
        const t = order[i];
        if (t === skip) continue;
        if (hitTri(t, o, d) > minT) return true;
      }
    }
    return false;
  };
}

// ---------------------------------------------------------------- geometry helpers

const inBox = (b, x, y, z) => x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && z >= b[4] && z <= b[5];
function triVerts(m, t) { return [0, 1, 2].map((k) => { const i = m.index[t * 3 + k]; return [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]]; }); }
function triNormal(v) {
  const a = [v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]], b = [v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]];
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
const centroid = (v) => [0, 1, 2].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3);

// principal axes of a point set: returns centre and eigenvectors sorted by decreasing variance
function pca(points) {
  const c = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) c[k] += p[k] / points.length;
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of points) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += (p[i] - c[i]) * (p[j] - c[j]);
  // Jacobi eigen decomposition
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], A = C.map((r) => r.slice());
  for (let it = 0; it < 50; it++) {
    let p = 0, q = 1;
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (Math.abs(A[i][j]) > Math.abs(A[p][q])) { p = i; q = j; }
    if (Math.abs(A[p][q]) < 1e-12) break;
    const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < 3; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = cs * a - sn * b; A[k][q] = sn * a + cs * b; }
    for (let k = 0; k < 3; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = cs * a - sn * b; A[q][k] = sn * a + cs * b; }
    for (let k = 0; k < 3; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = cs * a - sn * b; V[k][q] = sn * a + cs * b; }
  }
  const ev = [0, 1, 2].map((i) => ({ val: A[i][i], vec: [V[0][i], V[1][i], V[2][i]] })).sort((a, b) => b.val - a.val);
  return { c, axes: ev.map((e) => e.vec), vals: ev.map((e) => e.val) };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const r3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);

// ---------------------------------------------------------------- output

async function webp(data, w, h, channels, quality, size) {
  let img = sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width: w, height: h, channels } });
  if (size && size !== w) img = img.resize(size, size, { kernel: 'lanczos3' });
  return img.webp({ quality, alphaQuality: 90, effort: 6, smartSubsample: true, exact: true }).toBuffer();
}

// parts: [{ name, tris: [{ t, mat }] }], mats: { name: Material }
function writeParts(doc, m, parts, mats, extras) {
  const buf = doc.createBuffer();
  const scene = doc.createScene('scene').setExtras(extras);
  for (const part of parts) {
    const mesh = doc.createMesh(part.name);
    for (const [matName, tris] of Object.entries(part.byMat)) {
      if (!tris.length) continue;
      const remap = new Map(), idx = [];
      for (const t of tris) for (let k = 0; k < 3; k++) {
        const i = m.index[t * 3 + k];
        if (!remap.has(i)) remap.set(i, remap.size);
        idx.push(remap.get(i));
      }
      const n = remap.size, P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2);
      for (const [i, j] of remap) {
        P.set(m.pos.subarray(i * 3, i * 3 + 3), j * 3); N.set(m.nor.subarray(i * 3, i * 3 + 3), j * 3); U.set(m.uv.subarray(i * 2, i * 2 + 2), j * 2);
      }
      const prim = doc.createPrimitive()
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(P).setBuffer(buf))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(N).setBuffer(buf))
        .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(U).setBuffer(buf))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(n > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx)).setBuffer(buf))
        .setMaterial(mats[matName]);
      if (m.skin) {
        const J = new Uint8Array(n * 4), W = new Float32Array(n * 4);
        for (const [i, j] of remap) { J.set(m.skin.joints.subarray(i * 4, i * 4 + 4), j * 4); W.set(m.skin.weights.subarray(i * 4, i * 4 + 4), j * 4); }
        prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(J).setBuffer(buf))
          .setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(W).setBuffer(buf));
      }
      mesh.addPrimitive(prim);
    }
    if (!mesh.listPrimitives().length) { mesh.dispose(); continue; }
    scene.addChild(doc.createNode(part.name).setMesh(mesh).setExtras(part.extras || {}));
  }
  doc.getRoot().setDefaultScene(scene);
}

async function save(doc, file) {
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }));
  const bin = await io.writeBinary(doc);
  fs.writeFileSync(file, bin);
  return bin.length;
}

// ---------------------------------------------------------------- cars

const BODY = 0, STEER = 5, LID = 6;

async function processCar(name) {
  const cfg = CARS[name];
  const m = await readRaw(name);
  const { lo, hi, off } = place(m, cfg.rot, cfg.scale);
  const T = m.index.length / 3;
  const part = new Int8Array(T), isGlass = new Uint8Array(T);
  const comp = components(m.pos, m.index);
  const compSize = new Map();
  for (let t = 0; t < T; t++) compSize.set(comp[t], (compSize.get(comp[t]) || 0) + 1);
  const V = (t) => triVerts(m, t);
  const log = { name, tris: T, bbox: [r3(lo), r3(hi)], recentred: r3(off) };

  // wheels: everything outboard of wheelX inside the tyre's cylinder, then refined to its real centre
  const wheels = [];
  cfg.axles.forEach((ax, ai) => [1, -1].forEach((side) => {
    let c = [ax.r, ax.z], r = ax.r;
    let sel = [];
    for (let pass = 0; pass < (ax.fixed ? 1 : 2); pass++) {
      sel = [];
      const rr = (r + 0.015) ** 2;
      for (let t = 0; t < T; t++) {
        if (part[t] !== BODY) continue;
        if (V(t).every(([x, y, z]) => x * side >= cfg.wheelX && (y - c[0]) ** 2 + (z - c[1]) ** 2 <= rr)) sel.push(t);
      }
      const ys = [], zs = [];
      for (const t of sel) for (const p of V(t)) { ys.push(p[1]); zs.push(p[2]); }
      if (ax.fixed) break;
      const zmin = Math.min(...zs), zmax = Math.max(...zs), ymax = Math.max(...ys);
      r = (zmax - zmin) / 2;
      c = [ymax - r, (zmin + zmax) / 2];
    }
    // take whole components that are mostly tyre/rim
    const cnt = new Map();
    for (const t of sel) cnt.set(comp[t], (cnt.get(comp[t]) || 0) + 1);
    const whole = new Set([...cnt].filter(([k, n]) => n > 0.5 * compSize.get(k)).map(([k]) => k));
    const k = wheels.length + 1;
    for (const t of sel) part[t] = k;
    for (let t = 0; t < T; t++) if (part[t] === BODY && whole.has(comp[t]) && V(t).every(([x, y, z]) => x * side > cfg.wheelX - 0.08 && Math.hypot(y - c[0], z - c[1]) < r + 0.03)) part[t] = k;
    const xs = [];
    for (let t = 0; t < T; t++) if (part[t] === k) for (const p of V(t)) xs.push(p[0]);
    const xc = (Math.min(...xs) + Math.max(...xs)) / 2;
    wheels.push({ p: r3([xc, c[0], c[1]]), r: Math.round(r * 1000) / 1000, front: ai === 0, side, tris: [...part].filter((q) => q === k).length });
  }));
  log.wheels = wheels;

  // steering wheel: components that sit inside the sphere around its rim, axis from PCA
  if (cfg.steer) {
    const { c, r } = cfg.steer;
    const near = (p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) <= r;
    const cnt = new Map();
    for (let t = 0; t < T; t++) if (part[t] === BODY && V(t).every(near)) cnt.set(comp[t], (cnt.get(comp[t]) || 0) + 1);
    const whole = new Set([...cnt].filter(([k, n]) => n >= 0.9 * compSize.get(k)).map(([k]) => k));
    let sel = [];
    for (let t = 0; t < T; t++) if (part[t] === BODY && whole.has(comp[t])) sel.push(t);
    let how = 'components';
    if (sel.length < 40) {
      how = 'sphere+slab';
      sel = [];
      for (let t = 0; t < T; t++) if (part[t] === BODY && V(t).every(near)) sel.push(t);
      const first = pca(sel.flatMap(V));
      const ax = first.axes[2];
      sel = sel.filter((t) => V(t).every((p) => Math.abs(dot([p[0] - first.c[0], p[1] - first.c[1], p[2] - first.c[2]], ax)) < 0.05));
    }
    for (const t of sel) part[t] = STEER;
    const pts = sel.flatMap(V), P = pca(pts);
    let axis = P.axes[2];
    if (axis[2] > 0) axis = axis.map((x) => -x); // point back toward the driver
    // centre: middle of the extent along both in-plane axes
    const mid = P.axes.slice(0, 2).map((a) => { const d = pts.map((p) => dot(p, a)); return (Math.min(...d) + Math.max(...d)) / 2; });
    const dAx = dot(P.c, axis);
    const pivot = [0, 1, 2].map((k) => P.axes[0][k] * mid[0] + P.axes[1][k] * mid[1] + axis[k] * dAx);
    const d = pts.map((p) => dot(p, P.axes[0]));
    log.steer = { how, tris: sel.length, p: r3(pivot), axis: r3(axis), r: Math.round((Math.max(...d) - Math.min(...d)) * 500) / 1000, flat: Math.round(P.vals[2] / P.vals[0] * 1000) / 1000 };
  }

  // boot lid / hatch
  if (cfg.lid) {
    const L = cfg.lid, dir = L.kind === 'trunk' ? 1 : 2, thr = L.kind === 'trunk' ? L.ny : -L.nz;
    const inside = new Map();
    for (let t = 0; t < T; t++) {
      if (part[t] !== BODY) continue;
      const v = V(t);
      if (!v.every((p) => inBox(L.box, ...p))) continue;
      inside.set(comp[t], (inside.get(comp[t]) || 0) + 1);
      if (Math.abs(triNormal(v)[dir]) >= thr) part[t] = LID;
    }
    // small pieces wholly inside the lid box (handles, badges, plate lamps) go with the lid
    for (let t = 0; t < T; t++) if (part[t] === BODY && (inside.get(comp[t]) || 0) === compSize.get(comp[t]) && compSize.get(comp[t]) < 400) part[t] = LID;
    log.lid = { kind: L.kind, hinge: L.hinge, tris: [...part].filter((q) => q === LID).length };
  }

  const hit = buildBVH(m.pos, m.index);
  // a surface faces the outside if a ray along either side of it gets out of the car
  const outside = (t, minT) => {
    const v = V(t), c = centroid(v), n = triNormal(v);
    const o1 = [c[0] + n[0] * 0.002, c[1] + n[1] * 0.002, c[2] + n[2] * 0.002];
    const o2 = [c[0] - n[0] * 0.002, c[1] - n[1] * 0.002, c[2] - n[2] * 0.002];
    return !hit(o1, n, minT, t) || !hit(o2, n.map((x) => -x), minT, t);
  };

  // glass: pale grey panes on the outside of the cabin become a separate transparent material
  if (cfg.glass) {
    const [y0, y1] = cfg.glass.band;
    let n = 0;
    for (let t = 0; t < T; t++) {
      if (part[t] === STEER || (part[t] >= 1 && part[t] <= 4)) continue;
      const v = V(t), c = centroid(v);
      if (c[1] < y0 || c[1] > y1) continue;
      const pale = [...v, c].filter((p, k) => {
        const i = k < 3 ? m.index[t * 3 + k] : -1;
        const uv = i >= 0 ? [m.uv[i * 2], m.uv[i * 2 + 1]] : [0, 1, 2].reduce((a, j) => { const ii = m.index[t * 3 + j]; return [a[0] + m.uv[ii * 2] / 3, a[1] + m.uv[ii * 2 + 1] / 3]; }, [0, 0]);
        const [h, s, val] = hsv(...texel(m.img, uv[0], uv[1]));
        return s < 0.14 && val > 0.5 && val < 0.97;
      }).length;
      if (pale < 3) continue;
      if (!outside(t, 0.03)) continue;
      isGlass[t] = 1; n++;
    }
    log.glass = n;
  }

  // ---- textures
  const { w, h, data } = m.img;
  const interiorTris = [];
  for (let t = 0; t < T; t++) {
    if (isGlass[t] || (part[t] >= 1 && part[t] <= 4)) continue;
    if (V(t).every((p) => inBox(cfg.cabin, ...p)) && (part[t] === STEER || !outside(t, 0.012))) interiorTris.push(t);
  }
  log.interior = interiorTris.length;
  const interior = rasterUV(m, interiorTris, w, h, 2);
  const wheelTris = [];
  for (let t = 0; t < T; t++) if (part[t] >= 1 && part[t] <= 4) wheelTris.push(t);
  const wheelMask = rasterUV(m, wheelTris, w, h, 2);

  const N = w * h, paint = new Float32Array(N), vals = [];
  for (let i = 0; i < N; i++) {
    const r = data[i * 4] / 255, g = data[i * 4 + 1] / 255, b = data[i * 4 + 2] / 255;
    paint[i] = interior[i] ? 0 : greenness(r, g, b);
    if (paint[i] > 0.95) vals.push(Math.max(r, g, b));
  }
  vals.sort((a, b) => a - b);
  const vRef = vals[Math.floor(vals.length * 0.6)] || 0.8;
  const albedo = new Uint8Array(N * 4), orm = new Uint8Array(N * 3);
  for (let i = 0; i < N; i++) {
    let r = data[i * 4] / 255, g = data[i * 4 + 1] / 255, b = data[i * 4 + 2] / 255;
    const [, s, v] = hsv(r, g, b), lum = 0.3 * r + 0.59 * g + 0.11 * b;
    const p = paint[i];
    let rough = 0.6, metal = 0;
    if (interior[i]) {
      // green that bled onto seats and trim: take it back to neutral grey
      const gr = greenness(r, g, b) * 0.95;
      r += (lum * 0.45 - r) * gr; g += (lum * 0.45 - g) * gr; b += (lum * 0.45 - b) * gr;
      rough = 0.85;
    } else {
      const shade = Math.min(1, v / vRef);
      r += (shade - r) * p; g += (shade - g) * p; b += (shade - b) * p;
      const chrome = (1 - smooth(0.06, 0.16, s)) * smooth(0.5, 0.68, v) * (1 - p) * (wheelMask[i] ? smooth(0.85, 0.7, v) : 1);
      const dark = (1 - smooth(0.08, 0.2, v)) * (1 - p);
      rough = 0.6 + (0.3 - 0.6) * p;
      rough += (0.18 - rough) * chrome; rough += (0.82 - rough) * dark;
      metal = 0.9 * chrome;
    }
    albedo[i * 4] = Math.round(r * 255); albedo[i * 4 + 1] = Math.round(g * 255); albedo[i * 4 + 2] = Math.round(b * 255);
    albedo[i * 4 + 3] = Math.round(p * 255);
    orm[i * 3] = interior[i] ? 255 : 0; orm[i * 3 + 1] = Math.round(rough * 255); orm[i * 3 + 2] = Math.round(metal * 255);
  }
  log.vRef = Math.round(vRef * 1000) / 1000;
  const albedoWebp = await webp(albedo, w, h, 4, 88);
  const ormWebp = await webp(orm, w, h, 3, 85, 1024);
  fs.mkdirSync(DBG, { recursive: true });
  await sharp(Buffer.from(albedo.buffer), { raw: { width: w, height: h, channels: 4 } }).extractChannel(3).png().toFile(path.join(DBG, `${name}_paintmask.png`));

  // ---- assemble
  const doc = new Document();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const albedoTex = doc.createTexture('albedo').setImage(albedoWebp).setMimeType('image/webp');
  const ormTex = doc.createTexture('orm').setImage(ormWebp).setMimeType('image/webp');
  const mats = {
    paint: doc.createMaterial('paint').setBaseColorTexture(albedoTex).setMetallicRoughnessTexture(ormTex).setMetallicFactor(1).setRoughnessFactor(1),
    glass: doc.createMaterial('glass').setBaseColorFactor([0.1, 0.12, 0.13, 0.3]).setAlphaMode('BLEND').setMetallicFactor(0).setRoughnessFactor(0.05).setDoubleSided(true),
  };
  const names = ['body', 'wheel0', 'wheel1', 'wheel2', 'wheel3', 'steer', 'lid'];
  const parts = names.map((nm) => ({ name: nm, byMat: { paint: [], glass: [] } }));
  for (let t = 0; t < T; t++) parts[part[t]].byMat[isGlass[t] ? 'glass' : 'paint'].push(t);
  const extras = {
    car: name,
    wheels: wheels.map((wh) => ({ p: wh.p, r: wh.r, front: wh.front })),
    steer: log.steer && { p: log.steer.p, axis: log.steer.axis, r: log.steer.r },
    lid: cfg.lid && { kind: cfg.lid.kind, hinge: cfg.lid.hinge, box: cfg.lid.box },
    bbox: log.bbox,
  };
  writeParts(doc, m, parts, mats, extras);
  log.bytes = await save(doc, path.join(OUT, `${name}.glb`));
  log.textures = { albedo: albedoWebp.length, orm: ormWebp.length };
  console.log(JSON.stringify(log));
}

// ---------------------------------------------------------------- characters


// The game's skeleton (src/character.js): bone order is the skin index.
const BONES = ['root', 'hips', 'spine', 'chest', 'neck', 'head',
  'upperArmL', 'foreArmL', 'handL', 'upperArmR', 'foreArmR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const BI = Object.fromEntries(BONES.map((b, i) => [b, i]));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function segDist(p, a, b) {
  const ab = sub(b, a), ap = sub(p, a);
  const t = Math.min(1, Math.max(0, dot(ap, ab) / Math.max(1e-9, dot(ab, ab))));
  const d = sub(ap, [ab[0] * t, ab[1] * t, ab[2] * t]);
  return Math.sqrt(dot(d, d));
}

// Joints: the config's front-view guesses, refined to the centre of the limb's cross-section.
function findJoints(m, cfg) {
  const P = m.pos, n = P.length / 3;
  const each = (f) => { for (let i = 0; i < n; i++) f(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); };
  const midZ = (y, hw = 0.1) => {
    let lo = 1e9, hi = -1e9;
    each((x, yy, z) => { if (Math.abs(yy - y) < 0.015 && Math.abs(x) < hw) { lo = Math.min(lo, z); hi = Math.max(hi, z); } });
    return lo < hi ? (lo + hi) / 2 : 0;
  };
  // centre of the arm's cross-section at J, perpendicular to the arm's direction d (xy)
  const limb = (J, d, s) => {
    let c = [...J];
    for (let it = 0; it < 3; it++) {
      let sx = 0, sy = 0, lz = 1e9, hz = -1e9, k = 0;
      each((x, y, z) => {
        if (x * s < 0.03) return;
        const u = (x - c[0]) * d[0] + (y - c[1]) * d[1], v = -(x - c[0]) * d[1] + (y - c[1]) * d[0];
        if (Math.abs(u) < 0.012 && Math.abs(v) < 0.09) { sx += x; sy += y; lz = Math.min(lz, z); hz = Math.max(hz, z); k++; }
      });
      if (k < 6) break;
      c = [sx / k, sy / k, (lz + hz) / 2];
    }
    // a slab that strayed onto the body: keep the guess, take only the depth
    if (Math.hypot(c[0] - J[0], c[1] - J[1]) > 0.06) c = [J[0], J[1], c[2]];
    return c;
  };
  // centre of the leg's horizontal cross-section at height y
  const leg = (x0, y, s) => {
    let c = [x0, y, 0];
    for (let it = 0; it < 2; it++) {
      let lx = 1e9, hx = -1e9, lz = 1e9, hz = -1e9;
      each((x, yy, z) => {
        if (Math.abs(yy - y) < 0.012 && x * s > 0.005 && Math.abs(x - c[0]) < 0.17) { lx = Math.min(lx, x); hx = Math.max(hx, x); lz = Math.min(lz, z); hz = Math.max(hz, z); }
      });
      if (lx > hx) break;
      c = [(lx + hx) / 2, y, (lz + hz) / 2];
    }
    return c;
  };
  let top = 0;
  each((x, y) => { top = Math.max(top, y); });
  const J = { root: [0, 0, 0] }, tip = {}, toe = {};
  for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
    const sh0 = [s * cfg.sh[0], cfg.sh[1]], el0 = [s * cfg.el[0], cfg.el[1]], wr0 = [s * cfg.wr[0], cfg.wr[1]];
    const nd = (a, b) => { const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d); return [d[0] / l, d[1] / l]; };
    let lz = 1e9, hz = -1e9;
    each((x, y, z) => { if (Math.hypot(x - sh0[0], y - sh0[1]) < 0.06) { lz = Math.min(lz, z); hz = Math.max(hz, z); } });
    J['upperArm' + side] = [sh0[0], sh0[1], (lz + hz) / 2];
    J['foreArm' + side] = limb([...el0, 0], nd(sh0, wr0), s);
    J['hand' + side] = limb([...wr0, 0], nd(el0, wr0), s);
    // hand tip: furthest point along the forearm near the wrist
    const w = J['hand' + side], fd = sub(w, J['foreArm' + side]), fl = Math.sqrt(dot(fd, fd));
    let best = -1e9;
    each((x, y, z) => {
      const p = [x, y, z], q = sub(p, w);
      if (x * s > Math.abs(w[0]) - 0.06 && dot(q, q) < 0.09) { const a = dot(q, fd) / fl; if (a > best) { best = a; tip[side] = p; } }
    });
    const hip = leg(s * cfg.hip[0], cfg.hip[1], s);
    J['thigh' + side] = hip;
    J['shin' + side] = leg(hip[0], cfg.knee, s);
    J['foot' + side] = leg(J['shin' + side][0], cfg.ankle, s);
    let tz = -1e9;
    each((x, y, z) => { if (y < cfg.ankle && x * s > 0 && Math.abs(x - J['foot' + side][0]) < 0.12) tz = Math.max(tz, z); });
    toe[side] = [J['foot' + side][0], 0.05, tz - 0.04];
  }
  const hipY = (J.thighL[1] + J.thighR[1]) / 2 + 0.04, neckY = cfg.neck;
  const hc = (neckY + top) / 2;
  J.hips = [0, hipY, midZ(hipY, 0.15)];
  J.spine = [0, hipY + (neckY - hipY) * 0.24, 0];
  J.chest = [0, hipY + (neckY - hipY) * 0.65, 0];
  J.spine[2] = midZ(J.spine[1], 0.15);
  J.chest[2] = midZ(J.chest[1], 0.15);
  J.neck = [0, neckY, midZ(neckY, 0.07)];
  J.head = [0, neckY + (hc - neckY) * 0.5, midZ(neckY + (hc - neckY) * 0.5, 0.07)];
  const head = { c: [0, hc, midZ(hc, 0.07)], r: (top - neckY) / 2 };
  return { J, tip, toe, top, head };
}

// Skin weights: each vertex follows the bones it is closest to, distance measured in units of
// each bone's own thickness (measured on the mesh), so a fat torso is not claimed by a thin arm
// lying against it. Torso bones are elliptical: wide across, shallow front to back.
function skinWeights(m, R, cfg) {
  const { J, tip, toe, top } = R;
  const P = m.pos, n = P.length / 3;
  const each = (f) => { for (let i = 0; i < n; i++) f(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); };
  const seg = {
    hips: [[J.hips, J.spine], [J.thighL, J.thighR]],
    spine: [[J.spine, J.chest]],
    chest: [[J.chest, J.neck]],
    clav: [[lerp3(J.chest, J.neck, 0.6), J.upperArmL], [lerp3(J.chest, J.neck, 0.6), J.upperArmR]],
    neck: [[J.neck, J.head]],
    head: [[J.head, [0, top - 0.06, R.head.c[2]]]],
  };
  for (const s of ['L', 'R']) {
    seg['upperArm' + s] = [[J['upperArm' + s], J['foreArm' + s]]];
    seg['foreArm' + s] = [[J['foreArm' + s], J['hand' + s]]];
    seg['hand' + s] = [[J['hand' + s], tip[s]]];
    seg['thigh' + s] = [[J['thigh' + s], J['shin' + s]]];
    seg['shin' + s] = [[J['shin' + s], J['foot' + s]]];
    seg['foot' + s] = [[J['foot' + s], toe[s]]];
  }
  // limb thickness: spread of the cross-section through the bone's middle
  const limbR = (a, b, capR) => {
    const c = lerp3(a, b, 0.5), d = sub(b, a), l = Math.sqrt(dot(d, d)), u = d.map((x) => x / l), ds = [];
    each((x, y, z) => {
      const q = sub([x, y, z], c), t = dot(q, u);
      if (Math.abs(t) > 0.012) return;
      const r = Math.sqrt(Math.max(0, dot(q, q) - t * t));
      if (r < 0.2) ds.push(r);
    });
    ds.sort((x, y) => x - y);
    return Math.min(capR, Math.max(0.025, ds.length > 8 ? ds[Math.floor(ds.length * 0.8)] : capR));
  };
  // torso half-width and half-depth at a height, arms left out
  const xlim = Math.min(Math.abs(J.upperArmL[0]), Math.abs(J.upperArmR[0])) * 0.95;
  const torsoR = (y) => {
    const xs = [];
    let lz = 1e9, hz = -1e9;
    each((x, yy, z) => { if (Math.abs(yy - y) < 0.02 && Math.abs(x) < xlim) { xs.push(Math.abs(x)); lz = Math.min(lz, z); hz = Math.max(hz, z); } });
    xs.sort((a, b) => a - b);
    return [Math.max(0.08, xs[Math.floor(xs.length * 0.95)] || 0.15), Math.max(0.06, (hz - lz) / 2)];
  };
  const rad = {
    hips: torsoR((J.hips[1] + J.spine[1]) / 2), spine: torsoR((J.spine[1] + J.chest[1]) / 2), chest: torsoR((J.chest[1] + J.neck[1]) / 2),
    neck: limbR(J.neck, J.head, 0.09), head: R.head.r * 0.85,
  };
  for (const s of ['L', 'R']) {
    rad['upperArm' + s] = limbR(J['upperArm' + s], J['foreArm' + s], 0.12);
    rad['foreArm' + s] = limbR(J['foreArm' + s], J['hand' + s], 0.09);
    rad['hand' + s] = limbR(J['hand' + s], tip[s], 0.08);
    rad['thigh' + s] = limbR(J['thigh' + s], J['shin' + s], 0.11);
    rad['shin' + s] = limbR(J['shin' + s], J['foot' + s], 0.08);
    rad['foot' + s] = 0.07;
  }
  rad.clav = Math.max(rad.upperArmL, rad.upperArmR) * 1.1;
  const bone = (b) => (b === 'clav' ? 'chest' : b);
  const names = Object.keys(seg), nb = names.length;
  // ratio of distance to thickness, per bone
  const ratio = (p, b) => {
    let best = 1e9;
    for (const [a, c] of seg[b]) {
      const ab = sub(c, a), ap = sub(p, a);
      const t = Math.min(1, Math.max(0, dot(ap, ab) / Math.max(1e-9, dot(ab, ab))));
      const d = sub(ap, ab.map((x) => x * t));
      const r = rad[b];
      const v = Array.isArray(r) ? Math.hypot(d[0] / r[0], d[1] / r[0], d[2] / r[1]) : Math.sqrt(dot(d, d)) / r;
      best = Math.min(best, v);
    }
    return best;
  };
  const joints = new Uint8Array(n * 4), weights = new Float32Array(n * 4);
  const legs = new Set(['thighL', 'thighR', 'shinL', 'shinR']);
  const CHAIN = {};
  for (const sd of ['L', 'R']) Object.assign(CHAIN, { ['upperArm' + sd]: 'shoulder', ['foreArm' + sd]: 'arm', ['hand' + sd]: 'arm', ['thigh' + sd]: 'leg', ['shin' + sd]: 'leg', ['foot' + sd]: 'leg' });
  for (let i = 0; i < n; i++) {
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    // merge the two chest entries, keep the best three bones
    const byBone = new Map();
    for (const b of names) { const v = ratio(p, b), k = bone(b); if (!byBone.has(k) || v < byBone.get(k)) byBone.set(k, v); }
    let r = [...byBone].map(([b, v]) => [v, b]).sort((a, b) => a[0] - b[0]);
    // hands and forearms move far: they share weight only along their own arm (and lower
    // legs along their own leg); the body takes no weight from them
    const lead = r[0][1], side = lead.slice(-1), chain = CHAIN[lead];
    if (chain === 'arm') r = r.filter(([, b]) => b.endsWith(side) && CHAIN[b] === 'arm');
    else if (chain === 'leg') r = r.filter(([, b]) => (b.endsWith(side) && CHAIN[b] === 'leg') || b === 'hips' || (/thigh/.test(lead) && b === 'spine'));
    else if (chain === 'shoulder') r = r.filter(([, b]) => (b.endsWith(side) && CHAIN[b] !== 'leg') || b === 'chest' || b === 'spine' || b === 'neck');
    else r = r.filter(([, b]) => !CHAIN[b] || CHAIN[b] === 'shoulder' || /thigh/.test(b));
    r = r.slice(0, 3);
    let w = r.map(([x]) => Math.exp(-7 * (x - r[0][0])));
    // coat and skirt hems hang from the hips rather than following the legs
    if (legs.has(r[0][1])) {
      const t = Math.min(1, Math.max(0, (r[0][0] - 1.5) / 0.7)), f = t * t * (3 - 2 * t);
      if (f > 0) {
        const sum = w.reduce((a, b) => a + b, 0);
        w = w.map((x) => x / sum * (1 - f));
        const h = r.findIndex(([, b]) => b === 'hips');
        if (h >= 0) w[h] += f; else { r[2] = [0, 'hips']; w[2] = f; }
      }
    }
    let sum = w.reduce((a, b) => a + b, 0);
    w = w.map((x) => (x / sum < 0.03 ? 0 : x / sum));
    sum = w.reduce((a, b) => a + b, 0);
    r.forEach(([, b], k) => { joints[i * 4 + k] = BI[b]; weights[i * 4 + k] = w[k] / sum; });
  }
  const out = {};
  for (const [k, v] of Object.entries(rad)) out[k] = Array.isArray(v) ? v.map((x) => +x.toFixed(3)) : +v.toFixed(3);
  return { joints, weights, rad: out };
}

// Rest pose: the game animates from arms hanging in a slight A. Find the smallest angle that
// keeps each arm clear of the body, and the z rotations that take the model's arms there.
function restPose(m, R, sk) {
  const { J, tip } = R, P = m.pos, n = P.length / 3;
  const armBones = new Set(['upperArmL', 'foreArmL', 'handL', 'upperArmR', 'foreArmR', 'handR'].map((b) => BI[b]));
  const rest = {}, sides = {};
  for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
    // the body's half-width on this side, per 2 cm band
    const width = new Float32Array(120);
    for (let i = 0; i < n; i++) {
      let arm = 0;
      for (let k = 0; k < 4; k++) if (armBones.has(sk.joints[i * 4 + k])) arm += sk.weights[i * 4 + k];
      if (arm > 0.3) continue;
      const b = Math.floor(P[i * 3 + 1] / 0.02);
      if (b >= 0 && b < 120) width[b] = Math.max(width[b], P[i * 3] * s);
    }
    const S = J['upperArm' + side], E = J['foreArm' + side], W = J['hand' + side], T = tip[side];
    const ang = (a, b) => Math.atan2((b[0] - a[0]) * s, -(b[1] - a[1]));
    const lu = Math.hypot(E[0] - S[0], E[1] - S[1]), lf = Math.hypot(W[0] - E[0], W[1] - E[1]), lh = Math.hypot(T[0] - W[0], T[1] - W[1]);
    const aU = ang(S, E), aF = ang(E, W), aH = ang(W, T);
    const ru = sk.rad['upperArm' + side], rf = sk.rad['foreArm' + side], rh = sk.rad['hand' + side];
    let tU = 0.21;
    for (; tU < aU; tU += 0.0175) {
      const tF = tU - 0.09, tH = tF + (aH - aF);
      const e = [S[0] * s + lu * Math.sin(tU), S[1] - lu * Math.cos(tU)];
      const w = [e[0] + lf * Math.sin(tF), e[1] - lf * Math.cos(tF)];
      const h = [w[0] + lh * Math.sin(tH), w[1] - lh * Math.cos(tH)];
      const pts = [[lerp3([S[0] * s, S[1], 0], [...e, 0], 0.6), ru], [[...e, 0], ru], [lerp3([...e, 0], [...w, 0], 0.5), rf], [[...w, 0], rf], [lerp3([...w, 0], [...h, 0], 0.5), rh], [[...h, 0], rh * 0.6]];
      const clear = pts.every(([p, r]) => {
        const b = Math.floor(p[1] / 0.02);
        let wd = 0;
        for (let k = b - 2; k <= b + 2; k++) if (k >= 0 && k < 120) wd = Math.max(wd, width[k]);
        return p[0] - r * 0.5 > wd;
      });
      if (clear) break;
    }
    sides[side] = { s, tU, aU, aF };
  }
  // both arms hang at the same angle: the wider of the two
  const tU = Math.max(sides.L.tU, sides.R.tU);
  for (const [side, { s, aU, aF }] of Object.entries(sides)) {
    const t = Math.min(tU, aU), tF = Math.min(t - 0.09, aF + t - aU + 0.6);
    rest['upperArm' + side] = +(s * (t - aU)).toFixed(4);
    rest['foreArm' + side] = +(s * (tF - (aF + t - aU))).toFixed(4);
  }
  return rest;
}

// Triangles that join limbs the sculpt left touching (a hand against a hip, a knee against a
// knee) would stretch into spikes once the limb moves: they are dropped. Upper arms keep theirs:
// they pivot close to the body, where a little stretch reads better than a hole.
function bridges(m, sk) {
  const group = (i) => {
    let bk = 0;
    for (let k = 1; k < 4; k++) if (sk.weights[i * 4 + k] > sk.weights[i * 4 + bk]) bk = k;
    const b = BONES[sk.joints[i * 4 + bk]];
    if (/^(hand|foreArm)/.test(b)) return 'arm' + b.slice(-1);
    if (/^upperArm/.test(b)) return 'uarm' + b.slice(-1);
    if (/^(thigh|shin|foot)/.test(b)) return 'leg' + b.slice(-1);
    return b === 'hips' || b === 'spine' ? 'lower' : 'upper';
  };
  const ok = (a, b) => {
    if (a === b) return true;
    const [x, y] = [a, b].sort();
    if (x.startsWith('arm')) return y === 'uarm' + x.slice(-1);
    if (x.startsWith('leg') && y.startsWith('leg')) return false;
    if (x.startsWith('leg')) return y === 'lower';
    return !(x.startsWith('uarm') && y.startsWith('uarm'));
  };
  const cut = new Set();
  for (let t = 0; t < m.index.length / 3; t++) {
    const g = [0, 1, 2].map((k) => group(m.index[t * 3 + k]));
    if (!ok(g[0], g[1]) || !ok(g[1], g[2]) || !ok(g[0], g[2])) cut.add(t);
  }
  return cut;
}

async function processChar(name) {
  const cfg = CHARS[name];
  const m = await readRaw(name);
  const h0 = place(m, cfg.rot, 1);
  const s = cfg.height / (h0.hi[1] - h0.lo[1]);
  const { lo, hi } = place(m, 0, s);
  const T = m.index.length / 3;
  const R = findJoints(m, cfg);
  const sk = skinWeights(m, R, cfg);
  m.skin = sk;
  const rest = restPose(m, R, sk);
  const cut = bridges(m, sk);
  const { w, h, data } = m.img;
  const doc = new Document();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { rgb[i * 3] = data[i * 4]; rgb[i * 3 + 1] = data[i * 4 + 1]; rgb[i * 3 + 2] = data[i * 4 + 2]; }
  const tex = doc.createTexture('albedo').setImage(await webp(rgb, w, h, 3, 86, 1024)).setMimeType('image/webp');
  const mat = doc.createMaterial('skin').setBaseColorTexture(tex).setMetallicFactor(0).setRoughnessFactor(0.75);
  const all = Array.from({ length: T }, (_, t) => t).filter((t) => !cut.has(t));
  const joints = Object.fromEntries(BONES.map((b) => [b, r3(R.J[b])]));
  const head = { c: r3(R.head.c), r: +R.head.r.toFixed(3) };
  writeParts(doc, m, [{ name: 'body', byMat: { skin: all } }], { skin: mat }, { char: name, bbox: [r3(lo), r3(hi)], joints, head, rest });
  const bytes = await save(doc, path.join(OUT, `${name}.glb`));
  console.log(JSON.stringify({ name, bytes, cut: cut.size, rest, head, rads: sk.rad }));
  console.log('  joints', JSON.stringify(Object.fromEntries(['upperArmL', 'foreArmL', 'handL', 'upperArmR', 'foreArmR', 'handR', 'thighL', 'shinL', 'footL', 'hips', 'neck'].map((b) => [b, r3(R.J[b])]))));
}

// ---------------------------------------------------------------- main

const [what, ...only] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const table = what === 'chars' ? CHARS : CARS;
const run = what === 'chars' ? processChar : processCar;
if (!['cars', 'chars'].includes(what)) { console.error('usage: node tools/process-models.mjs cars|chars [name...]'); process.exit(1); }
for (const name of only.length ? only : Object.keys(table)) await run(name);
