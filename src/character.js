// Funny little humans: sculpted, textured models (public/models, skinned to the skeleton below
// by tools/process-models.mjs) with procedural animation. If a model is missing the character
// falls back to an SDF-sculpted body with eyes, brows, moustaches and hats.
import * as THREE from 'three';
import { meshShape, meshAsync, hex } from './sdf.js';
import { mulberry32, clamp } from './util.js';
import { getModel } from './models.js';

const BONES = ['root', 'hips', 'spine', 'chest', 'neck', 'head',
  'upperArmL', 'foreArmL', 'handL', 'upperArmR', 'foreArmR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const BONE_INDEX = Object.fromEntries(BONES.map((b, i) => [b, i]));

export const SKIN_TONES = ['#f6d2b8', '#eebf9c', '#d9a07a', '#b97c55', '#8a5a3c', '#5e3d29'];
export const HAIR_COLORS = ['#1e1a17', '#3a2a1e', '#5b3c25', '#8a5a2b', '#b8823a', '#d9c08a', '#9a9a96', '#d8d6d0'];
const SHIRTS = ['#5e7d9a', '#7d8c4e', '#4f6a9a', '#a3a5a6', '#d1a54a', '#a8413a', '#3f8a86', '#b04a5a', '#3e6e5a', '#6f8fb8', '#efe3c8', '#8f6390', '#d98f8f', '#8fb07a'];
const PANTS = ['#4c4744', '#3b4a66', '#66543e', '#77776c', '#4d5a3a', '#3a3a3c', '#8a7254', '#5a3f35'];
const SHOES = ['#2a1e17', '#1b1b1b', '#4a3222', '#5a4a3a'];

// The cast of sculpted models, by age and sex; the border guard has his own.
const CAST = {
  youngM: ['farmer', 'mullet', 'trucker'], oldM: ['grandpa', 'gentleman'],
  youngF: ['permgirl', 'beretlady'], oldF: ['babushka'],
};
export const CHAR_MODELS = [...Object.values(CAST).flat(), 'guard'];
const castOf = (look) => (look.hat === 'officer' ? ['guard'] : CAST[(look.old ? 'old' : 'young') + (look.female ? 'F' : 'M')]);

// A model for someone who is not this look's person: same age and sex where the cast allows.
export function otherModel(look, seed = look.seed + 1) {
  let pool = castOf(look).filter((m) => m !== look.model);
  if (!pool.length) pool = CAST[(look.old ? 'young' : 'old') + (look.female ? 'F' : 'M')].filter((m) => m !== look.model);
  return pool[Math.floor(mulberry32(seed ^ 0x5bd1e995)() * pool.length)];
}

export function randomLook(seed, overrides = {}) {
  const r = mulberry32(seed);
  const p = (arr) => arr[Math.floor(r() * arr.length)];
  const female = overrides.female ?? r() < 0.35;
  const old = overrides.old ?? r() < 0.3;
  const look = {
    seed,
    female,
    height: 0.92 + r() * 0.16,
    belly: r() < 0.45 ? r() : r() * 0.25,
    head: 0.96 + r() * 0.16,
    nose: 0.8 + r() * 0.7,
    noseLong: r() < 0.3,
    ears: 0.8 + r() * 0.5,
    skin: p(SKIN_TONES),
    hair: old ? p(['#9a9a96', '#d8d6d0', '#b5b2aa']) : p(HAIR_COLORS.slice(0, 6)),
    hairStyle: female ? p(['bun', 'long', 'bob', 'scarf']) : p(['short', 'short', 'bald', 'bushy', 'combover', 'flat']),
    mustache: !female && r() < 0.6 ? p(['walrus', 'thin', 'handlebar', 'chevron', 'walrus']) : 'none',
    beard: !female && r() < 0.25 ? p(['full', 'chin', 'stubble']) : 'none',
    brows: 0.8 + r() * 0.7,
    glasses: r() < 0.25,
    hat: r() < 0.55 ? p(female ? ['none', 'beret', 'scarf'] : ['flatcap', 'ushanka', 'beret', 'bucket', 'flatcap', 'trilby']) : 'none',
    shirt: p(SHIRTS),
    jacket: r() < 0.45 ? p(['#6b5a44', '#7a5a3c', '#4a5e48', '#8a6a48', '#4e5a72', '#8a3a34', '#5e6064']) : null,
    pants: p(PANTS),
    shoes: p(SHOES),
    skirt: female && r() < 0.6,
    eyes: p(['#3a2a1a', '#2a3f5a', '#3c5a2a', '#1a1a1a']),
    eyeSize: 0.9 + r() * 0.35,
    old,
  };
  if (look.hairStyle === 'scarf') look.hat = 'scarf';
  Object.assign(look, overrides);
  if (!look.model) {
    const pool = castOf(look);
    look.model = pool[Math.floor(mulberry32(seed ^ 0x9e3779b9)() * pool.length)];
  }
  return look;
}

function buildPrims(L) {
  const s = L.height;
  const P = (x, y, z) => [x, y * s, z];
  const b = L.belly;
  const hs = L.head;
  const top = L.jacket || L.shirt;
  const sleeve = L.jacket ? 'jacket' : 'shirt';
  const prims = [];
  const add = (o) => prims.push(o);
  // torso
  add({ t: 'ellipsoid', c: P(0, 0.86, 0), r: [0.165 + b * 0.03, 0.12, 0.12 + b * 0.03], bone: 'hips', mat: L.skirt ? 'skirt' : 'pants', k: 0.06 });
  add({ t: 'ellipsoid', c: P(0, 1.04, 0.012 + b * 0.05), r: [0.18 + b * 0.06, 0.19, 0.13 + b * 0.08], bone: 'spine', mat: 'top', k: 0.1 });
  add({ t: 'ellipsoid', c: P(0, 1.2, 0), r: [0.2, 0.13, 0.125], bone: 'chest', mat: 'top', k: 0.1 });
  add({ t: 'torus', c: P(0, 0.93, 0.0 + b * 0.02), R: 0.155 + b * 0.05, r: 0.025, bone: 'spine', mat: L.jacket ? 'top' : 'belt', k: 0.03, prio: 0.005 });
  add({ t: 'torus', c: P(0, 1.3, 0.005), R: 0.07, r: 0.026, bone: 'chest', mat: 'collar', k: 0.02, prio: 0.008 });
  // neck & head
  add({ t: 'capsule', a: P(0, 1.28, 0), b: P(0, 1.42, 0.01), ra: 0.058, bone: 'neck', mat: 'skin', k: 0.06 });
  const hc = P(0, 1.53, 0.01);
  hc[1] += (hs - 1) * 0.12;
  const hr = 0.145 * hs;
  add({ t: 'ellipsoid', c: hc, r: [hr, hr * 1.06, hr * 0.97], bone: 'head', mat: 'skin', k: 0.04 });
  add({ t: 'sphere', c: [0, hc[1] - hr * 0.42, hc[2] + hr * 0.32], r: hr * 0.62, bone: 'head', mat: 'skin', k: 0.08 });
  for (const sx of [-1, 1]) add({ t: 'sphere', c: [sx * hr * 0.5, hc[1] - hr * 0.3, hc[2] + hr * 0.6], r: hr * 0.36, bone: 'head', mat: 'blush', k: 0.06, prio: -0.01 });
  // nose
  if (L.noseLong) add({ t: 'capsule', a: [0, hc[1] + hr * 0.12, hc[2] + hr * 0.82], b: [0, hc[1] - hr * 0.18, hc[2] + hr * (1.0 + 0.18 * L.nose)], ra: 0.016 * L.nose, rb: 0.03 * L.nose, bone: 'head', mat: 'nose', k: 0.03 });
  else add({ t: 'sphere', c: [0, hc[1] - hr * 0.1, hc[2] + hr * 0.98], r: 0.032 * L.nose, bone: 'head', mat: 'nose', k: 0.035 });
  // ears
  for (const sx of [-1, 1]) add({ t: 'ellipsoid', c: [sx * hr * 0.98, hc[1], hc[2] - 0.01], r: [0.018, 0.042 * L.ears, 0.03 * L.ears], bone: 'head', mat: 'skin', k: 0.02 });
  // mouth groove + eye sockets (subtractive)
  prims.push({ t: 'capsule', a: [-0.038, hc[1] - hr * 0.55, hc[2] + hr * 0.92], b: [0.038, hc[1] - hr * 0.55, hc[2] + hr * 0.92], ra: 0.009, sub: true, k: 0.012 });
  for (const sx of [-1, 1]) prims.push({ t: 'sphere', c: [sx * 0.05, hc[1] + hr * 0.12, hc[2] + hr * 0.98], r: 0.026 * L.eyeSize, sub: true, k: 0.02 });
  // hair
  const hairCap = (c, r, k = 0.03) => add({ t: 'ellipsoid', c, r, bone: 'head', mat: 'hair', k, prio: 0.004 });
  switch (L.hairStyle) {
    case 'short': hairCap([0, hc[1] + hr * 0.2, hc[2] - hr * 0.12], [hr * 1.04, hr * 0.92, hr * 1.0]); break;
    case 'bushy': hairCap([0, hc[1] + hr * 0.28, hc[2] - hr * 0.1], [hr * 1.18, hr * 0.98, hr * 1.1], 0.05); break;
    case 'combover': hairCap([0.01, hc[1] + hr * 0.36, hc[2] - hr * 0.05], [hr * 1.03, hr * 0.7, hr * 0.98]); break;
    case 'flat': hairCap([0, hc[1] + hr * 0.32, hc[2] - hr * 0.08], [hr * 1.05, hr * 0.82, hr * 1.02]); break;
    case 'bun':
      hairCap([0, hc[1] + hr * 0.2, hc[2] - hr * 0.12], [hr * 1.05, hr * 0.95, hr * 1.02]);
      add({ t: 'sphere', c: [0, hc[1] + hr * 0.95, hc[2] - hr * 0.45], r: hr * 0.42, bone: 'head', mat: 'hair', k: 0.04 });
      break;
    case 'long':
      hairCap([0, hc[1] + hr * 0.15, hc[2] - hr * 0.15], [hr * 1.08, hr * 1.0, hr * 1.04]);
      add({ t: 'capsule', a: [0, hc[1], hc[2] - hr * 0.5], b: [0, hc[1] - hr * 1.5, hc[2] - hr * 0.55], ra: hr * 0.85, rb: hr * 0.7, bone: 'head', mat: 'hair', k: 0.06 });
      break;
    case 'bob':
      hairCap([0, hc[1] + hr * 0.1, hc[2] - hr * 0.1], [hr * 1.14, hr * 1.04, hr * 1.06], 0.04);
      break;
    default: // bald: a little fringe around the back
      add({ t: 'torus', c: [0, hc[1] - hr * 0.05, hc[2] - hr * 0.15], R: hr * 0.86, r: hr * 0.16, bone: 'head', mat: 'hair', k: 0.03, prio: 0.003 });
  }
  // beard
  if (L.beard === 'full') add({ t: 'ellipsoid', c: [0, hc[1] - hr * 0.62, hc[2] + hr * 0.45], r: [hr * 0.78, hr * 0.62, hr * 0.62], bone: 'head', mat: 'hair', k: 0.04, prio: 0.004 });
  if (L.beard === 'chin') add({ t: 'ellipsoid', c: [0, hc[1] - hr * 0.95, hc[2] + hr * 0.62], r: [hr * 0.3, hr * 0.35, hr * 0.3], bone: 'head', mat: 'hair', k: 0.03, prio: 0.004 });
  // arms (A-pose)
  for (const sx of [-1, 1]) {
    const side = sx > 0 ? 'L' : 'R';
    const sh = P(sx * 0.2, 1.27, 0), el = P(sx * 0.27, 1.02, -0.01), wr = P(sx * 0.305, 0.8, 0.02);
    add({ t: 'capsule', a: sh, b: el, ra: 0.058 + b * 0.01, rb: 0.05, bone: 'upperArm' + side, mat: sleeve, k: 0.07 });
    add({ t: 'capsule', a: el, b: wr, ra: 0.049, rb: 0.042, bone: 'foreArm' + side, mat: L.jacket ? 'jacket' : (L.seed % 3 === 0 ? 'skin' : 'shirt'), k: 0.04 });
    const hcx = [wr[0] + sx * 0.008, wr[1] - 0.075, wr[2] + 0.012];
    add({ t: 'ellipsoid', c: hcx, r: [0.03, 0.06, 0.047], bone: 'hand' + side, mat: 'skin', k: 0.035 });
    add({ t: 'capsule', a: [hcx[0], hcx[1] + 0.02, hcx[2] + 0.03], b: [hcx[0] - sx * 0.005, hcx[1] - 0.02, hcx[2] + 0.06], ra: 0.016, bone: 'hand' + side, mat: 'skin', k: 0.02 });
    // legs
    const hp = P(sx * 0.095, 0.8, 0), kn = P(sx * 0.1, 0.44, 0.01), an = P(sx * 0.1, 0.1, 0);
    add({ t: 'capsule', a: hp, b: kn, ra: 0.088 + b * 0.012, rb: 0.064, bone: 'thigh' + side, mat: 'pants', k: 0.06 });
    add({ t: 'capsule', a: kn, b: an, ra: 0.062, rb: 0.048, bone: 'shin' + side, mat: L.skirt ? 'skin' : 'pants', k: 0.04 });
    add({ t: 'ellipsoid', c: [an[0], 0.055, 0.045], r: [0.058, 0.052, 0.115], bone: 'foot' + side, mat: 'shoe', k: 0.05 });
  }
  if (L.skirt) add({ t: 'capsule', a: P(0, 0.93, 0), b: P(0, 0.52, 0.01), ra: 0.17 + b * 0.03, rb: 0.23, bone: 'hips', mat: 'skirt', k: 0.05, prio: 0.01 });
  return { prims, hc, hr };
}

function makeSkeleton(L, joints = null) {
  const s = L.height;
  const P = (x, y, z) => new THREE.Vector3(x, y * s, z);
  const world = joints ? Object.fromEntries(Object.entries(joints).map(([k, v]) => [k, new THREE.Vector3(...v)])) : {
    root: P(0, 0, 0), hips: P(0, 0.84, 0), spine: P(0, 0.95, 0), chest: P(0, 1.14, 0), neck: P(0, 1.3, 0), head: P(0, 1.42, 0.01),
    upperArmL: P(0.2, 1.27, 0), foreArmL: P(0.27, 1.02, -0.01), handL: P(0.305, 0.8, 0.02),
    upperArmR: P(-0.2, 1.27, 0), foreArmR: P(-0.27, 1.02, -0.01), handR: P(-0.305, 0.8, 0.02),
    thighL: P(0.095, 0.8, 0), shinL: P(0.1, 0.44, 0.01), footL: P(0.1, 0.1, 0),
    thighR: P(-0.095, 0.8, 0), shinR: P(-0.1, 0.44, 0.01), footR: P(-0.1, 0.1, 0),
  };
  const parent = {
    hips: 'root', spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
    upperArmL: 'chest', foreArmL: 'upperArmL', handL: 'foreArmL',
    upperArmR: 'chest', foreArmR: 'upperArmR', handR: 'foreArmR',
    thighL: 'hips', shinL: 'thighL', footL: 'shinL', thighR: 'hips', shinR: 'thighR', footR: 'shinR',
  };
  const bones = {};
  for (const name of BONES) {
    const bone = new THREE.Bone();
    bone.name = name;
    bones[name] = bone;
  }
  for (const name of BONES) {
    if (name === 'root') continue;
    const p = parent[name];
    bones[p].add(bones[name]);
    bones[name].position.copy(world[name]).sub(world[p]);
  }
  return { bones, list: BONES.map((n) => bones[n]) };
}

// Shared small geometries / materials
const eyeWhiteGeo = new THREE.SphereGeometry(1, 18, 14);
const pupilGeo = new THREE.SphereGeometry(1, 14, 10);
const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.25 });
const mouthGeo = (() => {
  const pts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10 - 0.5; pts.push(new THREE.Vector3(t * 0.06, -Math.cos(t * Math.PI) * 0.01 + 0.01, -Math.abs(t) * 0.02)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.0045, 6, false);
})();
const lidGeo = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
const matCache = new Map();
function stdMat(color, rough = 0.85, extra = {}) {
  const key = color + rough + JSON.stringify(extra);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra }));
  return matCache.get(key);
}
// stand-in until the worker delivers the body: one degenerate triangle with skinning attributes
function placeholderGeo() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4));
  return g;
}
const accessoryCache = new Map();
function cachedShape(key, prims, palette, cell = 0.006) {
  if (!accessoryCache.has(key)) accessoryCache.set(key, meshShape(prims, { cell, palette, ao: true, aoStep: 0.01, detail: 1 }));
  return accessoryCache.get(key);
}
const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });

