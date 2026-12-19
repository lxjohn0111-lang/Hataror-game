// Vehicles: sculpted models (or SDF bodies as a fallback) with opening lids, spinning wheels,
// plates, lights and search spots for hidden compartments.
import * as THREE from 'three';
import { meshShape, meshAsync, hex } from './sdf.js';
import { plateTex, woodTex, tarpTex, uvMarkTex, signTex } from './textures.js';
import { rbox } from './geom.js';
import { G } from './core.js';
import { clamp, damp } from './util.js';
import { loadModel, getModel } from './models.js';

export const PAINTS = [
  { name: 'Red', hex: '#a3302a' }, { name: 'Cream', hex: '#e3d6b4' }, { name: 'Blue', hex: '#5f8fb8' },
  { name: 'Olive', hex: '#6f7442' }, { name: 'Orange', hex: '#d0782c' }, { name: 'White', hex: '#e8e6df' },
  { name: 'Mint', hex: '#86bc9c' }, { name: 'Brown', hex: '#6b4a32' }, { name: 'Yellow', hex: '#ddb43a' },
  { name: 'Navy', hex: '#2d3e63' }, { name: 'Grey', hex: '#8a8d8f' }, { name: 'Plum', hex: '#7a4466' },
];

// Body specs. Local frame: +Z forward, +X = driver side (left-hand drive), y up, ground at 0.
// The numbers match the sculpted models in public/models; the SDF bodies are a fallback.
const CAR = { kind: 'car', bot: 0.26, chrome: true };
const VAN = { kind: 'van', body: 'van', W: 0.89, zFront: 2.0, zBack: -2.0, bot: 0.3, belt: 1.22, roof: 2.19, zWs: 1.72, zRf: 1.2, zRr: -1.75, zRg: -1.9, axF: 1.073, axR: -1.073, R: 0.325, chrome: false };
const TRUCK = { kind: 'truck', body: 'truck', W: 1.12, bot: 0.68, belt: 1.82, roof: 2.55, zFront: 3.0, zBack: 0.6, zWs: 1.92, zRf: 1.58, zRr: 0.7, zRg: 0.65, axF: 1.835, axR: -1.239, R: 0.51, bedBack: -2.99, chrome: false };
export const VTYPES = {
  kometa: { ...CAR, label: 'Kometa 1100', body: 'hatch', W: 0.69, zFront: 1.435, zBack: -1.435, bot: 0.25, belt: 0.97, roof: 1.47, zWs: 0.68, zRf: 0.32, zRr: -1.0, zRg: -1.2, axF: 0.858, axR: -0.938, R: 0.297 },
  volna: { ...CAR, label: 'Volna 24', body: 'sedan', W: 0.94, zFront: 2.3, zBack: -2.3, bot: 0.3, belt: 1.03, roof: 1.58, zWs: 0.96, zRf: 0.52, zRr: -1.1, zRg: -1.52, axF: 1.506, axR: -1.221, R: 0.336 },
  tundra: { ...CAR, label: 'Tundra Estate', body: 'wagon', W: 0.85, zFront: 2.1, zBack: -2.1, bot: 0.3, belt: 1.06, roof: 1.58, zWs: 0.97, zRf: 0.5, zRr: -1.68, zRg: -1.95, axF: 1.395, axR: -1.353, R: 0.357, rack: true },
  bubo: { ...VAN, label: 'Bubo Minibus' },
  police: { ...VAN, label: 'Border Guard Van', police: true },
  mamut: { ...TRUCK, label: 'Mamut Tarp Truck', bed: 'tarp' },
  kasten: { ...TRUCK, label: 'Kasten Box Truck', bed: 'box' },
  comet: { ...CAR, label: 'Golden Comet', body: 'convertible', W: 0.97, zFront: 2.6, zBack: -2.6, bot: 0.3, belt: 1.1, roof: 1.3, zWs: 0.92, zRf: 0.62, zRr: -0.9, zRg: -1.05, axF: 1.7, axR: -1.25, R: 0.398 },
};

// Which sculpted model each type uses, and where things sit on it (measured on the models).
// seat: driver hip; win: z of the driver's window; bench: [z, cushion top]; glove: passenger
// glovebox; head: [x, y, z, r] lamp glass; tail: [x, y, z, w, h]; plates: [x, y, z, width];
// glass: panes for openings the model left empty, as [base x, y, z, top x, y, z].
const MODEL = { kometa: 'kometa', volna: 'volna', tundra: 'tundra', bubo: 'bubo', police: 'bubo', mamut: 'truck', kasten: 'truck', comet: 'comet' };
const VAN_FIT = {
  seat: [0.32, 1.0, 0.7], win: 0.98, bench: [0.15, 0.68], floor: 0.31, bumper: 0.4, glove: [-0.32, 1.12, 1.35],
  cargo: { y: 0.4, x0: -0.7, x1: 0.7, z0: -1.84, z1: -1.58, h: 0.9 }, lid: { open: 1.3, spot: [0, 1.4, -1.97], size: [1.7, 1.3, 0.25] },
  head: [[0.66, 0.69, 1.865, 0.072]], tail: [[0.58, 1.06, -1.918, 0.07, 0.07]], plates: [[0, 0.39, 2.006, 0.4], [0, 0.56, -1.912, 0.36]],
};
const TRUCK_FIT = {
  seat: [0.45, 1.48, 1.1], win: 1.3, bench: [1.2, 1.42], floor: 1.1, bumper: 0.78, glove: [-0.45, 1.4, 1.74],
  bed: { y: 1.63, z0: -2.97, z1: 0.35, w: 1.2, h: 1.6 },
  head: [[0.58, 1.12, 2.815, 0.09]], tail: [[1.02, 1.3, -2.995, 0.16, 0.08]], plates: [[0, 0.78, 3.006, 0.4], [0, 1.33, -2.996, 0.4]],
  glass: [[0.92, 1.8, 1.89, 0.88, 2.44, 1.62]],
};
const FIT = {
  kometa: {
    seat: [0.25, 0.65, -0.15], win: 0.15, bench: [-0.85, 0.62], floor: 0.36, bumper: 0.47, glove: [-0.25, 0.85, 0.4],
    cargo: { y: 0.39, x0: -0.46, x1: 0.46, z0: -1.34, z1: -1.12, h: 0.5 }, lid: { open: 1.3, spot: [0, 1.05, -1.42], size: [1.3, 0.9, 0.25] },
    head: [[0.47, 0.78, 1.312, 0.07]], tail: [[0.6, 0.77, -1.352, 0.06, 0.14]], plates: [[0, 0.45, 1.43, 0.36], [0, 0.5, -1.43, 0.36]],
  },
  volna: {
    seat: [0.4, 0.67, 0.12], win: 0.37, bench: [-0.65, 0.65], floor: 0.32, bumper: 0.5, glove: [-0.4, 0.9, 0.69],
    cargo: { y: 0.38, x0: -0.6, x1: 0.6, z0: -2.02, z1: -1.62, h: 0.6 }, lid: { open: 1.15, spot: [0, 1.04, -1.88], size: [1.6, 0.25, 0.72] },
    head: [[0.48, 0.77, 2.205, 0.068], [0.71, 0.77, 2.2, 0.068]], tail: [[0.68, 0.78, -2.212, 0.12, 0.14]], plates: [[0, 0.43, 2.268, 0.4], [0, 0.765, -2.218, 0.4]],
    glass: [[0.8, 1.04, 0.94, 0.72, 1.51, 0.54], [0.8, 1.08, -1.5, 0.72, 1.52, -1.1]],
  },
  tundra: {
    seat: [0.35, 0.75, 0.08], win: 0.35, bench: [-0.65, 0.68], floor: 0.35, bumper: 0.5, glove: [-0.35, 0.95, 0.6],
    cargo: { y: 0.72, x0: -0.66, x1: 0.66, z0: -1.85, z1: -1.2, h: 0.75 }, lid: { open: 1.3, spot: [0, 1.1, -2.07], size: [1.6, 0.95, 0.25] },
    head: [[0.68, 0.78, 1.966, 0.072]], tail: [[0.68, 0.78, -2.052, 0.13, 0.12]], plates: [[0, 0.42, 2.08, 0.4], [0, 0.77, -2.032, 0.36]],
    glass: [[0.78, 1.05, 0.95, 0.71, 1.5, 0.53]],
  },
  bubo: VAN_FIT,
  police: VAN_FIT,
  mamut: TRUCK_FIT,
  kasten: TRUCK_FIT,
  comet: {
    seat: [0.35, 0.76, 0.02], win: 0.3, bench: [-0.45, 0.5], floor: 0.43, bumper: 0.5, glove: [-0.35, 1.0, 0.6],
    head: [[0.78, 0.89, 2.425, 0.095]], tail: [[0.88, 0.87, -2.402, 0.07, 0.17]], plates: [[0, 0.45, 2.582, 0.4], [0, 0.49, -2.556, 0.4]],
    glass: [[0.75, 1.2, 0.9, 0.62, 1.5, 0.66]],
  },
};
export const CIVIL_TYPES = ['kometa', 'volna', 'tundra', 'bubo', 'mamut', 'kasten'];

function derived(S) {
  const d = {};
  d.floorLow = S.bot + 0.07;
  d.floorHigh = S.R * 2 + 0.13;
  d.floor = S.kind === 'car' ? d.floorLow : d.floorHigh;
  d.zSeat = S.zWs - (S.kind === 'truck' ? 0.72 : S.kind === 'van' ? 0.62 : 0.95);
  if (S.body === 'convertible') d.zSeat = S.zWs - 0.85;
  d.zB = d.zSeat - 0.24;
  d.sx = S.W * 0.43;
  d.cabFront = S.zWs - 0.02;
  if (S.kind === 'car') {
    d.cabBack = Math.max(S.axR + S.R + 0.08, S.body === 'sedan' || S.body === 'convertible' ? S.zRg - 0.1 : -9);
  } else d.cabBack = S.zBack + 0.08;
  d.zBench = S.kind === 'car' ? d.cabBack + 0.32 : S.kind === 'van' ? d.zSeat - 1.0 : null;
  d.zBench2 = S.kind === 'van' ? d.zSeat - 1.95 : null;
  return d;
}

