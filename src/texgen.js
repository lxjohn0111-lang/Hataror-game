// Pure pixel generators for the procedural textures (no DOM, no three.js) so they can run
// in a worker. genPixels(name, args, scale) -> { size, rgba, normal }.

export function hashi(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// Tileable value noise with integer period p.
function tnoise(x, y, p, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  let x0 = xi % p; if (x0 < 0) x0 += p;
  let y0 = yi % p; if (y0 < 0) y0 += p;
  let x1 = x0 + 1; if (x1 >= p) x1 -= p;
  let y1 = y0 + 1; if (y1 >= p) y1 -= p;
  const a = hashi(x0, y0, s), b = hashi(x1, y0, s);
  const c = hashi(x0, y1, s), d = hashi(x1, y1, s);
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

const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
// '#rrggbb' -> linear 0..255 (matches THREE.Color's sRGB -> linear conversion)
const lin = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
function hexLin(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => lin(v / 255) * 255);
}

const fields = new Map();
function metalField(size) {
  let F = fields.get(size);
  if (F) return F;
  F = new Float32Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size, i = (y * size + x) * 4;
      F[i] = tfbm(u, v, 4, 5, 11);
      F[i + 1] = tfbm(u, v, 8, 5, 23);
      F[i + 2] = tfbm(u, v, 32, 3, 31);
      F[i + 3] = Math.abs(tfbm(u * 3, v * 0.3, 6, 3, 41) - 0.5) < 0.006 ? 0.5 : 0;
    }
  }
  fields.set(size, F);
  return F;
}