function mustacheGeo(type, color) {
  const pal = { m: hex(color) };
  let prims;
  switch (type) {
    case 'walrus':
      prims = [-1, 1].map((sx) => ({ t: 'ellipsoid', c: [sx * 0.03, 0, 0], r: [0.042, 0.02, 0.02], mat: 'm', k: 0.03 }))
        .concat([-1, 1].map((sx) => ({ t: 'capsule', a: [sx * 0.05, 0, 0], b: [sx * 0.068, -0.035, -0.008], ra: 0.016, rb: 0.009, mat: 'm', k: 0.02 })));
      break;
    case 'handlebar':
      prims = [-1, 1].flatMap((sx) => [
        { t: 'capsule', a: [0, 0, 0], b: [sx * 0.055, 0.0, -0.005], ra: 0.013, rb: 0.009, mat: 'm', k: 0.02 },
        { t: 'capsule', a: [sx * 0.055, 0, -0.005], b: [sx * 0.075, 0.025, -0.012], ra: 0.009, rb: 0.005, mat: 'm', k: 0.02 },
      ]);
      break;
    case 'chevron':
      prims = [{ t: 'ellipsoid', c: [0, 0, 0], r: [0.055, 0.017, 0.018], mat: 'm' }];
      break;
    default: // thin
      prims = [-1, 1].map((sx) => ({ t: 'capsule', a: [sx * 0.005, 0, 0], b: [sx * 0.045, -0.006, -0.006], ra: 0.008, rb: 0.005, mat: 'm', k: 0.01 }));
  }
  return cachedShape('mus' + type + color, prims, pal, 0.004);
}