// ---------------------------------------------------------------- body prims
function bodyPrims(S, D) {
  const P = [];
  const { W, bot, belt, roof, zFront, zBack, zWs, zRf, zRr, zRg } = S;
  const truck = S.kind === 'truck';
  const stripeY = bot + (S.kind === 'van' ? 0.42 : 0.3);
  // height bands (plain data so the job can be posted to a mesher worker)
  const lowerMat = { base: 'paint', bands: [[-1e9, bot + 0.055, 'trim']] };
  if (!truck) lowerMat.bands.push([stripeY - 0.017, stripeY + 0.017, S.police ? 'stripe' : S.chrome ? 'chrome' : 'trim']);
  if (!truck) {
    P.push({ t: 'box', c: [0, (bot + belt) / 2, (zFront + zBack) / 2], h: [W, (belt - bot) / 2, (zFront - zBack) / 2], r: S.kind === 'van' ? 0.16 : 0.14, mat: lowerMat, k: 0.02 });
    // sloped hood
    const hz = (zWs + zFront) / 2 + 0.15, hl = (zFront - zWs) / 2 + 0.4;
    const slope = S.kind === 'van' ? 0.16 : 0.06;
    P.push({ t: 'box', sub: true, c: [0, belt - 0.035 + 0.3, hz], h: [W + 0.2, 0.3, hl], rx: slope, r: 0.0, k: 0.06 });
  } else {
    // truck cab block + narrower hood with fenders
    P.push({ t: 'box', c: [0, (bot + belt) / 2, (zWs - 0.05 + zBack) / 2], h: [W, (belt - bot) / 2, (zWs - 0.05 - zBack) / 2], r: 0.12, mat: lowerMat, k: 0.02 });
    P.push({ t: 'box', c: [0, (bot + 0.18 + belt - 0.12) / 2, (zWs + zFront) / 2], h: [W * 0.66, (belt - 0.12 - bot - 0.18) / 2, (zFront - zWs) / 2], r: 0.14, rx: 0.05, mat: 'paint', k: 0.06 });
    for (const sx of [-1, 1]) {
      P.push({ t: 'ellipsoid', c: [sx * (W - 0.16), S.R + 0.18, S.axF], r: [0.2, 0.34, 0.66], mat: 'paint', k: 0.05 });
    }
    // chassis rails + fuel tank
    P.push({ t: 'box', c: [0, 0.75, (zBack + S.bedBack) / 2 + 0.2], h: [0.46, 0.1, (zBack - S.bedBack) / 2 + 0.3], r: 0.03, mat: 'trim', k: 0.01 });
    P.push({ t: 'capsule', a: [W - 0.32, 0.72, 0.9], b: [W - 0.32, 0.72, 0.05], ra: 0.22, mat: 'chrome', k: 0.02 });
  }
  // bumpers
  const bm = S.chrome ? 'chrome' : 'bumper';
  P.push({ t: 'box', c: [0, bot + 0.1, zFront + 0.035], h: [W + 0.025, 0.075, 0.075], r: 0.06, mat: bm, k: 0.015 });
  if (!truck) P.push({ t: 'box', c: [0, bot + 0.1, zBack - 0.035], h: [W + 0.025, 0.075, 0.075], r: 0.06, mat: bm, k: 0.015 });
  // grille
  const gw = truck ? W * 0.55 : W * 0.56;
  const gy = truck ? (bot + belt) / 2 : bot + (S.kind === 'van' ? 0.42 : 0.33);
  const gh = truck ? 0.3 : 0.085;
  P.push({ t: 'box', c: [0, gy, zFront + 0.012], h: [gw, gh, 0.03], r: 0.02, mat: 'grille', k: 0.006 });
  // wheel wells
  for (const az of [S.axF, S.axR]) {
    if (truck && az === S.axR) continue;
    for (const sx of [-1, 1]) {
      P.push({ t: 'capsule', sub: true, a: [sx * (W + 0.5), S.R, az], b: [sx * (W - 0.32), S.R, az], ra: S.R + 0.055, k: 0.035 });
    }
  }
  // greenhouse
  if (S.body === 'convertible') {
    for (const sx of [-1, 1]) {
      P.push({ t: 'capsule', a: [sx * (W - 0.08), belt - 0.02, zWs], b: [sx * (W - 0.12), belt + 0.36, zWs - 0.22], ra: 0.03, mat: 'chrome', k: 0.02 });
      // tail fins
      P.push({ t: 'box', c: [sx * (W - 0.07), belt + 0.03, zBack + 0.45], h: [0.035, 0.1, 0.45], r: 0.03, rx: 0.12, mat: 'paint', k: 0.08 });
    }
    P.push({ t: 'capsule', a: [-(W - 0.12), belt + 0.36, zWs - 0.22], b: [W - 0.12, belt + 0.36, zWs - 0.22], ra: 0.03, mat: 'chrome', k: 0.02 });
  } else {
    const pin = 0.065, ptop = 0.11;
    for (const sx of [-1, 1]) {
      P.push({ t: 'capsule', a: [sx * (W - pin), belt - 0.03, zWs], b: [sx * (W - ptop), roof - 0.05, zRf], ra: 0.045, mat: 'paint', k: 0.035 });
      P.push({ t: 'capsule', a: [sx * (W - pin), belt - 0.03, D.zB], b: [sx * (W - ptop), roof - 0.05, D.zB - 0.04], ra: 0.042, mat: 'paint', k: 0.035 });
      P.push({ t: 'capsule', a: [sx * (W - pin), belt - 0.03, zRg], b: [sx * (W - ptop), roof - 0.05, zRr], ra: S.body === 'sedan' ? 0.075 : 0.05, mat: 'paint', k: 0.035 });
      if (S.kind === 'van') {
        P.push({ t: 'capsule', a: [sx * (W - pin), belt - 0.03, D.zB - 1.25], b: [sx * (W - ptop), roof - 0.05, D.zB - 1.25], ra: 0.04, mat: 'paint', k: 0.03 });
      }
      if (S.body === 'wagon') {
        P.push({ t: 'capsule', a: [sx * (W - pin), belt - 0.03, D.zB - 1.0], b: [sx * (W - ptop), roof - 0.05, D.zB - 1.0], ra: 0.045, mat: 'paint', k: 0.03 });
      }
    }
    P.push({ t: 'box', c: [0, roof - 0.045, (zRf + zRr) / 2], h: [W - 0.085, 0.045, (zRf - zRr) / 2 + 0.04], r: 0.04, mat: S.police ? 'paint2' : 'paint', k: 0.04 });
  }
  // cabin cavity (open at the belt line)
  const top = belt + 0.03;
  P.push({ t: 'box', sub: true, c: [0, (D.floor + top) / 2 + 0.02, (D.cabFront + D.cabBack) / 2], h: [W - 0.07, (top - D.floor) / 2 + 0.02, (D.cabFront - D.cabBack) / 2], r: 0.045, k: 0.012 });
  if (S.kind === 'car' && S.body !== 'sedan' && S.body !== 'convertible') {
    // cargo area above the rear axle
    P.push({ t: 'box', sub: true, c: [0, (D.floorHigh + top) / 2 + 0.02, (D.cabBack + 0.05 + zBack + 0.08) / 2], h: [W - 0.07, (top - D.floorHigh) / 2 + 0.02, (D.cabBack + 0.05 - zBack - 0.08) / 2], r: 0.04, k: 0.012 });
  }
  if (S.body === 'sedan') {
    const t0 = zBack + 0.16, t1 = zRg - 0.2;
    P.push({ t: 'box', sub: true, c: [0, (D.floorHigh - 0.05 + belt + 0.1) / 2, (t0 + t1) / 2], h: [W - 0.17, (belt + 0.1 - D.floorHigh + 0.05) / 2, (t1 - t0) / 2], r: 0.04, k: 0.01 });
  }
  // interior: dashboard, carpet, door cards
  P.push({ t: 'box', post: true, c: [0, belt - 0.07, zWs - 0.15], h: [W - 0.07, 0.12, 0.17], r: 0.07, mat: 'dash', k: 0.03 });
  P.push({ t: 'box', post: true, c: [0, D.floor + 0.012, (D.cabFront + D.cabBack) / 2], h: [W - 0.08, 0.02, (D.cabFront - D.cabBack) / 2 - 0.01], r: 0.01, mat: 'carpet', k: 0.0 });
  for (const sx of [-1, 1]) {
    P.push({ t: 'box', post: true, c: [sx * (W - 0.085), (D.floor + belt) / 2 + 0.04, (D.cabFront + D.cabBack) / 2 - 0.02], h: [0.02, (belt - D.floor) / 2 - 0.04, (D.cabFront - D.cabBack) / 2 - 0.06], r: 0.015, mat: 'card', k: 0.01 });
  }
  // mirrors
  for (const sx of [-1, 1]) {
    P.push({ t: 'capsule', a: [sx * (W - 0.02), belt + 0.02, zWs - 0.08], b: [sx * (W + 0.1), belt + 0.08, zWs - 0.06], ra: 0.018, mat: 'trim', k: 0.02 });
    P.push({ t: 'ellipsoid', c: [sx * (W + 0.13), belt + 0.1, zWs - 0.07], r: [0.06, 0.045, 0.03], mat: 'trim', k: 0.02 });
  }
  return P;
}

function seatPrims(S, D) {
  const P = [];
  const seat = (x, z, w = 0.21) => {
    const f = D.floor;
    P.push({ t: 'box', c: [x, f + 0.2, z + 0.02], h: [w, 0.065, 0.23], r: 0.06, mat: 'seat', k: 0.02 });
    P.push({ t: 'box', c: [x, f + 0.56, z - 0.22], h: [w - 0.01, 0.3, 0.055], r: 0.055, rx: -0.18, mat: 'seat', k: 0.04 });
    P.push({ t: 'box', c: [x, f + 0.2, z + 0.02], h: [w * 0.55, 0.075, 0.2], r: 0.05, mat: 'seat2', k: 0.02, prio: 0.004 });
    if (w < 0.3) P.push({ t: 'box', c: [x, f + 0.95, z - 0.3], h: [0.12, 0.075, 0.045], r: 0.04, rx: -0.18, mat: 'seat', k: 0.02 });
  };
  if (S.kind === 'truck') seat(0, D.zSeat, S.W - 0.12);
  else for (const sx of [-1, 1]) seat(sx * D.sx, D.zSeat);
  if (D.zBench != null && S.kind === 'car') seat(0, D.zBench, S.W - 0.14);
  if (S.kind === 'van') { seat(0, D.zBench, S.W - 0.12); seat(0, D.zBench2, S.W - 0.12); }
  return P;
}

const PALETTE = {
  paint: hex('#ffffff'), paint2: hex('#ffffff'), stripe: hex('#2e5e3a'),
  trim: hex('#2a2b2c'), chrome: hex('#c9cdd0'), bumper: hex('#3a3b3c'), grille: hex('#1c1d1e'),
  dash: hex('#3b3430'), carpet: hex('#3a3634'), card: hex('#7a6a58'),
  seat: hex('#7d5a44'), seat2: hex('#94704f'),
  wood: hex('#8a6440'), board: hex('#7a5a3a'), tarp: hex('#55603f'), box: hex('#e6e2d6'), rib: hex('#3a3b3c'),
};