// name -> (...args) => [size, fn(u, v, pixelIndex, size) -> [r, g, b, height], normalStrength]
export const GENS = {
  asphaltTex: () => {
    return [512, (u, v) => {
      const n = tfbm(u, v, 8, 5, 3);
      const g = tfbm(u, v, 64, 2, 9);
      const crack = Math.abs(tfbm(u, v, 4, 4, 21) - 0.5) < 0.012 ? 1 : 0;
      const patch = tfbm(u, v, 3, 3, 33) > 0.62 ? 1 : 0;
      let c = 52 + n * 34 + g * 26 - patch * 10;
      c *= crack ? 0.45 : 1;
      return [c, c, c * 1.02, n * 0.6 + g * 0.6 - crack * 1.4];
    }, 3];
  },
  concreteTex: () => {
    return [512, (u, v) => {
      const n = tfbm(u, v, 6, 5, 4);
      const s = tfbm(u, v, 2, 3, 44);
      const g = tfbm(u, v, 80, 1, 7);
      const joint = (u % 0.5 < 0.006 || v % 0.5 < 0.006) ? 1 : 0;
      let c = 128 + n * 46 + g * 18 - (s > 0.6 ? (s - 0.6) * 160 : 0);
      if (joint) c *= 0.55;
      return [c * 0.98, c * 0.97, c * 0.94, n * 0.5 + g * 0.4 - joint];
    }, 2.5];
  },
  groundTex: () => {
    return [512, (u, v) => {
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
    }, 2];
  },
  dirtTex: () => {
    return [256, (u, v) => {
      const n = tfbm(u, v, 6, 5, 8);
      const g = tfbm(u, v, 64, 2, 2);
      const c = mix3([70, 58, 42], [110, 94, 70], n);
      const k = 0.8 + g * 0.4;
      return [c[0] * k, c[1] * k, c[2] * k, n + g];
    }, 2];
  },
  woodTex: (tint = [120, 86, 56]) => {
    return [256, (u, v) => {
      const plank = Math.floor(v * 4);
      const pv = v * 4 - plank;
      const grain = tfbm(u * 0.25 + plank * 0.37, pv * 0.25, 16, 4, 6 + plank);
      const lines = Math.sin((u * 40 + grain * 8 + plank * 3) * Math.PI) * 0.5 + 0.5;
      const knot = tfbm(u, v, 5, 2, 77) > 0.8 ? 0.6 : 1;
      const edge = pv < 0.04 || pv > 0.96 ? 0.45 : 1;
      const w = 0.72 + lines * 0.2 + grain * 0.25;
      const c = tint.map((t) => t * w * knot * edge);
      return [c[0], c[1], c[2], lines * 0.3 + (edge < 1 ? -1 : 0)];
    }, 2];
  },
  paintedMetalTex: (hex, rustAmount = 0.5) => {
    const base = hexLin(hex);
    return [512, (u, v, i, size) => {
      // every painted metal shares the same noise, so it is computed once per size
      const F = metalField(size);
      const n = F[i * 4], r = F[i * 4 + 1], s = F[i * 4 + 2], scratch = F[i * 4 + 3];
      const grime = sat((v - 0.55) * 2.2) * (0.6 + n * 0.6);
      const rust = sat((r - (0.78 - rustAmount * 0.25)) * 6) * rustAmount;
      let c = base.map((b) => b * (0.86 + n * 0.22));
      c = mix3(c, [96, 82, 64], grime * 0.55);
      const rustCol = mix3([110, 52, 22], [150, 84, 40], s);
      c = mix3(c, rustCol, rust);
      c = mix3(c, [200, 200, 195], scratch * (1 - rust));
      return [c[0], c[1], c[2], -rust * 1.2 + s * 0.15];
    }, 2.2];
  },
  rustyMetalTex: () => {
    return [256, (u, v) => {
      const n = tfbm(u, v, 4, 5, 13);
      const s = tfbm(u, v, 24, 3, 3);
      const c = mix3([92, 56, 34], [146, 92, 52], n);
      const k = 0.75 + s * 0.45;
      return [c[0] * k, c[1] * k, c[2] * k, n + s * 0.6];
    }, 3];
  },
  corrugatedTex: (tint = [150, 150, 140]) => {
    return [256, (u, v) => {
      const wave = Math.sin(u * Math.PI * 24) * 0.5 + 0.5;
      const n = tfbm(u, v, 4, 4, 19);
      const rust = sat((tfbm(u, v, 6, 4, 29) - 0.6) * 4);
      let c = tint.map((t) => t * (0.7 + wave * 0.35) * (0.85 + n * 0.3));
      c = mix3(c, [120, 66, 34], rust * 0.8);
      return [c[0], c[1], c[2], wave * 2];
    }, 4];
  },
  tarpTex: (tint = [74, 82, 58]) => {
    return [256, (u, v) => {
      const weave = (Math.sin(u * 512) * Math.sin(v * 512)) * 0.5 + 0.5;
      const n = tfbm(u, v, 4, 5, 15);
      const stain = sat((tfbm(u, v, 3, 4, 59) - 0.55) * 3);
      let c = tint.map((t) => t * (0.78 + n * 0.35 + weave * 0.06));
      c = mix3(c, [50, 44, 34], stain * 0.5);
      return [c[0], c[1], c[2], weave * 0.2 + n];
    }, 2];
  },
  fabricTex: (a, b, pattern = 'plaid') => {
    const A = hexLin(a), B = hexLin(b);
    return [256, (u, v) => {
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
    }, 1.5];
  },
  barkTex: () => {
    return [128, (u, v) => {
      const n = tfbm(u * 4, v * 0.6, 4, 4, 27);
      const ridge = Math.abs(Math.sin((u * 10 + n * 2) * Math.PI));
      const c = mix3([52, 38, 28], [96, 74, 56], ridge * 0.7 + n * 0.3);
      return [c[0], c[1], c[2], ridge];
    }, 3];
  },
};

export function genPixels(name, args, scale = 1) {
  const [size0, fn, normalStrength] = GENS[name](...args);
  const size = Math.max(32, Math.round(size0 * scale));
  const rgba = new Uint8Array(size * size * 4);
  const h = normalStrength ? new Float32Array(size * size) : null;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = fn(x / size, y / size, y * size + x, size);
      const i = (y * size + x) * 4;
      rgba[i] = r[0] < 0 ? 0 : r[0] > 255 ? 255 : r[0];
      rgba[i + 1] = r[1] < 0 ? 0 : r[1] > 255 ? 255 : r[1];
      rgba[i + 2] = r[2] < 0 ? 0 : r[2] > 255 ? 255 : r[2];
      rgba[i + 3] = 255;
      if (h) h[y * size + x] = r[3] ?? 0;
    }
  }
  let normal = null;
  if (h) {
    // height steps are per texel of the full-size map, so keep bumps the same at lower scale
    const strength = normalStrength * (size / size0);
    normal = new Uint8Array(size * size * 4);
    const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
        const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
        const l = Math.hypot(dx, dy, 1);
        const i = (y * size + x) * 4;
        normal[i] = (-dx / l * 0.5 + 0.5) * 255;
        normal[i + 1] = (dy / l * 0.5 + 0.5) * 255;
        normal[i + 2] = (1 / l * 0.5 + 0.5) * 255;
        normal[i + 3] = 255;
      }
    }
  }
  return { size, rgba, normal };
}