function hatMesh(type, L, hr) {
  const g = new THREE.Group();
  const col = (c) => stdMat(c, 0.9);
  if (type === 'flatcap') {
    const c = ['#5a5046', '#4a4a44', '#6b5a43', '#3d3a36'][L.seed % 4];
    const geo = cachedShape('flatcap' + c, [
      { t: 'ellipsoid', c: [0, 0.02, -0.005], r: [hr * 1.1, hr * 0.42, hr * 1.12], mat: 'c' },
      { t: 'ellipsoid', c: [0, 0.0, hr * 0.95], r: [hr * 0.85, 0.012, hr * 0.42], mat: 'c', k: 0.03 },
      { t: 'box', c: [0, -0.06, 0], h: [hr * 1.3, 0.06, hr * 1.3], r: 0.0, sub: true, k: 0.005 },
    ], { c: hex(c) });
    g.add(new THREE.Mesh(geo, vcMat));
  } else if (type === 'ushanka') {
    const fur = '#6b5238';
    const geo = cachedShape('ushanka', [
      { t: 'ellipsoid', c: [0, 0.04, 0], r: [hr * 1.15, hr * 0.62, hr * 1.12], mat: 'top' },
      { t: 'torus', c: [0, -0.01, 0], R: hr * 1.08, r: 0.035, mat: 'fur' },
      { t: 'ellipsoid', c: [hr * 1.05, -0.07, 0], r: [0.03, 0.08, 0.07], mat: 'fur' },
      { t: 'ellipsoid', c: [-hr * 1.05, -0.07, 0], r: [0.03, 0.08, 0.07], mat: 'fur' },
      { t: 'box', c: [0, -0.1, hr * 0.7], h: [hr * 0.9, 0.08, 0.1], r: 0, sub: true },
    ], { top: hex('#3b4a3a'), fur: hex(fur) }, 0.007);
    g.add(new THREE.Mesh(geo, vcMat));
  } else if (type === 'beret') {
    const c = ['#7a1f1f', '#2a2a2a', '#3a4a6a'][L.seed % 3];
    const m = new THREE.Mesh(new THREE.SphereGeometry(hr * 1.15, 20, 10), col(c));
    m.scale.set(1, 0.35, 1);
    m.position.set(hr * 0.12, 0.03, -0.01);
    m.rotation.z = -0.2;
    g.add(m);
  } else if (type === 'bucket' || type === 'trilby') {
    const c = type === 'bucket' ? '#8a8a6a' : '#4a3f35';
    const pts = [new THREE.Vector2(hr * 1.6, 0), new THREE.Vector2(hr * 1.55, 0.012), new THREE.Vector2(hr * 1.05, 0.02),
      new THREE.Vector2(hr * 1.0, 0.11), new THREE.Vector2(hr * 0.7, 0.14), new THREE.Vector2(0, 0.135)];
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), col(c));
    m.material = stdMat(c, 0.95, { side: THREE.DoubleSide });
    m.position.y = -0.02;
    g.add(m);
    if (type === 'trilby') {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(hr * 1.03, hr * 1.04, 0.025, 24, 1, true), stdMat('#1b1b1b'));
      band.position.y = 0.015;
      g.add(band);
    }
  } else if (type === 'scarf') {
    const c = ['#a83b2e', '#3a5a8a', '#c9a23a', '#6a3a6a'][L.seed % 4];
    const geo = cachedShape('scarf' + c, [
      { t: 'ellipsoid', c: [0, 0.005, -0.012], r: [hr * 1.12, hr * 1.12, hr * 1.1], mat: 'c' },
      { t: 'ellipsoid', c: [0, -hr * 1.05, -hr * 0.2], r: [hr * 0.35, hr * 0.25, hr * 0.3], mat: 'c', k: 0.04 },
      { t: 'ellipsoid', c: [0, -hr * 0.2, hr * 0.6], r: [hr * 0.92, hr * 0.9, hr * 0.75], sub: true, k: 0.02 },
    ], { c: hex(c) }, 0.007);
    const m = new THREE.Mesh(geo, vcMat);
    m.position.y = -hr * 0.12;
    g.add(m);
  } else if (type === 'officer') {
    const pts = [new THREE.Vector2(hr * 0.95, 0), new THREE.Vector2(hr * 1.0, 0.07), new THREE.Vector2(hr * 1.45, 0.12), new THREE.Vector2(hr * 1.4, 0.15), new THREE.Vector2(0, 0.14)];
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), stdMat('#2b3a2c', 0.8));
    g.add(m);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(hr * 1.0, hr * 0.96, 0.05, 28), stdMat('#8a1f1f', 0.7));
    band.position.y = 0.03;
    g.add(band);
    const visor = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.9, 20, 8, 0, Math.PI * 2, 0, 0.6), stdMat('#111', 0.3));
    visor.scale.set(1, 0.25, 0.9);
    visor.position.set(0, 0.0, hr * 0.38);
    visor.rotation.x = 0.35;
    g.add(visor);
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.02, 12), stdMat('#d8b24a', 0.3, { metalness: 0.8 }));
    badge.position.set(0, 0.07, hr * 1.02);
    g.add(badge);
  }
  return g;
}