// ------------------------------------------------------------- shared materials
function vehicleMaterial(paintHex) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 });
  const u = { uPaint: { value: new THREE.Color(paintHex) }, uDirt: { value: 0.15 }, uRust: { value: 0 }, uGloss: { value: 1 }, uMetal: { value: 0 } };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float paint;\nvarying float vPaint;\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;\nvLocal = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uPaint; uniform float uDirt, uRust, uGloss, uMetal; varying float vPaint; varying vec3 vLocal;
float vh3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
float vn3(vec3 p){ vec3 i=floor(p); vec3 f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(mix(vh3(i),vh3(i+vec3(1,0,0)),f.x),mix(vh3(i+vec3(0,1,0)),vh3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(vh3(i+vec3(0,0,1)),vh3(i+vec3(1,0,1)),f.x),mix(vh3(i+vec3(0,1,1)),vh3(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
 vec3 base = diffuseColor.rgb * mix(vec3(1.0), uPaint, vPaint);
 float nn = vn3(vLocal*2.7)*0.65 + vn3(vLocal*8.3)*0.35;
 float rust = smoothstep(0.62 - uRust*0.55, 0.66 - uRust*0.55, nn) * step(0.001, uRust) * vPaint;
 base = mix(base, vec3(0.40,0.21,0.11)*(0.65+0.6*vn3(vLocal*31.0)), rust);
 float dirt = smoothstep(0.85, 0.15, vLocal.y) * uDirt * (0.6 + 0.4*vn3(vLocal*6.0));
 base = mix(base, vec3(0.30,0.26,0.20), dirt);
 diffuseColor.rgb = base;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
 roughnessFactor = mix(roughnessFactor, mix(0.75, 0.28, uGloss), vPaint * (1.0 - rust)) + dirt * 0.4;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
 metalnessFactor = mix(metalnessFactor, uMetal, vPaint * (1.0 - rust));`);
  };
  m.customProgramCacheKey = () => 'vehiclePaint1';
  return m;
}

// add color (+paint mask) attributes to plain geometries so they work with the vehicle material
function colorize(geo, colorHex, paint = 0) {
  const n = geo.attributes.position.count;
  const c = new THREE.Color(colorHex);
  const C = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
  geo.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(n).fill(paint), 1));
  return geo;
}

// Material for the sculpted models. The albedo's alpha marks the factory paint: those texels
// carry a grey shade that is tinted with the car's colour. The second texture holds
// R = cabin interior, G = roughness, B = metalness.
const NOISE = `float vh3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
float vn3(vec3 p){ vec3 i=floor(p); vec3 f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(mix(vh3(i),vh3(i+vec3(1,0,0)),f.x),mix(vh3(i+vec3(0,1,0)),vh3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(vh3(i+vec3(0,0,1)),vh3(i+vec3(1,0,1)),f.x),mix(vh3(i+vec3(0,1,1)),vh3(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
function modelMaterial(src, paintHex, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ map: src.map, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap, roughness: 1, metalness: 1, side: THREE.DoubleSide });
  const u = opts.u || {
    uPaint: { value: new THREE.Color(paintHex) }, uDirt: { value: 0.15 }, uRust: { value: 0 }, uGloss: { value: 1 }, uMetal: { value: 0 },
    uWorn: { value: 0 }, uNoWW: { value: 0 }, uLivery: { value: opts.livery || null }, uLiv: { value: new THREE.Vector4(...(opts.liv || [0, 1, 0, 1])) },
  };
  m.userData.u = u;
  if (opts.wheel) m.defines = { ...m.defines, WHEEL: '' };
  if (opts.livery) m.defines = { ...m.defines, LIVERY: '' };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;\nvarying vec3 vNrmL;\n#ifdef WHEEL\nattribute float wr;\nvarying float vWr;\n#endif')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;\nvNrmL = normal;\n#ifdef WHEEL\nvWr = wr;\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uPaint; uniform float uDirt, uRust, uGloss, uMetal, uWorn, uNoWW; varying vec3 vLocal; varying vec3 vNrmL;
#ifdef LIVERY
uniform sampler2D uLivery; uniform vec4 uLiv;
#endif
#ifdef WHEEL
varying float vWr;
#endif
${NOISE}`)
      .replace('#include <map_fragment>', `
 vec4 tx = texture2D(map, vMapUv);
 float pm = tx.a;
 float inner = texture2D(roughnessMap, vRoughnessMapUv).r;
 vec3 base = tx.rgb * mix(vec3(1.0), uPaint, pm);
 float nn = vn3(vLocal*2.7)*0.65 + vn3(vLocal*8.3)*0.35;
 float rust = smoothstep(0.62 - uRust*0.55, 0.66 - uRust*0.55, nn) * step(0.001, uRust) * pm;
 base = mix(base, vec3(0.40,0.21,0.11)*(0.65+0.6*vn3(vLocal*31.0)), rust);
#ifdef LIVERY
 {
  float sd = vLocal.x < 0.0 ? 1.0 : -1.0;
  vec2 lu = vec2((vLocal.z - uLiv.x) / uLiv.y * sd + 0.5, (vLocal.y - uLiv.z) / uLiv.w + 0.5);
  if (lu.x > 0.0 && lu.x < 1.0 && lu.y > 0.0 && lu.y < 1.0) {
   vec4 lv = texture2D(uLivery, lu);
   base = mix(base, lv.rgb, lv.a * pm * smoothstep(0.45, 0.8, abs(vNrmL.x)));
  }
 }
#endif
 base = mix(base, vec3(0.16,0.13,0.10)*(0.6+0.8*vn3(vLocal*14.0)), uWorn * inner * 0.85);
#ifdef WHEEL
 {
  float hi = max(base.r, max(base.g, base.b)), lo = min(base.r, min(base.g, base.b));
  float ww = smoothstep(0.5, 0.58, vWr) * (1.0 - smoothstep(0.86, 0.93, vWr)) * smoothstep(0.25, 0.45, hi) * (1.0 - smoothstep(0.15, 0.35, (hi - lo) / max(hi, 1e-3))) * (1.0 - pm);
  base = mix(base, vec3(0.025), ww * uNoWW);
 }
#endif
 float dirt = smoothstep(0.85, 0.15, vLocal.y) * uDirt * (0.6 + 0.4*vn3(vLocal*6.0)) * (1.0 - inner);
 base = mix(base, vec3(0.30,0.26,0.20), dirt);
 diffuseColor.rgb *= base;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
 roughnessFactor = clamp(mix(roughnessFactor, mix(0.75, 0.22, uGloss), pm * (1.0 - rust)) + dirt * 0.4 + rust * 0.5, 0.04, 1.0);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
 metalnessFactor = mix(metalnessFactor, uMetal, pm * (1.0 - rust));`);
  };
  m.customProgramCacheKey = () => 'vehicleModel1' + (opts.wheel ? 'w' : '') + (opts.livery ? 'l' : '');
  return m;
}

const M = {};
function mats() {
  if (M.ready) return M;
  M.ready = true;
  M.glass = new THREE.MeshStandardMaterial({ color: 0x8fa6b0, roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 2.6 });
  M.tyre = new THREE.MeshStandardMaterial({ color: 0x1d1d1e, roughness: 0.92 });
  M.rim = new THREE.MeshStandardMaterial({ color: 0xb8bcbf, roughness: 0.3, metalness: 0.85 });
  M.rimPaint = new THREE.MeshStandardMaterial({ color: 0x3a3c3e, roughness: 0.5, metalness: 0.4 });
  M.whitewall = new THREE.MeshStandardMaterial({ color: 0xefeee8, roughness: 0.6 });
  M.chrome = new THREE.MeshStandardMaterial({ color: 0xd8dcdf, roughness: 0.18, metalness: 1.0 });
  M.head = new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xffe9b0, emissiveIntensity: 0.15, roughness: 0.1 });
  M.indicator = new THREE.MeshStandardMaterial({ color: 0xd88a2a, emissive: 0xd88a2a, emissiveIntensity: 0.1, roughness: 0.3 });
  M.dark = new THREE.MeshStandardMaterial({ color: 0x1b1c1d, roughness: 0.6 });
  M.wheel = new THREE.MeshStandardMaterial({ color: 0x202020, roughness: 0.45 });
  const wt = woodTex([150, 108, 66], 'crate'), tt = tarpTex([80, 92, 62], 'tarpv');
  M.wood = new THREE.MeshStandardMaterial({ map: wt.map, normalMap: wt.normalMap, roughness: 0.85 });
  M.tarp = new THREE.MeshStandardMaterial({ map: tt.map, normalMap: tt.normalMap, roughness: 0.95, side: THREE.DoubleSide });
  M.hit = new THREE.MeshBasicMaterial({ visible: false });
  M.headGlow = new THREE.MeshBasicMaterial({ color: 0xfff1cf, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  M.vcol = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  M.bedV = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  M.tarpV = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  M.lightbarRed = new THREE.MeshStandardMaterial({ color: 0x8a1010, emissive: 0xff2010, emissiveIntensity: 0.2, roughness: 0.3 });
  M.lightbarBlue = new THREE.MeshStandardMaterial({ color: 0x10308a, emissive: 0x2050ff, emissiveIntensity: 0.2, roughness: 0.3 });
  return M;
}

// ---------------------------------------------------------- per-type cache
// A type's geometry is described as mesh jobs, built synchronously or in mesher workers.
const typeCache = new Map();
const typePending = new Map();
function typeSpec(type, model = null) {
  const S = VTYPES[type];
  const D = derived(S);
  const palette = { ...PALETTE };
  if (S.police) palette.paint2 = hex('#f0efe9');
  if (model) {
    // sculpted body: only the truck's cargo body (tarp or box) is still meshed here
    const out = { S, D, model, fit: FIT[type] };
    const jobs = {};
    if (S.kind === 'truck') {
      const b = out.fit.bed, H = b.h, bc = (b.z0 + b.z1) / 2, bl = (b.z1 - b.z0) / 2;
      out.bed = { ...b, signY: b.y + H / 2 };
      if (S.bed === 'tarp') {
        jobs.tarpGeo = [[
          { t: 'box', c: [0, b.y + H / 2, bc], h: [b.w + 0.06, H / 2, bl + 0.02], r: 0.16, mat: 'tarp' },
          { t: 'box', sub: true, c: [0, b.y + (H - 0.12) / 2 - 0.03, bc - 0.3], h: [b.w, (H - 0.12) / 2 + 0.03, bl + 0.1], r: 0.1, k: 0.01 },
        ], { cell: 0.045, palette, ao: true, aoStep: 0.08, colorNoise: 0.04 }];
      } else {
        jobs.bedGeo = [[
          { t: 'box', c: [0, b.y + H / 2, bc], h: [b.w + 0.07, H / 2, bl + 0.02], r: 0.06, mat: 'box' },
          { t: 'box', sub: true, c: [0, b.y + H / 2 - 0.02, bc - 0.12], h: [b.w, H / 2 - 0.04, bl + 0.05], r: 0.04, k: 0.01 },
        ], { cell: 0.04, palette, ao: true, aoStep: 0.07, paintMats: [] }];
      }
    }
    return { out, jobs };
  }
  const jobs = {
    body: [bodyPrims(S, D), { cell: S.kind === 'truck' ? 0.04 : 0.032, palette, ao: true, aoStep: 0.05, paintMats: ['paint'], colorNoise: 0.015 }],
    seats: [seatPrims(S, D), { cell: 0.03, palette: S.body === 'convertible' ? { ...palette, seat: hex('#e9dcc0'), seat2: hex('#c8402e') } : palette, ao: true, aoStep: 0.04 }],
  };
  const out = { S, D };
  if (S.kind === 'truck') {
    const bz0 = S.bedBack, bz1 = S.zBack - 0.15;
    const bc = (bz0 + bz1) / 2, bl = (bz1 - bz0) / 2;
    const bedY = 1.12;
    const bedP = [
      { t: 'box', c: [0, bedY, bc], h: [S.W + 0.02, 0.06, bl], r: 0.02, mat: 'wood', k: 0.01 },
      { t: 'box', c: [0, bedY - 0.12, bc], h: [S.W - 0.05, 0.07, bl - 0.05], r: 0.02, mat: 'trim', k: 0.01 },
    ];
    for (const sx of [-1, 1]) {
      bedP.push({ t: 'ellipsoid', c: [sx * (S.W - 0.18), S.R + 0.12, S.axR], r: [0.28, 0.4, 0.75], mat: 'trim', k: 0.02 });
    }
    bedP.push({ t: 'capsule', sub: true, a: [-2, S.R, S.axR], b: [2, S.R, S.axR], ra: S.R + 0.06, k: 0.02 });
    out.bedY = bedY + 0.06;
    out.bed = { z0: bz0, z1: bz1, y: bedY + 0.06, w: S.W, h: 1.9, signY: bedY + 1.06 };
    if (S.bed === 'tarp') {
      for (const sx of [-1, 1]) bedP.push({ t: 'box', c: [sx * S.W, bedY + 0.32, bc], h: [0.035, 0.28, bl], r: 0.02, mat: 'board', k: 0.01 });
      bedP.push({ t: 'box', c: [0, bedY + 0.32, bz1 - 0.03], h: [S.W, 0.28, 0.035], r: 0.02, mat: 'board', k: 0.01 });
      jobs.bedGeo = [bedP, { cell: 0.04, palette, ao: true, aoStep: 0.06 }];
      const tarpP = [
        { t: 'box', c: [0, bedY + 1.0, bc], h: [S.W + 0.06, 0.95, bl + 0.02], r: 0.16, mat: 'tarp' },
        { t: 'box', sub: true, c: [0, bedY + 0.9, bc - 0.3], h: [S.W - 0.0, 0.93, bl + 0.1], r: 0.1, k: 0.01 },
      ];
      jobs.tarpGeo = [tarpP, { cell: 0.045, palette, ao: true, aoStep: 0.08, colorNoise: 0.04 }];
      out.tarpTopY = bedY + 1.95;
    } else {
      bedP.push({ t: 'box', c: [0, bedY + 1.0, bc], h: [S.W + 0.07, 0.95, bl + 0.02], r: 0.06, mat: 'box' });
      bedP.push({ t: 'box', sub: true, c: [0, bedY + 0.98, bc - 0.12], h: [S.W - 0.0, 0.91, bl + 0.05], r: 0.04, k: 0.01 });
      jobs.bedGeo = [bedP, { cell: 0.04, palette, ao: true, aoStep: 0.07, paintMats: [] }];
    }
  }
  return { out, jobs };
}

function buildType(type) {
  if (typeCache.has(type)) return typeCache.get(type);
  const { out, jobs } = typeSpec(type, (MODEL[type] && getModel(MODEL[type])) || null);
  for (const k in jobs) out[k] = meshShape(...jobs[k]);
  typeCache.set(type, out);
  return out;
}

export function typeReady(type) { return typeCache.has(type); }

// Build a type's geometry in the mesher workers; resolves when it is ready.
export function buildTypeAsync(type, prio = 0) {
  if (typeCache.has(type)) return Promise.resolve(typeCache.get(type));
  if (typePending.has(type)) return typePending.get(type);
  const name = MODEL[type];
  // the sculpted model if it loads, the SDF body otherwise
  const model = name ? loadModel(name).catch((e) => { console.warn(`model ${name}:`, e); return null; }) : Promise.resolve(null);
  const p = model.then((m) => {
    const { out, jobs } = typeSpec(type, m);
    const keys = Object.keys(jobs);
    return Promise.all(keys.map((k) => meshAsync(...jobs[k], prio))).then((geos) => {
      keys.forEach((k, i) => { out[k] = geos[i]; });
      if (!typeCache.has(type)) typeCache.set(type, out);
      typePending.delete(type);
      return typeCache.get(type);
    });
  });
  typePending.set(type, p);
  return p;
}


// --------------------------------------------------------- shared geometries
const GEO = {};
function wheelGeos(R) {
  const key = 'w' + R;
  if (GEO[key]) return GEO[key];
  const w = R * 0.36;
  const pts = [];
  const ri = R * 0.64;
  pts.push(new THREE.Vector2(ri, -w * 0.92));
  pts.push(new THREE.Vector2(R * 0.8, -w));
  pts.push(new THREE.Vector2(R - 0.05, -w));
  pts.push(new THREE.Vector2(R - 0.012, -w + 0.03));
  pts.push(new THREE.Vector2(R, -w * 0.4));
  pts.push(new THREE.Vector2(R, w * 0.4));
  pts.push(new THREE.Vector2(R - 0.012, w - 0.03));
  pts.push(new THREE.Vector2(R - 0.05, w));
  pts.push(new THREE.Vector2(R * 0.8, w));
  pts.push(new THREE.Vector2(ri, w * 0.92));
  const tyre = new THREE.LatheGeometry(pts, 28);
  tyre.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(ri * 1.01, ri * 1.01, w * 1.5, 24, 1);
  rim.rotateZ(Math.PI / 2);
  const cap = new THREE.SphereGeometry(ri * 0.62, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  cap.scale(1, 0.32, 1);
  cap.rotateZ(-Math.PI / 2);
  const wall = new THREE.RingGeometry(R * 0.68, R * 0.86, 28);
  wall.rotateY(Math.PI / 2);
  GEO[key] = { tyre, rim, cap, wall, w };
  return GEO[key];
}

function quadGeo(a, b, c, d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.computeVertexNormals();
  return g;
}
function polyGeo(points) {
  const pos = [];
  for (let i = 1; i < points.length - 1; i++) pos.push(...points[0], ...points[i], ...points[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ Vehicle
let vehSeq = 0;
export class Vehicle {
  constructor(type, opts = {}) {
    mats();
    this.id = ++vehSeq;
    this.type = type;
    const T = buildType(type);
    const S = (this.S = T.S);
    const D = (this.D = T.D);
    this.paint = opts.paint || PAINTS[0];
    this.plate = opts.plate || 'ZV 000';
    this.plateStyle = opts.plateStyle || 'home';
    this.plateCode = opts.plateCode || 'F';
    this.company = opts.company;
    this.group = new THREE.Group();
    this.group.name = 'vehicle';
    this.root = new THREE.Group(); // body roll/pitch
    this.group.add(this.root);
    this.model = T.model || null;
    this.fit = T.fit || null;
    if (this.model) {
      // sculpted model: body, seats and glass come from the file (parts are added in buildDetails)
      const src = this.model.parts.body[0].material;
      const livery = S.police ? policeLivery() : null;
      this.mat = modelMaterial(src, this.paint.hex, { livery, liv: [-0.25, 3.6, S.belt - 0.28, 0.45] });
      if (type === 'comet') this.wheelMat = modelMaterial(src, this.paint.hex, { wheel: true, u: this.mat.userData.u });
      this.body = new THREE.Group();
      this.seats = new THREE.Group();
      this.root.add(this.body);
    } else {
      this.mat = vehicleMaterial(this.paint.hex);
      this.body = new THREE.Mesh(T.body, this.mat);
      this.body.castShadow = true;
      this.body.receiveShadow = true;
      this.root.add(this.body);
      this.seats = new THREE.Mesh(T.seats, this.mat);
      this.seats.castShadow = true;
      this.root.add(this.seats);
    }
    this.mat.userData.u.uDirt.value = opts.dirt ?? 0.15;
    if (S.police) { this.mat.userData.u.uDirt.value = 0.05; }
    this.length = S.zFront - (S.bedBack ?? S.zBack);
    this.front = S.zFront;
    this.back = S.bedBack ?? S.zBack;
    this.speed = 0;
    this.steer = 0;
    this.braking = 0;
    this.spin = 0;
    this.lids = [];
    this.spots = [];
    this.uvDecals = [];
    this.cargoSlots = [];
    this.wheels = [];
    const F = this.fit;
    if (F) {
      this.driverSeat = new THREE.Vector3(...F.seat);
      this.passengerSeat = new THREE.Vector3(-F.seat[0], F.seat[1], F.seat[2]);
      this.windowPoint = new THREE.Vector3(S.W + 0.05, S.belt + 0.2, F.win);
    } else {
      this.driverSeat = new THREE.Vector3(S.kind === 'truck' ? S.W * 0.42 : D.sx, D.floor + 0.29, D.zSeat - 0.02);
      this.passengerSeat = new THREE.Vector3(-(S.kind === 'truck' ? S.W * 0.42 : D.sx), D.floor + 0.29, D.zSeat - 0.02);
      this.windowPoint = new THREE.Vector3(S.W + 0.05, S.belt + 0.2, D.zSeat + 0.15);
    }
    this.buildDetails(T);
    this.buildSpots(T);
    if (type === 'comet') {
      // brick stacks the wreck sits on until it gets tyres
      const bm = new THREE.MeshStandardMaterial({ color: 0x9a4a32, roughness: 0.92 });
      const bg = new THREE.BoxGeometry(0.24, 0.095, 0.12);
      this.bricks = new THREE.Group();
      for (const x of [-(S.W - 0.28), S.W - 0.28]) for (const z of [S.axF, S.axR]) for (let k = 0; k < 2; k++) {
        const b = new THREE.Mesh(bg, bm);
        b.position.set(x, 0.0475 + k * 0.095, z + (k ? 0.02 : -0.02));
        b.rotation.y = k ? 0.12 : -0.08;
        b.castShadow = true;
        this.bricks.add(b);
      }
      this.group.add(this.bricks);
      this.setCometStage(opts.stage ?? 10);
    }
  }

  buildDetails(T) {
    const S = this.S, D = this.D, M = mats();
    const r = this.root;
    const add = (geo, mat, x, y, z, cast = false) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      r.add(m);
      return m;
    };
    const W = S.W, belt = S.belt, roof = S.roof;
    if (this.model) this.buildModelParts();
    else this.buildSdfParts(T, add);
    // truck bed / box / tarp
    if (S.kind === 'truck') this.buildCargoBody(T, add);
    // roof rack
    if (S.rack) {
      const g = new THREE.Group();
      for (const sx of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.7, 8), M.chrome);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(sx * (W - 0.16), S.roof + 0.06, (S.zRf + S.zRr) / 2);
        g.add(rail);
        for (const z of [S.zRf - 0.25, S.zRr + 0.25]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.04), M.dark);
          leg.position.set(sx * (W - 0.16), S.roof + 0.02, z);
          g.add(leg);
        }
      }
      r.add(g);
      this.roofRackY = S.roof + 0.1;
    }
    // police livery
    if (S.police) {
      const bar = new THREE.Group();
      const base = new THREE.Mesh(rbox(1.1, 0.07, 0.26, 0.03), M.dark);
      bar.add(base);
      const red = new THREE.Mesh(rbox(0.5, 0.1, 0.22, 0.04), M.lightbarRed);
      red.position.set(0.27, 0.07, 0);
      const blue = new THREE.Mesh(rbox(0.5, 0.1, 0.22, 0.04), M.lightbarBlue);
      blue.position.set(-0.27, 0.07, 0);
      bar.add(red, blue);
      bar.position.set(0, S.roof + 0.04, S.zRf - 0.35);
      r.add(bar);
      this.lightbar = { red, blue };
      if (!this.model) {
        // the sculpted model paints the livery in its shader
        const sm = new THREE.MeshStandardMaterial({ map: policeLivery(), transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
        for (const sx of [-1, 1]) {
          const s = add(new THREE.PlaneGeometry(3.6, 0.45), sm, sx * (W + 0.004), S.belt - 0.28, -0.25);
          s.rotation.y = sx * Math.PI / 2;
        }
      }
    }
    // shadow blob for soft contact
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(W * 2.5, this.length + 0.6), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false, alphaMap: blobTex() }));
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(0, 0.02, (S.zFront + (S.bedBack ?? S.zBack)) / 2);
    sh.renderOrder = -1;
    this.group.add(sh);
  }

  // sculpted model: body, wheels, steering wheel and lid come from the file; lamps, plates and
  // missing panes are added on top.
  buildModelParts() {
    const S = this.S, M = mats(), mdl = this.model, info = mdl.info, F = this.fit;
    const r = this.root;
    const meshes = (name, mat, parent, offset) => {
      const out = [];
      for (const p of mdl.parts[name] || []) {
        const glass = p.material.name === 'glass';
        const m = new THREE.Mesh(p.geometry, glass ? M.glass : mat);
        m.castShadow = !glass;
        m.receiveShadow = !glass;
        if (offset) m.position.set(-offset[0], -offset[1], -offset[2]);
        parent.add(m);
        out.push(m);
      }
      return out;
    };
    meshes('body', this.mat, this.body);
    // wheels: pivot at the hub, model-frame geometry shifted back by the hub position
    this.wheels = [];
    info.wheels.forEach((w, i) => {
      const pivot = new THREE.Group();
      pivot.position.set(...w.p);
      const spin = new THREE.Group();
      pivot.add(spin);
      for (const m of meshes('wheel' + i, this.wheelMat || this.mat, spin, w.p)) {
        const g = m.geometry;
        if (this.wheelMat && !g.attributes.wr) {
          // radial fraction from the hub, for the comet's whitewalls
          const p = g.attributes.position, wr = new Float32Array(p.count);
          for (let k = 0; k < p.count; k++) wr[k] = Math.hypot(p.getY(k) - w.p[1], p.getZ(k) - w.p[2]) / w.r;
          g.setAttribute('wr', new THREE.BufferAttribute(wr, 1));
        }
      }
      r.add(pivot);
      this.wheels.push({ pivot, spin, front: w.front, sx: Math.sign(w.p[0]) });
    });
    // steering wheel: spins about its column
    if (info.steer && mdl.parts.steer) {
      const st = info.steer;
      const base = new THREE.Group();
      base.position.set(...st.p);
      base.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...st.axis).normalize().negate());
      base.updateMatrix();
      const inv = base.matrix.clone().invert();
      const sw = new THREE.Group();
      base.add(sw);
      for (const m of meshes('steer', this.mat, sw)) {
        inv.decompose(m.position, m.quaternion, m.scale);
        m.castShadow = false;
      }
      r.add(base);
      this.steeringWheel = sw;
    }
    // trunk lid / rear hatch: hinged at its front (top) edge
    let lidPivot = null, lidBox = null;
    if (info.lid && mdl.parts.lid) {
      const [hy, hz] = info.lid.hinge;
      lidPivot = new THREE.Group();
      lidPivot.position.set(0, hy, hz);
      const ms = meshes('lid', this.mat, lidPivot, [0, hy, hz]);
      r.add(lidPivot);
      lidBox = info.lid.box;
      this.modelLid = { pivot: lidPivot, mesh: ms[0], axis: 'x', open: F.lid?.open ?? 1.2, t: 0, target: 0 };
      this.lids.push(this.modelLid);
    }
    // parent to the lid if the point sits on it, so lamps and plates swing with it
    const at = (obj, x, y, z) => {
      const b = lidBox;
      if (b && x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && z >= b[4] - 0.03 && z <= b[5] + 0.03) {
        obj.position.set(x, y - lidPivot.position.y, z - lidPivot.position.z);
        lidPivot.add(obj);
      } else {
        obj.position.set(x, y, z);
        r.add(obj);
      }
      return obj;
    };
    // panes for openings the model left empty (windscreens)
    for (const [bx, by, bz, tx, ty, tz] of F.glass || []) {
      r.add(new THREE.Mesh(quadGeo([-bx, by, bz], [bx, by, bz], [tx, ty, tz], [-tx, ty, tz]), M.glass));
    }
    // headlamp glow (lit at night) and, on the wreck, empty sockets
    const disc = GEO.disc || (GEO.disc = new THREE.CircleGeometry(1, 24));
    this.headlights = [];
    for (const [x, y, z, rad] of F.head) for (const sx of [-1, 1]) {
      const g = new THREE.Mesh(disc, M.headGlow);
      g.scale.setScalar(rad);
      g.position.set(sx * x, y, z + 0.004);
      g.renderOrder = 2;
      r.add(g);
      this.headlights.push(g);
      if (this.type === 'comet') {
        const s = new THREE.Mesh(disc, M.dark);
        s.scale.setScalar(rad * 1.08);
        s.position.set(sx * x, y, z + 0.008);
        r.add(s);
        (this.sockets ||= []).push(s);
      }
    }
    // brake lights
    this.tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a14, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    for (const [x, y, z, w, h] of F.tail) for (const sx of [-1, 1]) {
      const t = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.tailMat);
      t.rotation.y = Math.PI;
      t.renderOrder = 2;
      at(t, sx * x, y, z - 0.004);
    }
    // plates
    const pm = new THREE.MeshStandardMaterial({ map: plateTex(this.plate, this.plateStyle, this.plateCode), roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
    this.plateMat = pm;
    F.plates.forEach(([x, y, z, w], i) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), pm);
      p.renderOrder = 1;
      if (i === 0) { p.position.set(x, y, z + 0.004); r.add(p); }
      else { p.rotation.y = Math.PI; at(p, x, y, z - 0.004); }
    });
  }

  // SDF body details: glass, lamps, plates, steering wheel and wheels
  buildSdfParts(T, add) {
    const S = this.S, D = this.D, M = mats();
    const r = this.root;
    const W = S.W, belt = S.belt, roof = S.roof;
    // glass
    if (S.body !== 'convertible') {
      add(quadGeo([-(W - 0.08), belt + 0.01, S.zWs + 0.012], [W - 0.08, belt + 0.01, S.zWs + 0.012], [W - 0.12, roof - 0.07, S.zRf + 0.012], [-(W - 0.12), roof - 0.07, S.zRf + 0.012]), M.glass, 0, 0, 0);
      const sideGlass = (sx, zA, zB2, slopeFront) => {
        const x = sx * (W - 0.068);
        const pts = [];
        const yTop = roof - 0.07;
        const fA = slopeFront ? [x, belt + 0.01, S.zWs - 0.04] : [x, belt + 0.01, zA];
        const fB = slopeFront ? [x, yTop, S.zRf - 0.03] : [x, yTop, zA];
        pts.push(fA, fB, [x, yTop, zB2], [x, belt + 0.01, zB2]);
        return add(polyGeo(pts), M.glass, 0, 0, 0);
      };
      for (const sx of [-1, 1]) {
        // front door window (driver side is rolled down)
        if (sx === -1 || S.police) sideGlass(sx, 0, D.zB + 0.02, true);
        const rearEnd = S.zRr + 0.04;
        if (S.body === 'sedan' || S.body === 'hatch') {
          const x = sx * (W - 0.068);
          add(polyGeo([[x, belt + 0.01, D.zB - 0.02], [x, roof - 0.07, D.zB - 0.06], [x, roof - 0.07, S.zRr + 0.05], [x, belt + 0.01, S.zRg + 0.06]]), M.glass, 0, 0, 0);
        } else sideGlass(sx, D.zB - 0.02, rearEnd, false);
      }
      if (S.body === 'sedan') {
        add(quadGeo([W - 0.09, belt + 0.01, S.zRg - 0.012], [-(W - 0.09), belt + 0.01, S.zRg - 0.012], [-(W - 0.12), roof - 0.07, S.zRr - 0.012], [W - 0.12, roof - 0.07, S.zRr - 0.012]), M.glass, 0, 0, 0);
      }
    } else {
      // short windshield
      add(quadGeo([-(W - 0.09), belt + 0.01, S.zWs - 0.01], [W - 0.09, belt + 0.01, S.zWs - 0.01], [W - 0.13, belt + 0.34, S.zWs - 0.21], [-(W - 0.13), belt + 0.34, S.zWs - 0.21]), M.glass, 0, 0, 0);
    }
    // headlights
    const hy = S.kind === 'truck' ? S.bot + 0.55 : S.bot + (S.kind === 'van' ? 0.42 : 0.33);
    const hz = S.zFront + (S.kind === 'truck' ? 0.02 : 0.03);
    const hx = S.kind === 'truck' ? W * 0.68 : W - 0.2;
    const lampGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.05, 20);
    lampGeo.rotateX(Math.PI / 2);
    const ringGeo = new THREE.TorusGeometry(0.088, 0.014, 8, 20);
    this.headlights = [];
    for (const sx of [-1, 1]) {
      const l = add(lampGeo, M.head, sx * hx, hy, hz);
      this.headlights.push(l);
      add(ringGeo, M.chrome, sx * hx, hy, hz + 0.026);
      add(new THREE.BoxGeometry(0.09, 0.045, 0.03), M.indicator, sx * (hx + (S.kind === 'truck' ? 0 : -0.02)), S.bot + 0.2, S.zFront + 0.075);
    }
    // taillights (own material for brake glow)
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x7a1410, emissive: 0xff2010, emissiveIntensity: 0.15, roughness: 0.3 });
    const back = S.kind === 'truck' ? S.bedBack - 0.02 : S.zBack - 0.012;
    const ty = S.kind === 'truck' ? 0.95 : S.bot + 0.36;
    for (const sx of [-1, 1]) {
      const t = add(rbox(0.22, S.kind === 'van' ? 0.24 : 0.11, 0.04, 0.012), this.tailMat, sx * (W - 0.18), ty, back);
      t.userData.tail = true;
    }
    // plates
    const pg = new THREE.PlaneGeometry(0.5, 0.125);
    const pm = new THREE.MeshStandardMaterial({ map: plateTex(this.plate, this.plateStyle, this.plateCode), roughness: 0.5 });
    this.plateMat = pm;
    const fp = add(pg, pm, 0, S.bot + 0.1, S.zFront + 0.115);
    fp.renderOrder = 1;
    const rp = add(pg, pm, 0, S.kind === 'truck' ? 0.78 : S.bot + 0.12, back - (S.kind === 'truck' ? 0.03 : 0.115));
    rp.rotation.y = Math.PI;
    // steering wheel
    const sw = new THREE.Group();
    const swR = S.kind === 'car' ? 0.17 : 0.21;
    sw.add(new THREE.Mesh(new THREE.TorusGeometry(swR, 0.017, 8, 28), M.wheel));
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(swR * 2, 0.025, 0.012), M.wheel);
    sw.add(spoke);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 14), M.chrome);
    hub.rotation.x = Math.PI / 2;
    sw.add(hub);
    sw.position.set(this.driverSeat.x, S.belt + (S.kind === 'car' ? 0.02 : -0.02), S.zWs - (S.kind === 'car' ? 0.42 : 0.38));
    sw.rotation.x = S.kind === 'van' ? -1.1 : S.kind === 'truck' ? -1.0 : -0.42;
    r.add(sw);
    this.steeringWheel = sw;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.4, 8), M.wheel);
    col.position.set(0, 0, -0.2);
    col.rotation.x = Math.PI / 2;
    sw.add(col);
    // wheels
    const wg = wheelGeos(S.R);
    const axles = [[S.axF, true], [S.axR, false]];
    for (const [az, front] of axles) {
      for (const sx of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * (W - (S.kind === 'truck' ? 0.2 : 0.13)), S.R, az);
        const spinG = new THREE.Group();
        const tyre = new THREE.Mesh(wg.tyre, M.tyre);
        tyre.castShadow = true;
        spinG.add(tyre);
        spinG.add(new THREE.Mesh(wg.rim, S.chrome ? M.rim : M.rimPaint));
        const cap = new THREE.Mesh(wg.cap, M.chrome);
        cap.position.x = sx * wg.w * 0.75;
        if (sx < 0) cap.rotation.y = Math.PI;
        spinG.add(cap);
        if (this.type === 'comet') {
          const wall = new THREE.Mesh(wg.wall, M.whitewall);
          wall.position.x = sx * (wg.w + 0.002);
          spinG.add(wall);
          this.whitewalls = this.whitewalls || [];
          this.whitewalls.push(wall);
        }
        pivot.add(spinG);
        this.root.add(pivot);
        this.wheels.push({ pivot, spin: spinG, front, sx });
        if (!front && S.kind === 'truck') {
          // twin rear tyres
          const tw = new THREE.Mesh(wg.tyre, M.tyre);
          tw.position.x = -sx * wg.w * 2.1;
          spinG.add(tw);
        }
      }
    }
  }

  // truck cargo body: tarp or box with the company's sign
  buildCargoBody(T, add) {
    const S = this.S, M = mats(), b = T.bed;
    if (T.bedGeo) {
      const bed = new THREE.Mesh(T.bedGeo, S.bed === 'box' ? (this.model ? M.vcol : this.mat) : M.bedV);
      bed.castShadow = true;
      bed.receiveShadow = true;
      this.root.add(bed);
    }
    if (S.bed === 'tarp') {
      const tarp = new THREE.Mesh(T.tarpGeo, M.tarpV);
      tarp.castShadow = true;
      this.root.add(tarp);
    } else {
      const company = this.company || 'ZOLTRANS';
      const tex = signTex('box' + company, 512, 160, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#2f4a6e';
        ctx.font = 'bold 92px Oswald, Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(company, w / 2, h / 2 + 4);
      });
      const sm = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.7 });
      this.signMat = sm;
      for (const sx of [-1, 1]) {
        const s = add(new THREE.PlaneGeometry(2.6, 0.8), sm, sx * (b.w + 0.075), b.signY, (b.z0 + b.z1) / 2);
        s.rotation.y = sx * Math.PI / 2;
      }
    }
  }

  // ------------------------------------------------------------ search spots
  // A spot is an invisible hit volume the player can interact with using a tool.
  addSpot(def) {
    const M = mats();
    const hit = new THREE.Mesh(new THREE.BoxGeometry(def.size[0], def.size[1], def.size[2]), M.hit);
    hit.position.set(...def.pos);
    (def.parent || this.root).add(hit);
    const spot = { vehicle: this, opened: false, contents: [], hidden: false, uv: null, ...def, hit };
    this.spots.push(spot);
    if (def.uvNormal) {
      const mat = new THREE.MeshBasicMaterial({ map: uvMarkTex(this.id * 13 + this.spots.length), color: 0xb46cff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, fog: false });
      const dec = new THREE.Mesh(new THREE.PlaneGeometry(def.uvSize?.[0] ?? 0.5, def.uvSize?.[1] ?? 0.4), mat);
      dec.position.set(def.pos[0] + def.uvNormal[0] * 0.01, def.pos[1] + def.uvNormal[1] * 0.01, def.pos[2] + def.uvNormal[2] * 0.01);
      dec.lookAt(dec.position.clone().add(new THREE.Vector3(...def.uvNormal)));
      dec.visible = false;
      (def.parent || this.root).add(dec);
      spot.uv = dec;
    }
    return spot;
  }

  addLid(def) {
    // def: { geo, mat, hinge:[x,y,z], axis:'x'|'y', open: angle, mesh offset }
    const pivot = new THREE.Group();
    pivot.position.set(...def.hinge);
    const m = new THREE.Mesh(def.geo, def.mat || this.mat);
    m.position.set(...def.offset);
    m.castShadow = true;
    pivot.add(m);
    if (def.extra) for (const e of def.extra) pivot.add(e);
    this.root.add(pivot);
    const lid = { pivot, mesh: m, axis: def.axis || 'x', open: def.open, t: 0, target: 0 };
    this.lids.push(lid);
    return lid;
  }

  buildSpots(T) {
    if (this.model) return this.buildModelSpots(T);
    const S = this.S, D = this.D, M = mats();
    const W = S.W;
    const truck = S.kind === 'truck';
    // --- cargo access lid
    if (S.body === 'sedan') {
      const t0 = S.zBack + 0.165, t1 = S.zRg - 0.205;
      const len = t1 - t0;
      const geo = colorize(rbox(W * 2 - 0.355, 0.05, len, 0.02), '#ffffff', 1);
      const lid = this.addLid({ geo, hinge: [0, S.belt - 0.024, t1], offset: [0, 0, -len / 2], open: 1.15 });
      this.cargoLid = lid;
      this.addSpot({ id: 'trunk', label: 'Trunk', tool: 'hand', verb: 'Open trunk', pos: [0, S.belt, (t0 + t1) / 2], size: [W * 2, 0.25, len], lid, kind: 'lid' });
      const fy = D.floorHigh;
      this.cargoArea = { y: fy - 0.04, x0: -W + 0.3, x1: W - 0.3, z0: t0 + 0.15, z1: t1 - 0.1, h: S.belt - fy };
    } else if (S.kind === 'car' && S.body !== 'convertible' || S.kind === 'van') {
      // rear hatch: glass + frame hinged at the roof
      const top = [0, S.roof - 0.06, S.zRr - 0.01];
      const botP = [0, S.belt + 0.01, S.zRg - 0.03];
      const dy = top[1] - botP[1], dz = top[2] - botP[2];
      const len = Math.hypot(dy, dz);
      const ang = Math.atan2(dz, dy); // tilt
      const fr = new THREE.Group();
      const frameMat = this.mat;
      const side = (x) => { const g = colorize(rbox(0.07, len, 0.05, 0.02), '#ffffff', 1); const m = new THREE.Mesh(g, frameMat); m.position.set(x, -len / 2, 0); return m; };
      fr.add(side(W - 0.1), side(-(W - 0.1)));
      const bar = new THREE.Mesh(colorize(rbox(W * 2 - 0.16, 0.09, 0.05, 0.02), '#ffffff', 1), frameMat);
      bar.position.set(0, -len + 0.04, 0);
      fr.add(bar);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 - 0.2, len - 0.08), M.glass);
      gl.position.set(0, -len / 2 + 0.01, 0);
      fr.add(gl);
      fr.rotation.x = ang;
      const lid = this.addLid({ geo: new THREE.BufferGeometry(), hinge: top, offset: [0, 0, 0], open: 1.3, extra: [fr] });
      this.cargoLid = lid;
      const cz = (S.zBack + 0.1 + (S.kind === 'van' ? D.zBench2 - 0.3 : D.cabBack + 0.05)) / 2;
      this.addSpot({ id: 'hatch', label: 'Rear hatch', tool: 'hand', verb: 'Open rear hatch', pos: [0, (S.belt + S.roof) / 2, S.zBack + 0.05], size: [W * 1.8, S.roof - S.belt, 0.25], lid, kind: 'lid' });
      const fy = S.kind === 'van' ? D.floor : D.floorHigh;
      const z1 = S.kind === 'van' ? D.zBench2 - 0.32 : D.cabBack + 0.02;
      this.cargoArea = { y: fy + 0.02, x0: -W + 0.2, x1: W - 0.2, z0: S.zBack + 0.22, z1, h: S.belt - fy + 0.2 };
      void cz;
    } else if (truck) {
      const b = T.bed;
      if (S.bed === 'tarp') {
        // rear tarp flap (rolls up)
        const flapGeo = new THREE.PlaneGeometry(W * 2 + 0.1, 1.85, 1, 1);
        flapGeo.translate(0, -0.92, 0);
        const flap = new THREE.Mesh(flapGeo, M.tarp);
        const pivot = new THREE.Group();
        pivot.position.set(0, b.y + 1.9, b.z0 - 0.03);
        pivot.add(flap);
        this.root.add(pivot);
        const lid = { pivot, mesh: flap, axis: 'roll', open: 1, t: 0, target: 0 };
        this.lids.push(lid);
        this.cargoLid = lid;
        this.addSpot({ id: 'tarp', label: 'Tarp flap', tool: 'hand', verb: 'Roll up tarp', pos: [0, b.y + 1.0, b.z0 - 0.05], size: [W * 2, 1.8, 0.3], lid, kind: 'lid' });
        // tailgate
      } else {
        const doorW = W + 0.02;
        const mk = (sx) => {
          const geo = colorize(rbox(doorW, 1.84, 0.05, 0.02), '#e9e5d9', 0);
          return this.addLid({ geo, hinge: [sx * (W + 0.06), b.y + 0.98, b.z0 - 0.04], offset: [-sx * doorW / 2, 0, 0], open: sx * 1.9, axis: 'y' });
        };
        const l1 = mk(1), l2 = mk(-1);
        // handles
        for (const l of [l1, l2]) {
          const h = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.5, 0.03), M.chrome);
          h.position.set(l.mesh.position.x * 1.7, 0, -0.04);
          l.pivot.add(h);
        }
        this.cargoLid = l1;
        this.cargoLid2 = l2;
        this.addSpot({ id: 'boxdoors', label: 'Cargo doors', tool: 'hand', verb: 'Open cargo doors', pos: [0, b.y + 1.0, b.z0 - 0.05], size: [W * 2, 1.8, 0.3], lid: l1, lid2: l2, kind: 'lid' });
      }
      this.cargoArea = { y: b.y, x0: -W + 0.3, x1: W - 0.3, z0: b.z0 + 0.35, z1: b.z1 - 0.3, h: 1.6, truck: true };
    }
    // --- glovebox (passenger side of dashboard)
    {
      const gw = 0.32, gh = 0.15;
      const geo = colorize(rbox(gw, gh, 0.03, 0.01), '#4a423c', 0);
      const gx = truck ? -S.W * 0.42 : -D.sx;
      const z = S.zWs - 0.33;
      const lid = this.addLid({ geo, hinge: [gx, S.belt - 0.19, z], offset: [0, gh / 2, 0], open: 1.1 });
      this.addSpot({ id: 'glovebox', label: 'Glovebox', tool: 'hand', verb: 'Open glovebox', pos: [gx, S.belt - 0.12, z - 0.02], size: [0.36, 0.2, 0.12], lid, kind: 'lid' });
      this.gloveboxPos = new THREE.Vector3(gx, S.belt - 0.1, z + 0.08);
    }
    // --- hidden compartments (screwdriver / crowbar / knife)
    const zMid = (D.cabFront + D.cabBack) / 2;
    if (!truck) {
      this.addSpot({ id: 'doorPanel', label: 'Door panel', tool: 'screwdriver', verb: 'Unscrew door panel', pos: [-(W + 0.005), (S.bot + S.belt) / 2 + 0.05, D.zSeat + 0.1], size: [0.1, 0.4, 0.7], uvNormal: [-1, 0, 0], uvSize: [0.75, 0.42], kind: 'panel' });
      this.addSpot({ id: 'fuel', label: 'Fuel tank', tool: 'screwdriver', verb: 'Unscrew tank cover', pos: [0, S.bot + 0.02, S.zBack + 0.6], size: [W * 1.4, 0.2, 0.6], uvNormal: [0, -1, 0], kind: 'panel', crouch: true });
      this.addSpot({ id: 'bumper', label: 'Front bumper', tool: 'screwdriver', verb: 'Unscrew bumper', pos: [0, S.bot + 0.1, S.zFront + 0.1], size: [W * 2, 0.2, 0.12], uvNormal: [0, 0, 1], uvSize: [1.2, 0.18], kind: 'panel' });
      this.addSpot({ id: 'rearSeat', label: 'Rear seat', tool: 'knife', verb: 'Cut seat cushion', pos: [0, D.floor + 0.22, (D.zBench ?? zMid) + 0.02], size: [W * 1.4, 0.16, 0.42], uvNormal: [0, 1, 0], uvSize: [0.8, 0.4], kind: 'cut' });
      if (S.body !== 'convertible') this.addSpot({ id: 'roofLining', label: 'Roof lining', tool: 'knife', verb: 'Cut roof lining', pos: [0, S.roof - 0.1, zMid], size: [W * 1.4, 0.06, 0.9], uvNormal: [0, -1, 0], uvSize: [0.9, 0.7], kind: 'cut' });
      this.addSpot({ id: 'spare', label: 'Spare tyre well', tool: 'crowbar', verb: 'Pry up the floor', pos: [0, this.cargoArea ? this.cargoArea.y + 0.03 : D.floor, this.cargoArea ? (this.cargoArea.z0 + this.cargoArea.z1) / 2 : zMid], size: [W * 1.2, 0.08, 0.5], uvNormal: [0, 1, 0], uvSize: [0.7, 0.45], kind: 'panel', needsLid: 'cargo' });
    } else {
      this.addSpot({ id: 'fuel', label: 'Fuel tank', tool: 'screwdriver', verb: 'Unscrew tank cover', pos: [W - 0.32, 0.72, 0.47], size: [0.5, 0.5, 0.9], uvNormal: [1, 0, 0], uvSize: [0.6, 0.35], kind: 'panel' });
      this.addSpot({ id: 'toolbox', label: 'Underbody toolbox', tool: 'crowbar', verb: 'Pry open toolbox', pos: [-(W - 0.2), 0.8, -0.5], size: [0.4, 0.4, 0.8], uvNormal: [-1, 0, 0], uvSize: [0.7, 0.35], kind: 'panel' });
      const tb = new THREE.Mesh(colorize(rbox(0.32, 0.34, 0.8, 0.03), '#3c4044', 0), this.mat);
      tb.position.set(-(W - 0.22), 0.8, -0.5);
      tb.castShadow = true;
      this.root.add(tb);
      this.addSpot({ id: 'cabSeat', label: 'Cab bench', tool: 'knife', verb: 'Cut seat cushion', pos: [0, D.floor + 0.22, D.zSeat + 0.02], size: [W * 1.4, 0.16, 0.42], uvNormal: [0, 1, 0], uvSize: [1.2, 0.4], kind: 'cut' });
      this.addSpot({ id: 'bumper', label: 'Front bumper', tool: 'screwdriver', verb: 'Unscrew bumper', pos: [0, S.bot + 0.1, S.zFront + 0.1], size: [W * 2, 0.2, 0.12], uvNormal: [0, 0, 1], uvSize: [1.4, 0.18], kind: 'panel' });
    }
    if (S.rack) {
      this.roofBagSlot = new THREE.Vector3(0, S.roof + 0.1, (S.zRf + S.zRr) / 2);
    }
    // fix uv-decal for rearSeat / roof inside cabin
  }

  // search spots on a sculpted model, placed from the measured fit
  buildModelSpots(T) {
    const S = this.S, F = this.fit, M = mats();
    const W = S.W;
    const truck = S.kind === 'truck';
    // --- cargo access
    if (this.modelLid) {
      const lid = this.modelLid;
      this.cargoLid = lid;
      const sedan = S.body === 'sedan';
      this.addSpot({ id: sedan ? 'trunk' : 'hatch', label: sedan ? 'Trunk' : 'Rear hatch', tool: 'hand', verb: sedan ? 'Open trunk' : 'Open rear hatch', pos: F.lid.spot, size: F.lid.size, lid, kind: 'lid' });
      this.cargoArea = { ...F.cargo };
    } else if (truck) {
      const b = T.bed;
      if (S.bed === 'tarp') {
        // rear tarp flap (rolls up)
        const flapGeo = new THREE.PlaneGeometry(b.w * 2 + 0.14, b.h - 0.1, 1, 1);
        flapGeo.translate(0, -(b.h - 0.1) / 2, 0);
        const flap = new THREE.Mesh(flapGeo, M.tarp);
        const pivot = new THREE.Group();
        pivot.position.set(0, b.y + b.h - 0.05, b.z0 - 0.04);
        pivot.add(flap);
        this.root.add(pivot);
        const lid = { pivot, mesh: flap, axis: 'roll', open: 1, t: 0, target: 0 };
        this.lids.push(lid);
        this.cargoLid = lid;
        this.addSpot({ id: 'tarp', label: 'Tarp flap', tool: 'hand', verb: 'Roll up tarp', pos: [0, b.y + b.h / 2, b.z0 - 0.06], size: [b.w * 2, b.h, 0.3], lid, kind: 'lid' });
      } else {
        const doorW = b.w + 0.05;
        const mk = (sx) => {
          const geo = colorize(rbox(doorW, b.h - 0.06, 0.05, 0.02), '#e9e5d9', 0);
          return this.addLid({ geo, mat: M.vcol, hinge: [sx * (b.w + 0.06), b.y + b.h / 2, b.z0 - 0.04], offset: [-sx * doorW / 2, 0, 0], open: sx * 1.9, axis: 'y' });
        };
        const l1 = mk(1), l2 = mk(-1);
        for (const l of [l1, l2]) {
          const h = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.5, 0.03), M.chrome);
          h.position.set(l.mesh.position.x * 1.7, 0, -0.04);
          l.pivot.add(h);
        }
        this.cargoLid = l1;
        this.cargoLid2 = l2;
        this.addSpot({ id: 'boxdoors', label: 'Cargo doors', tool: 'hand', verb: 'Open cargo doors', pos: [0, b.y + b.h / 2, b.z0 - 0.06], size: [b.w * 2, b.h, 0.3], lid: l1, lid2: l2, kind: 'lid' });
      }
      this.cargoArea = { y: b.y, x0: -b.w + 0.3, x1: b.w - 0.3, z0: b.z0 + 0.35, z1: b.z1 - 0.3, h: b.h - 0.2, truck: true };
    }
    // --- glovebox door on the passenger side of the dashboard
    {
      const [gx, gy, gz] = F.glove;
      const geo = colorize(rbox(0.32, 0.15, 0.03, 0.01), '#2c2a28', 0);
      const lid = this.addLid({ geo, mat: M.vcol, hinge: [gx, gy - 0.075, gz - 0.016], offset: [0, 0.075, 0], open: -1.1 });
      lid.mesh.castShadow = false;
      this.addSpot({ id: 'glovebox', label: 'Glovebox', tool: 'hand', verb: 'Open glovebox', pos: [gx, gy, gz - 0.03], size: [0.36, 0.2, 0.12], lid, kind: 'lid' });
      this.gloveboxPos = new THREE.Vector3(gx, gy, gz + 0.06);
    }
    // --- hidden compartments (screwdriver / crowbar / knife)
    const [benchZ, benchY] = F.bench;
    if (!truck) {
      this.addSpot({ id: 'doorPanel', label: 'Door panel', tool: 'screwdriver', verb: 'Unscrew door panel', pos: [-(W + 0.005), (S.bot + S.belt) / 2 + 0.05, F.seat[2] + 0.1], size: [0.1, 0.4, 0.7], uvNormal: [-1, 0, 0], uvSize: [0.75, 0.42], kind: 'panel' });
      this.addSpot({ id: 'fuel', label: 'Fuel tank', tool: 'screwdriver', verb: 'Unscrew tank cover', pos: [0, S.bot + 0.02, S.zBack + 0.6], size: [W * 1.4, 0.2, 0.6], uvNormal: [0, -1, 0], kind: 'panel', crouch: true });
      this.addSpot({ id: 'bumper', label: 'Front bumper', tool: 'screwdriver', verb: 'Unscrew bumper', pos: [0, F.bumper, S.zFront + 0.08], size: [W * 2, 0.2, 0.12], uvNormal: [0, 0, 1], uvSize: [1.2, 0.18], kind: 'panel' });
      this.addSpot({ id: 'rearSeat', label: 'Rear seat', tool: 'knife', verb: 'Cut seat cushion', pos: [0, benchY + 0.02, benchZ + 0.02], size: [W * 1.4, 0.16, 0.42], uvNormal: [0, 1, 0], uvSize: [0.8, 0.4], kind: 'cut' });
      if (S.body !== 'convertible') this.addSpot({ id: 'roofLining', label: 'Roof lining', tool: 'knife', verb: 'Cut roof lining', pos: [0, S.roof - 0.1, (S.zRf + S.zRr) / 2], size: [W * 1.4, 0.06, 0.9], uvNormal: [0, -1, 0], uvSize: [0.9, 0.7], kind: 'cut' });
      if (this.cargoArea) this.addSpot({ id: 'spare', label: 'Spare tyre well', tool: 'crowbar', verb: 'Pry up the floor', pos: [0, this.cargoArea.y + 0.03, (this.cargoArea.z0 + this.cargoArea.z1) / 2], size: [W * 1.2, 0.08, 0.5], uvNormal: [0, 1, 0], uvSize: [0.7, 0.45], kind: 'panel', needsLid: 'cargo' });
    } else {
      this.addSpot({ id: 'fuel', label: 'Fuel tank', tool: 'screwdriver', verb: 'Unscrew tank cover', pos: [0.95, 0.85, 0.2], size: [0.5, 0.45, 0.8], uvNormal: [1, 0, 0], uvSize: [0.6, 0.35], kind: 'panel' });
      this.addSpot({ id: 'toolbox', label: 'Underbody toolbox', tool: 'crowbar', verb: 'Pry open toolbox', pos: [-0.98, 0.95, -0.3], size: [0.4, 0.4, 0.8], uvNormal: [-1, 0, 0], uvSize: [0.7, 0.35], kind: 'panel' });
      const tb = new THREE.Mesh(colorize(rbox(0.32, 0.34, 0.8, 0.03), '#3c4044', 0), M.vcol);
      tb.position.set(-1.0, 0.95, -0.3);
      tb.castShadow = true;
      this.root.add(tb);
      this.addSpot({ id: 'cabSeat', label: 'Cab bench', tool: 'knife', verb: 'Cut seat cushion', pos: [0, benchY + 0.02, benchZ], size: [W * 1.4, 0.16, 0.42], uvNormal: [0, 1, 0], uvSize: [1.2, 0.4], kind: 'cut' });
      this.addSpot({ id: 'bumper', label: 'Front bumper', tool: 'screwdriver', verb: 'Unscrew bumper', pos: [0, F.bumper, S.zFront + 0.08], size: [W * 2, 0.2, 0.12], uvNormal: [0, 0, 1], uvSize: [1.4, 0.18], kind: 'panel' });
    }
    if (S.rack) this.roofBagSlot = new THREE.Vector3(0, S.roof + 0.1, (S.zRf + S.zRr) / 2);
  }

  isLidOpen(lid) { return lid && lid.target > 0.5; }

  setLid(lid, open) {
    if (!lid) return;
    lid.target = open ? 1 : 0;
  }

  // Comet restoration stages 0..10
  setCometStage(stage) {
    this.stage = stage;
    const u = this.mat.userData.u;
    const paint = stage >= 6 ? '#d9a838' : stage >= 5 ? '#9a9c98' : '#8a6a52';
    u.uPaint.value.set(paint);
    u.uRust.value = stage >= 5 ? 0 : stage >= 1 ? 0.35 : 0.85;
    u.uMetal.value = stage >= 6 ? 0.75 : 0.0;
    u.uGloss.value = stage >= 10 ? 1.25 : stage >= 6 ? 0.9 : 0.1;
    u.uDirt.value = stage >= 10 ? 0 : stage >= 2 ? 0.1 : 0.55;
    this.seats.visible = stage >= 7;
    if (this.model) {
      u.uWorn.value = stage >= 7 ? 0 : 1;
      u.uNoWW.value = stage >= 8 ? 0 : 1;
      if (this.sockets) for (const k of this.sockets) k.visible = stage < 9;
    }
    for (const w of this.wheels) w.pivot.visible = stage >= 3;
    if (this.whitewalls) for (const w of this.whitewalls) w.visible = stage >= 8;
    for (const h of this.headlights) h.visible = stage >= 9;
    this.root.position.y = stage >= 3 ? 0 : -0.06;
    if (this.bricks) this.bricks.visible = stage < 3;
  }

  setNight(k) {
    this.night = k;
    if (this.model) mats().headGlow.opacity = k * 0.85;
    else if (this.headlights) for (const h of this.headlights) h.material.emissiveIntensity = 0.15 + k * 3;
  }

  update(dt) {
    // wheels
    this.spin += (this.speed * dt) / this.S.R;
    for (const w of this.wheels) {
      w.spin.rotation.x = this.spin;
      if (w.front) w.pivot.rotation.y = this.steer;
    }
    if (this.steeringWheel) this.steeringWheel.rotation.z = -this.steer * 3;
    // body pitch on braking, idle shake when engine running
    const shake = this.engineOn ? Math.sin(G.time * 47 + this.id) * 0.0025 : 0;
    this.root.rotation.x = damp(this.root.rotation.x, -this.braking * 0.025 + (this.accel || 0) * 0.012, 6, dt);
    this.root.position.y = (this.type === 'comet' && this.stage < 3 ? -0.06 : 0) + shake;
    if (this.model) this.tailMat.opacity = this.braking * 0.9 + (this.night || 0) * 0.3;
    else this.tailMat.emissiveIntensity = 0.15 + this.braking * 2.5;
    // lids
    for (const l of this.lids) {
      l.t = damp(l.t, l.target, 5, dt);
      if (l.axis === 'x') l.pivot.rotation.x = l.open * l.t;
      else if (l.axis === 'y') l.pivot.rotation.y = l.open * l.t;
      else if (l.axis === 'roll') { l.mesh.scale.y = 1 - 0.85 * l.t; }
    }
    // lightbar flash
    if (this.lightbar) {
      const on = this.sirens;
      const ph = Math.floor(G.time * 6) % 2;
      this.lightbar.red.material.emissiveIntensity = on ? (ph ? 4 : 0.2) : 0.2;
      this.lightbar.blue.material.emissiveIntensity = on ? (ph ? 0.2 : 4) : 0.2;
    }
    // UV decals follow the lamp
    if (G.uvLamp && G.uvLamp.on) {
      const cam = G.camera;
      const fwd = G.uvLamp.dir;
      for (const s of this.spots) {
        if (!s.uv) continue;
        const show = s.hidden && !s.opened;
        if (!show) { s.uv.visible = false; continue; }
        const wp = s.uv.getWorldPosition(_v);
        const d = wp.sub(cam.position);
        const dist = d.length();
        const cos = d.dot(fwd) / (dist || 1);
        const k = clamp((cos - 0.86) / 0.1, 0, 1) * clamp((5 - dist) / 2, 0, 1);
        s.uv.visible = k > 0.01;
        s.uv.material.opacity = k * 0.95;
      }
    } else {
      for (const s of this.spots) if (s.uv) s.uv.visible = false;
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.material && o.material !== this.mat && o.material.dispose && !Object.values(M).includes(o.material)) {
        if (o.material === this.tailMat || o.material === this.plateMat || (o.material.map && o.material.map.isCanvasTexture && o.material.blending === THREE.AdditiveBlending)) o.material.dispose();
      }
    });
    this.mat.dispose();
    if (this.wheelMat) this.wheelMat.dispose();
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}
const _v = new THREE.Vector3();

// "BORDER GUARD" side stripe for the police van
function policeLivery() {
  return signTex('policeSide', 1024, 128, (ctx, w) => {
    ctx.clearRect(0, 0, w, 128);
    ctx.fillStyle = '#2e5e3a';
    ctx.fillRect(0, 70, w, 40);
    ctx.fillStyle = '#c9a43a';
    ctx.fillRect(0, 112, w, 8);
    ctx.fillStyle = '#2e5e3a';
    ctx.font = 'bold 58px Oswald, Arial';
    ctx.textAlign = 'center';
    ctx.fillText('BORDER GUARD · ZOLVANIA', w / 2, 58);
  });
}

let _blob;
function blobTex() {
  if (_blob) return _blob;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 64, 4, 32, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.save();
  ctx.scale(1, 2);
  ctx.fillRect(0, 0, 64, 64);
  ctx.restore();
  _blob = new THREE.CanvasTexture(c);
  // blob uses alpha from luminance: draw white on transparent, multiply by color black
  return _blob;
}
