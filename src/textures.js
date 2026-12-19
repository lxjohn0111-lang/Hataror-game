// Procedural canvas textures (color + optional normal maps), cached.
import * as THREE from 'three';
import { mulberry32 } from './util.js';

const cache = new Map();

function hashi(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// Tileable value noise with integer period p.
function tnoise(x, y, p, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a) => ((a % p) + p) % p;
  const a = hashi(m(xi), m(yi), s), b = hashi(m(xi + 1), m(yi), s);
  const c = hashi(m(xi), m(yi + 1), s), d = hashi(m(xi + 1), m(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function tfbm(x, y, basePeriod, oct = 5, seed = 1) {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let i = 0; i < oct; i++) {
    sum += amp * tnoise(x * f * basePeriod, y * f * basePeriod, basePeriod * f, seed + i * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Build color + height from a per-pixel function fn(u,v) -> [r,g,b,height]
function pixelTex(key, size, fn, { normalStrength = 0, repeat = 1, srgb = true } = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const heights = normalStrength ? new Float32Array(size * size) : null;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = fn(x / size, y / size);
      const i = (y * size + x) * 4;
      img.data[i] = r[0];
      img.data[i + 1] = r[1];
      img.data[i + 2] = r[2];
      img.data[i + 3] = 255;
      if (heights) heights[y * size + x] = r[3] ?? 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeat, repeat);
  if (srgb) map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  let normalMap = null;
  if (heights) normalMap = normalFromHeights(heights, size, normalStrength, repeat);
  const out = { map, normalMap, canvas: c };
  cache.set(key, out);
  return out;
}

function normalFromHeights(h, size, strength, repeat) {
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}

const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function asphaltTex() {
  return pixelTex('asphalt', 512, (u, v) => {
    const n = tfbm(u, v, 8, 5, 3);
    const g = tfbm(u, v, 64, 2, 9);
    const crack = Math.abs(tfbm(u, v, 4, 4, 21) - 0.5) < 0.012 ? 1 : 0;
    const patch = tfbm(u, v, 3, 3, 33) > 0.62 ? 1 : 0;
    let c = 52 + n * 34 + g * 26 - patch * 10;
    c *= crack ? 0.45 : 1;
    return [c, c, c * 1.02, n * 0.6 + g * 0.6 - crack * 1.4];
  }, { normalStrength: 3 });
}

export function concreteTex() {
  return pixelTex('concrete', 512, (u, v) => {
    const n = tfbm(u, v, 6, 5, 4);
    const s = tfbm(u, v, 2, 3, 44);
    const g = tfbm(u, v, 80, 1, 7);
    const joint = (u % 0.5 < 0.006 || v % 0.5 < 0.006) ? 1 : 0;
    let c = 128 + n * 46 + g * 18 - (s > 0.6 ? (s - 0.6) * 160 : 0);
    if (joint) c *= 0.55;
    return [c * 0.98, c * 0.97, c * 0.94, n * 0.5 + g * 0.4 - joint];
  }, { normalStrength: 2.5 });
}

export function groundTex() {
  return pixelTex('ground', 512, (u, v) => {
    const n = tfbm(u, v, 6, 5, 5);
    const d = tfbm(u, v, 3, 4, 55);
    const g = tfbm(u, v, 96, 2, 12);
    const grass = [62, 88, 40];
    const grass2 = [92, 104, 52];
    const dirt = [86, 72, 52];
    let c = mix3(grass, grass2, n);
    c = mix3(c, dirt, sat((d - 0.58) * 4));
    const k = 0.75 + g * 0.5;
    return [c[0] * k, c[1] * k, c[2] * k, g];
  }, { normalStrength: 2 });
}

export function dirtTex() {
  return pixelTex('dirt', 256, (u, v) => {
    const n = tfbm(u, v, 6, 5, 8);
    const g = tfbm(u, v, 64, 2, 2);
    const c = mix3([70, 58, 42], [110, 94, 70], n);
    const k = 0.8 + g * 0.4;
    return [c[0] * k, c[1] * k, c[2] * k, n + g];
  }, { normalStrength: 2 });
}

export function woodTex(tint = [120, 86, 56], key = 'wood') {
  return pixelTex(key + tint.join(','), 256, (u, v) => {
    const plank = Math.floor(v * 4);
    const pv = v * 4 - plank;
    const grain = tfbm(u * 0.25 + plank * 0.37, pv * 0.25, 16, 4, 6 + plank);
    const lines = Math.sin((u * 40 + grain * 8 + plank * 3) * Math.PI) * 0.5 + 0.5;
    const knot = tfbm(u, v, 5, 2, 77) > 0.8 ? 0.6 : 1;
    const edge = pv < 0.04 || pv > 0.96 ? 0.45 : 1;
    const w = 0.72 + lines * 0.2 + grain * 0.25;
    const c = tint.map((t) => t * w * knot * edge);
    return [c[0], c[1], c[2], lines * 0.3 + (edge < 1 ? -1 : 0)];
  }, { normalStrength: 2 });
}

// Painted metal with rust, scratches and road grime toward the bottom (v=1 bottom in UV space we use).
export function paintedMetalTex(hex, rustAmount = 0.5, key = '') {
  const col = new THREE.Color(hex);
  const base = [col.r * 255, col.g * 255, col.b * 255];
  const k = 'paint' + hex + rustAmount + key;
  return pixelTex(k, 512, (u, v) => {
    const n = tfbm(u, v, 4, 5, 11);
    const r = tfbm(u, v, 8, 5, 23);
    const s = tfbm(u, v, 32, 3, 31);
    const grime = sat((v - 0.55) * 2.2) * (0.6 + n * 0.6);
    const rust = sat((r - (0.78 - rustAmount * 0.25)) * 6) * rustAmount;
    const scratch = Math.abs(tfbm(u * 3, v * 0.3, 6, 3, 41) - 0.5) < 0.006 ? 0.5 : 0;
    let c = base.map((b) => b * (0.86 + n * 0.22));
    c = mix3(c, [96, 82, 64], grime * 0.55);
    const rustCol = mix3([110, 52, 22], [150, 84, 40], s);
    c = mix3(c, rustCol, rust);
    c = mix3(c, [200, 200, 195], scratch * (1 - rust));
    return [c[0], c[1], c[2], -rust * 1.2 + s * 0.15];
  }, { normalStrength: 2.2 });
}

export function rustyMetalTex() {
  return pixelTex('rusty', 256, (u, v) => {
    const n = tfbm(u, v, 4, 5, 13);
    const s = tfbm(u, v, 24, 3, 3);
    const c = mix3([92, 56, 34], [146, 92, 52], n);
    const k = 0.75 + s * 0.45;
    return [c[0] * k, c[1] * k, c[2] * k, n + s * 0.6];
  }, { normalStrength: 3 });
}

export function corrugatedTex(tint = [150, 150, 140], key = 'corr') {
  return pixelTex(key + tint, 256, (u, v) => {
    const wave = Math.sin(u * Math.PI * 24) * 0.5 + 0.5;
    const n = tfbm(u, v, 4, 4, 19);
    const rust = sat((tfbm(u, v, 6, 4, 29) - 0.6) * 4);
    let c = tint.map((t) => t * (0.7 + wave * 0.35) * (0.85 + n * 0.3));
    c = mix3(c, [120, 66, 34], rust * 0.8);
    return [c[0], c[1], c[2], wave * 2];
  }, { normalStrength: 4 });
}

export function tarpTex(tint = [74, 82, 58], key = 'tarp') {
  return pixelTex(key + tint, 256, (u, v) => {
    const weave = (Math.sin(u * 512) * Math.sin(v * 512)) * 0.5 + 0.5;
    const n = tfbm(u, v, 4, 5, 15);
    const stain = sat((tfbm(u, v, 3, 4, 59) - 0.55) * 3);
    let c = tint.map((t) => t * (0.78 + n * 0.35 + weave * 0.06));
    c = mix3(c, [50, 44, 34], stain * 0.5);
    return [c[0], c[1], c[2], weave * 0.2 + n];
  }, { normalStrength: 2 });
}

export function fabricTex(a, b, pattern = 'plaid', key = '') {
  return pixelTex('fab' + a + b + pattern + key, 256, (u, v) => {
    const ca = new THREE.Color(a), cb = new THREE.Color(b);
    const A = [ca.r * 255, ca.g * 255, ca.b * 255], B = [cb.r * 255, cb.g * 255, cb.b * 255];
    let t;
    if (pattern === 'plaid') {
      const sx = Math.floor(u * 8) % 2, sy = Math.floor(v * 8) % 2;
      t = (sx + sy) * 0.5;
      if ((u * 32) % 1 < 0.15 || (v * 32) % 1 < 0.15) t = Math.min(1, t + 0.35);
    } else if (pattern === 'stripes') {
      t = Math.floor(v * 10) % 2;
    } else {
      t = tfbm(u, v, 8, 3, 3);
    }
    const weave = (Math.sin(u * 700) * Math.sin(v * 700)) * 0.5 + 0.5;
    const n = tfbm(u, v, 6, 3, 9);
    const c = mix3(A, B, t).map((x) => x * (0.82 + weave * 0.12 + n * 0.12));
    return [c[0], c[1], c[2], weave * 0.4];
  }, { normalStrength: 1.5 });
}

export function barkTex() {
  return pixelTex('bark', 128, (u, v) => {
    const n = tfbm(u * 4, v * 0.6, 4, 4, 27);
    const ridge = Math.abs(Math.sin((u * 10 + n * 2) * Math.PI));
    const c = mix3([52, 38, 28], [96, 74, 56], ridge * 0.7 + n * 0.3);
    return [c[0], c[1], c[2], ridge];
  }, { normalStrength: 3 });
}

// Alpha textures -------------------------------------------------------------
function alphaCanvasTex(key, w, h, draw, repeat = [1, 1]) {
  if (cache.has(key)) return cache.get(key);
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

export function chainLinkTex() {
  return alphaCanvasTex('chain', 128, 128, (ctx, w) => {
    ctx.clearRect(0, 0, w, w);
    ctx.strokeStyle = '#9aa09c';
    ctx.lineWidth = 3;
    for (let i = -w; i < w * 2; i += 32) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + w, w); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(i + w, 0); ctx.lineTo(i, w); ctx.stroke();
    }
  });
}

export function grassBladeTex() {
  return alphaCanvasTex('blade', 128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const rng = mulberry32(5);
    for (let i = 0; i < 22; i++) {
      const x = 10 + rng() * (w - 20);
      const lean = (rng() - 0.5) * 30;
      const top = h * (0.05 + rng() * 0.35);
      const g = ctx.createLinearGradient(0, h, 0, top);
      const shade = 70 + rng() * 50;
      g.addColorStop(0, `rgb(${shade * 0.45},${shade * 0.7},${shade * 0.3})`);
      g.addColorStop(1, `rgb(${shade * 0.95},${shade * 1.15},${shade * 0.55})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - 3, h);
      ctx.quadraticCurveTo(x + lean * 0.4, h * 0.6, x + lean, top);
      ctx.quadraticCurveTo(x + lean * 0.4 + 2, h * 0.6, x + 3, h);
      ctx.fill();
    }
  });
}

export function flowerTex() {
  return alphaCanvasTex('flower', 64, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#4f6a2a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(32, 64); ctx.quadraticCurveTo(28, 40, 32, 22); ctx.stroke();
    ctx.fillStyle = '#c4221b';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(32 + Math.cos(a) * 7, 18 + Math.sin(a) * 6, 8, 6, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#1d1410';
    ctx.beginPath(); ctx.arc(32, 18, 3.5, 0, Math.PI * 2); ctx.fill();
  });
}

export function stripesTex(c1, c2, n = 8, key = '', diagonal = true) {
  return alphaCanvasTex('stripe' + c1 + c2 + n + key + diagonal, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = c1;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = c2;
    const step = w / n;
    for (let i = -n; i < n * 2; i += 2) {
      ctx.beginPath();
      if (diagonal) {
        ctx.moveTo(i * step, 0); ctx.lineTo((i + 1) * step, 0);
        ctx.lineTo((i + 1) * step - h, h); ctx.lineTo(i * step - h, h);
      } else {
        ctx.rect(i * step, 0, step, h);
      }
      ctx.fill();
    }
    // grime
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(40,30,20,0)');
    g.addColorStop(1, 'rgba(40,30,20,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function plateTex(text, style = 'home', code = 'F') {
  const key = 'plate' + text + style + code;
  if (cache.has(key)) return cache.get(key);
  const c = canvas(256, 64);
  const ctx = c.getContext('2d');
  const bg = style === 'home' ? '#f1eee2' : style === 'police' ? '#1f3b7a' : '#f2d34a';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 248, 56);
  if (style !== 'police') {
    ctx.fillStyle = style === 'home' ? '#b3261e' : '#1c4fa0';
    ctx.fillRect(8, 8, 26, 48);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 14px Oswald, Arial';
    ctx.textAlign = 'center';
    ctx.fillText(style === 'home' ? 'ZV' : code, 21, 38);
  }
  ctx.fillStyle = style === 'police' ? '#fff' : '#1a1a1a';
  ctx.font = 'bold 40px Oswald, Arial Narrow, Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 146, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

export function signTex(key, w, h, draw) {
  if (cache.has(key)) return cache.get(key);
  const c = canvas(w, h);
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

export function radialShadowTex() {
  return alphaCanvasTex('blob', 128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.75)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.38)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

// Glowing UV-reveal marks (hand prints, scratches, arrows) - drawn white, tinted by material.
export function uvMarkTex(seed = 1) {
  return alphaCanvasTex('uvmark' + seed, 256, 256, (ctx, w, h) => {
    const rng = mulberry32(seed * 97 + 3);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.lineCap = 'round';
    // outline rectangle of seam
    ctx.lineWidth = 5;
    ctx.setLineDash([14, 8]);
    ctx.strokeRect(22, 22, w - 44, h - 44);
    ctx.setLineDash([]);
    // smudged handprints
    for (let k = 0; k < 2; k++) {
      const cx = 60 + rng() * (w - 120), cy = 60 + rng() * (h - 120);
      ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.ellipse(cx, cy, 18, 22, rng(), 0, Math.PI * 2); ctx.fill();
      for (let f = 0; f < 4; f++) {
        ctx.beginPath();
        ctx.ellipse(cx - 15 + f * 10, cy - 30 - (f === 1 || f === 2 ? 6 : 0), 4, 10, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    // scratches
    ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      const x = 30 + rng() * (w - 60), y = 30 + rng() * (h - 60);
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rng() - 0.5) * 60, y + (rng() - 0.5) * 60);
      ctx.stroke();
    }
  });
}
