// Procedural textures (color + optional normal maps), cached.
import * as THREE from 'three';
import { mulberry32 } from './util.js';
import { GENS, genPixels } from './texgen.js';
import { runJob } from './workers.js';

const cache = new Map();

// Pixel textures are generated in the worker pool; until a texture's pixels arrive it shows a
// neutral placeholder of the same size. texturesReady() resolves once all requested ones landed.
let SCALE = 1;
export function setTextureScale(s) { SCALE = s; }
const jobs = [];
export const texturesReady = () => Promise.all(jobs);

function dataTex(size, fill, srgb, repeat) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = fill[0]; data[i + 1] = fill[1]; data[i + 2] = fill[2]; data[i + 3] = 255; }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.flipY = true;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function pixelTex(key, name, args, { repeat = 1, srgb = true } = {}) {
  if (cache.has(key)) return cache.get(key);
  const [size0, , normalStrength] = GENS[name](...args);
  const size = Math.max(32, Math.round(size0 * SCALE));
  const map = dataTex(size, [128, 120, 110], srgb, repeat);
  const normalMap = normalStrength ? dataTex(size, [128, 128, 255], false, repeat) : null;
  const out = { map, normalMap };
  cache.set(key, out);
  const scale = SCALE;
  jobs.push(runJob('tex', { name, args, scale }, () => genPixels(name, args, scale)).then((r) => {
    map.image.data.set(r.rgba);
    map.needsUpdate = true;
    if (normalMap && r.normal) {
      normalMap.image.data.set(r.normal);
      normalMap.needsUpdate = true;
    }
  }));
  return out;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export const asphaltTex = () => pixelTex('asphalt', 'asphaltTex', []);
export const concreteTex = () => pixelTex('concrete', 'concreteTex', []);
export const groundTex = () => pixelTex('ground', 'groundTex', []);
export const dirtTex = () => pixelTex('dirt', 'dirtTex', []);
export const woodTex = (tint = [120, 86, 56], key = 'wood') => pixelTex(key + tint.join(','), 'woodTex', [tint]);
// Painted metal with rust, scratches and road grime toward the bottom.
export const paintedMetalTex = (hex, rustAmount = 0.5, key = '') => pixelTex('paint' + hex + rustAmount + key, 'paintedMetalTex', [hex, rustAmount]);
export const rustyMetalTex = () => pixelTex('rusty', 'rustyMetalTex', []);
export const corrugatedTex = (tint = [150, 150, 140], key = 'corr') => pixelTex(key + tint, 'corrugatedTex', [tint]);
export const tarpTex = (tint = [74, 82, 58], key = 'tarp') => pixelTex(key + tint, 'tarpTex', [tint]);
export const fabricTex = (a, b, pattern = 'plaid', key = '') => pixelTex('fab' + a + b + pattern + key, 'fabricTex', [a, b, pattern]);
export const barkTex = () => pixelTex('bark', 'barkTex', []);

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