let charSeq = 0;

export class Character {
  // sync: mesh on this thread right away (portraits); otherwise the body is meshed in the
  // worker pool and swapped in when ready (this.ready)
  constructor(look, { sync = false } = {}) {
    this.look = look;
    this.id = ++charSeq;
    this.group = new THREE.Group();
    this.group.name = 'character';
    const L = look;
    this.initAnim();
    const model = L.model && getModel(L.model);
    if (model) { this.buildModel(model); return; }
    const { prims, hc, hr } = buildPrims(L);
    this.headCenter = hc;
    this.headRadius = hr;
    const palette = {
      skin: hex(L.skin),
      blush: hex(new THREE.Color(L.skin).lerp(new THREE.Color('#e07a70'), 0.18).getHexString().padStart(7, '#')),
      nose: hex(new THREE.Color(L.skin).lerp(new THREE.Color('#d06a5a'), 0.22).getHexString().padStart(7, '#')),
      hair: hex(L.hair),
      top: hex(L.jacket || L.shirt),
      shirt: hex(L.shirt),
      jacket: hex(L.jacket || L.shirt),
      pants: hex(L.pants),
      skirt: hex(L.pants === '#2a2a2a' ? '#6a3a3a' : L.pants),
      shoe: hex(L.shoes),
      belt: hex('#2a1e15'),
      collar: hex(L.jacket ? L.shirt : new THREE.Color(L.shirt).multiplyScalar(0.85).getHexString().padStart(7, '#')),
      button: hex('#e8e0c8'),
    };
    const { bones, list } = makeSkeleton(L);
    this.bones = bones;
    palette.skin = palette.skin.map((v) => Math.min(1, v * 1.12));
    // faces are seen up close: always full detail, even on phones
    const mopts = { cell: 0.021, palette, bones: BONE_INDEX, colorNoise: 0.03, aoStep: 0.03, detail: 1 };
    const geo = sync ? meshShape(prims, mopts) : placeholderGeo();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
    const mesh = new THREE.SkinnedMesh(geo, mat);
    this.ready = sync ? Promise.resolve() : meshAsync(prims, mopts).then((g) => {
      if (this.disposed) { g.dispose(); return; }
      mesh.geometry.dispose();
      mesh.geometry = g;
      mesh.boundingSphere = mesh.boundingBox = null; // recomputed for raycasts
    });
    mesh.add(bones.root);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(list));
    this.hipsBaseY = bones.hips.position.y;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    this.mesh = mesh;
    this.group.add(mesh);
    // face parts parented to head bone (positions relative to head bone)
    const headBoneWorld = new THREE.Vector3(0, 1.42 * L.height, 0.01);
    const rel = (x, y, z) => new THREE.Vector3(x, y, z).sub(headBoneWorld);
    const head = bones.head;
    this.eyes = [];
    for (const sx of [-1, 1]) {
      const eg = new THREE.Group();
      const es = 0.0185 * L.eyeSize;
      const white = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMat);
      white.scale.set(es, es * 1.12, es * 0.8);
      eg.add(white);
      const pupil = new THREE.Mesh(pupilGeo, stdMat(L.eyes, 0.2));
      pupil.scale.set(es * 0.62, es * 0.68, es * 0.32);
      pupil.position.z = es * 0.66;
      eg.add(pupil);
      const shine = new THREE.Mesh(pupilGeo, stdMat('#ffffff', 0.1, { emissive: 0xffffff, emissiveIntensity: 0.6 }));
      shine.scale.setScalar(es * 0.13);
      shine.position.set(es * 0.18, es * 0.22, es * 0.86);
      eg.add(shine);
      eg.position.copy(rel(sx * 0.05, hc[1] + hr * 0.12, hc[2] + hr * 0.86));
      head.add(eg);
      this.eyes.push(eg);
      // upper eyelid (skin coloured) gives a sleepy, friendly look
      const lid = new THREE.Mesh(lidGeo, stdMat(L.skin, 0.75));
      lid.scale.set(es * 1.12, es * 1.18, es * 1.0);
      lid.rotation.x = 0.3 + (L.old ? 0.25 : 0) + (L.seed % 3) * 0.12;
      lid.position.copy(eg.position);
      head.add(lid);
      (this.lids ||= []).push(lid);
      // eyebrow
      const bw = cachedShape('brow' + L.hair + Math.round(L.brows * 10), [
        { t: 'capsule', a: [-0.024, 0, 0], b: [0.024, 0.004, -0.004], ra: 0.0075 * L.brows, rb: 0.006 * L.brows, mat: 'h' },
      ], { h: hex(L.hair) }, 0.003);
      const brow = new THREE.Mesh(bw, vcMat);
      brow.position.copy(rel(sx * 0.052, hc[1] + hr * 0.42, hc[2] + hr * 0.88));
      brow.scale.x = sx;
      brow.rotation.z = sx * -0.12;
      head.add(brow);
      (this.brows ||= []).push(brow);
    }
    {
      const mouth = new THREE.Mesh(mouthGeo, stdMat('#5a2a24', 0.6));
      mouth.position.copy(rel(0, hc[1] - hr * 0.55, hc[2] + hr * 0.9));
      head.add(mouth);
      this.mouth = mouth;
    }
    if (L.mustache !== 'none') {
      const m = new THREE.Mesh(mustacheGeo(L.mustache, L.hair), vcMat);
      m.position.copy(rel(0, hc[1] - hr * 0.36, hc[2] + hr * 0.98));
      head.add(m);
    }
    if (L.glasses) {
      const gm = stdMat('#222', 0.4, { metalness: 0.5 });
      const gl = new THREE.Group();
      for (const sx of [-1, 1]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.004, 6, 20), gm);
        ring.position.x = sx * 0.05;
        gl.add(ring);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.027, 16), new THREE.MeshStandardMaterial({ color: 0xaaccdd, transparent: true, opacity: 0.25, roughness: 0.05 }));
        lens.position.x = sx * 0.05;
        gl.add(lens);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, hr * 1.0), gm);
        arm.position.set(sx * hr * 0.93, 0, -hr * 0.5);
        gl.add(arm);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.004), gm);
      gl.add(bridge);
      gl.position.copy(rel(0, hc[1] + hr * 0.12, hc[2] + hr * 0.98));
      head.add(gl);
    }
    if (L.hat && L.hat !== 'none') {
      const h = hatMesh(L.hat, L, hr);
      h.position.copy(rel(0, hc[1] + hr * 0.58, hc[2] - hr * 0.02));
      if (L.hat === 'scarf') h.position.copy(rel(0, hc[1] + hr * 0.1, hc[2] - hr * 0.03));
      head.add(h);
      this.hat = h;
    }
  }

  initAnim() {
    this.state = 'stand';
    this.t = Math.random() * 10;
    this.walkPhase = 0;
    this.speed = 0;
    this.lookTarget = null;
    this.handOut = 0; // 0..1 blend of arm reaching out of window
    this.talk = 0;
    this.blinkT = 2 + Math.random() * 3;
    this.mood = 0; // -1 angry .. 1 happy (brow tilt)
    this.reaction = null;
    this.reactionT = 0;
    this.eyes = [];
    this.rest = null;
    this._v = new THREE.Vector3();
    this._q = new THREE.Quaternion();
  }

  // sculpted model: shared geometry and material, a skeleton of its own
  buildModel(model) {
    const info = model.info, part = model.parts.body[0];
    const { bones, list } = makeSkeleton(this.look, info.joints);
    this.bones = bones;
    this.headCenter = info.head.c;
    this.headRadius = info.head.r;
    this.rest = info.rest;
    const mesh = new THREE.SkinnedMesh(part.geometry, part.material);
    mesh.add(bones.root);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(list));
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    this.shared = true;
    this.mesh = mesh;
    this.hipsBaseY = bones.hips.position.y;
    this.group.add(mesh);
    this.ready = Promise.resolve();
  }

  setState(s) { this.state = s; }
  react(type, dur = 1.2) { this.reaction = type; this.reactionT = dur; }

  update(dt, camPos) {
    this.t += dt;
    const B = this.bones;
    const t = this.t;
    // reset
    for (const b of Object.values(B)) b.rotation.set(0, 0, 0);
    B.root.position.set(0, 0, 0);
    B.hips.position.y = this.hipsBaseY;
    const breathe = Math.sin(t * 1.6) * 0.02;
    B.chest.rotation.x = breathe;
    const st = this.state;
    if (st === 'walk' || st === 'run') {
      const amp = st === 'run' ? 0.9 : 0.55;
      this.walkPhase += dt * (st === 'run' ? 10 : 6.5) * Math.max(0.4, this.speed / 1.4);
      const p = this.walkPhase;
      B.thighL.rotation.x = -Math.sin(p) * amp;
      B.thighR.rotation.x = Math.sin(p) * amp;
      B.shinL.rotation.x = Math.max(0, Math.sin(p + 1.4)) * amp * 1.3;
      B.shinR.rotation.x = Math.max(0, -Math.sin(p + 1.4)) * amp * 1.3;
      B.footL.rotation.x = -Math.sin(p) * 0.2;
      B.footR.rotation.x = Math.sin(p) * 0.2;
      B.upperArmL.rotation.x = Math.sin(p) * amp * 0.8;
      B.upperArmR.rotation.x = -Math.sin(p) * amp * 0.8;
      B.foreArmL.rotation.x = -0.35;
      B.foreArmR.rotation.x = -0.35;
      B.hips.position.y = this.hipsBaseY + Math.abs(Math.cos(p)) * 0.035;
      B.hips.rotation.y = Math.sin(p) * 0.12;
      B.chest.rotation.y = -Math.sin(p) * 0.15;
      B.hips.rotation.z = Math.cos(p) * 0.04;
      if (st === 'run') B.spine.rotation.x = 0.18;
    } else if (st === 'sit') {
      B.thighL.rotation.x = -1.45; B.thighR.rotation.x = -1.45;
      B.shinL.rotation.x = 1.35; B.shinR.rotation.x = 1.35;
      B.thighL.rotation.z = 0.06; B.thighR.rotation.z = -0.06;
      B.upperArmL.rotation.x = -0.55; B.upperArmR.rotation.x = -0.55;
      B.foreArmL.rotation.x = -0.75; B.foreArmR.rotation.x = -0.75;
      B.upperArmL.rotation.z = 0.12; B.upperArmR.rotation.z = -0.12;
    } else if (st === 'cuffed') {
      B.upperArmL.rotation.x = 0.45; B.upperArmR.rotation.x = 0.45;
      B.upperArmL.rotation.z = -0.1; B.upperArmR.rotation.z = 0.1;
      B.foreArmL.rotation.y = -1.0; B.foreArmR.rotation.y = 1.0;
      B.foreArmL.rotation.x = -0.6; B.foreArmR.rotation.x = -0.6;
      B.head.rotation.x = 0.25;
      B.spine.rotation.x = 0.08;
    } else {
      // idle stand sway
      B.hips.rotation.z = Math.sin(t * 0.7) * 0.02;
      B.upperArmL.rotation.z = -0.12 + Math.sin(t * 1.1) * 0.02;
      B.upperArmR.rotation.z = 0.12 - Math.sin(t * 1.1) * 0.02;
      B.foreArmL.rotation.x = -0.15; B.foreArmR.rotation.x = -0.15;
    }
    // arm out of the window (left arm), passing documents
    if (this.handOut > 0.001) {
      const h = this.handOut;
      B.upperArmL.rotation.x = B.upperArmL.rotation.x * (1 - h) + -1.25 * h;
      B.upperArmL.rotation.z = B.upperArmL.rotation.z * (1 - h) + 1.05 * h;
      B.foreArmL.rotation.x = B.foreArmL.rotation.x * (1 - h) + -0.25 * h;
      B.foreArmL.rotation.z = 0.25 * h;
      B.chest.rotation.y = 0.25 * h;
    }
    // talking: head bob
    if (this.talk > 0) {
      this.talk -= dt;
      B.head.rotation.x += Math.sin(t * 13) * 0.05;
      B.head.rotation.z += Math.sin(t * 7) * 0.04;
    }
    // reactions
    if (this.reaction) {
      this.reactionT -= dt;
      const k = clamp(this.reactionT, 0, 1);
      if (this.reaction === 'angry') {
        B.upperArmR.rotation.x = -1.6 * k; B.foreArmR.rotation.x = -0.8 * k;
        B.head.rotation.x += Math.sin(t * 20) * 0.08 * k;
      } else if (this.reaction === 'happy') {
        B.upperArmR.rotation.x = -2.6 * k; B.upperArmR.rotation.z = -0.3 * k;
        B.foreArmR.rotation.x = -0.3 * k + Math.sin(t * 14) * 0.3 * k;
      } else if (this.reaction === 'shock') {
        B.upperArmL.rotation.z = 1.2 * k; B.upperArmR.rotation.z = -1.2 * k;
        B.foreArmL.rotation.x = -1.2 * k; B.foreArmR.rotation.x = -1.2 * k;
        B.spine.rotation.x = -0.15 * k;
      } else if (this.reaction === 'shrug') {
        B.upperArmL.rotation.z = 0.5 * k; B.upperArmR.rotation.z = -0.5 * k;
        B.foreArmL.rotation.x = -1.3 * k; B.foreArmR.rotation.x = -1.3 * k;
        B.foreArmL.rotation.y = 0.6 * k; B.foreArmR.rotation.y = -0.6 * k;
        B.head.rotation.z += 0.2 * k;
      }
      if (this.reactionT <= 0) this.reaction = null;
    }
    // the model's arms are sculpted raised: lower them to the pose the animation starts from
    if (this.rest) for (const k in this.rest) B[k].rotation.z += this.rest[k];
    // head look-at (yaw/pitch, limited)
    if (camPos && this.lookTarget !== false) {
      const tgt = this.lookTarget || camPos;
      this.group.updateMatrixWorld();
      const hp = this._v.setFromMatrixPosition(B.head.matrixWorld);
      const d = tgt.clone().sub(hp);
      const inv = this._q.copy(this.group.getWorldQuaternion(new THREE.Quaternion())).invert();
      d.applyQuaternion(inv);
      const yaw = clamp(Math.atan2(d.x, d.z) - B.chest.rotation.y - B.spine.rotation.y, -1.1, 1.1);
      const pitch = clamp(-Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.5, 0.5);
      const cur = this._look || (this._look = { y: 0, p: 0 });
      cur.y += (yaw - cur.y) * Math.min(1, dt * 5);
      cur.p += (pitch - cur.p) * Math.min(1, dt * 5);
      B.head.rotation.y += cur.y * 0.75;
      B.neck.rotation.y += cur.y * 0.25;
      B.head.rotation.x += cur.p;
    }
    // blinking
    this.blinkT -= dt;
    const blink = this.blinkT < 0.12 && this.blinkT > 0 ? 0.1 : 1;
    if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 4;
    for (const e of this.eyes) e.scale.y = blink;
    if (this.lids) for (const l of this.lids) l.visible = blink === 1;
    if (this.mouth) {
      const m = this.reaction === 'angry' ? -1 : this.reaction === 'happy' ? 1 : this.mood;
      this.mouth.scale.y = (m >= 0 ? 1 : -1) * (0.6 + Math.abs(m) * 0.8) * (this.talk > 0 ? 1 + Math.abs(Math.sin(this.t * 16)) * 1.5 : 1);
    }
    // brows by mood
    if (this.brows) {
      const m = this.reaction === 'angry' ? -1 : this.reaction === 'shock' ? 1.2 : this.mood;
      this.brows.forEach((b, i) => {
        const sx = i === 0 ? -1 : 1;
        b.rotation.z = sx * (-0.12 + m * 0.25);
      });
    }
  }

  dispose() {
    this.disposed = true;
    if (this.shared) { this.mesh.skeleton.dispose(); return; }
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// Off-thread-ish generation: build characters during idle frames.
export class CharacterPool {
  constructor() { this.ready = []; this.wanted = 0; }
  request(n) { this.wanted = Math.max(this.wanted, n); }
  tick() {
    if (this.ready.length < this.wanted) {
      const look = randomLook((Math.random() * 1e9) | 0);
      this.ready.push(new Character(look));
    }
  }
  take(lookOverrides) {
    if (lookOverrides) return new Character(randomLook((Math.random() * 1e9) | 0, lookOverrides));
    return this.ready.shift() || new Character(randomLook((Math.random() * 1e9) | 0));
  }
}
