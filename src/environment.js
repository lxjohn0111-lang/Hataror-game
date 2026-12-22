// The border post world: terrain, roads, forest, mountains and checkpoint structures.
import * as THREE from 'three';
import { G, addBoxCollider, addCircleCollider } from './core.js';
import { Batcher, worldUV, rbox, ribbon, cable, colorGeo, mergeGeometries } from './geom.js';
import * as T from './textures.js';
import { mulberry32, fbm2, smoothstep } from './util.js';
import { ICONS } from './icons.js';
import { UPGRADES } from './data.js';

export const mats = {};
function initMats() {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const tex = (t, extra = {}) => std({ map: t.map, normalMap: t.normalMap, roughness: 0.9, ...extra });
  mats.concrete = tex(T.concreteTex(), { roughness: 0.95 });
  mats.asphalt = tex(T.asphaltTex(), { roughness: 0.92 });
  mats.ground = tex(T.groundTex(), { roughness: 1 });
  mats.dirt = tex(T.dirtTex(), { roughness: 1 });
  mats.wood = tex(T.woodTex([118, 84, 56]));
  mats.woodDark = tex(T.woodTex([78, 56, 40], 'wd'));
  mats.woodGrey = tex(T.woodTex([120, 112, 100], 'wg'));
  mats.woodGreen = tex(T.woodTex([70, 108, 66], 'wgr'));
  mats.yellow = tex(T.paintedMetalTex('#c9a227', 0.55, 'y'), { roughness: 0.75, metalness: 0.2 });
  mats.red = tex(T.paintedMetalTex('#a3261f', 0.4, 'r'), { roughness: 0.7, metalness: 0.2 });
  mats.greyMetal = tex(T.paintedMetalTex('#6d7470', 0.5, 'g'), { roughness: 0.7, metalness: 0.35 });
  mats.greenMetal = tex(T.paintedMetalTex('#3f5a44', 0.45, 'gm'), { roughness: 0.75, metalness: 0.2 });
  mats.blueMetal = tex(T.paintedMetalTex('#2f5c8a', 0.35, 'bm'), { roughness: 0.6, metalness: 0.25 });
  mats.whiteMetal = tex(T.paintedMetalTex('#d8d4c8', 0.3, 'wm'), { roughness: 0.6, metalness: 0.2 });
  mats.rust = tex(T.rustyMetalTex(), { roughness: 0.85, metalness: 0.4 });
  mats.corrugated = tex(T.corrugatedTex([150, 150, 140]), { roughness: 0.7, metalness: 0.4, side: THREE.DoubleSide });
  mats.corrugatedRust = tex(T.corrugatedTex([130, 90, 60], 'cr'), { roughness: 0.8, metalness: 0.3, side: THREE.DoubleSide });
  mats.tarp = tex(T.tarpTex(), { roughness: 1 });
  mats.dark = std({ color: 0x1c1c1c, roughness: 0.6 });
  mats.black = std({ color: 0x101010, roughness: 0.5 });
  mats.steel = std({ color: 0x8a8f92, roughness: 0.35, metalness: 0.85 });
  mats.chrome = std({ color: 0xd9dcdf, roughness: 0.12, metalness: 1 });
  mats.rubber = std({ color: 0x1a1a1a, roughness: 0.95 });
  mats.glass = std({ color: 0x1f2a2f, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.35 });
  mats.lamp = std({ color: 0xfffbe8, emissive: 0xfff3cf, emissiveIntensity: 2.2 });
  mats.amber = std({ color: 0xffa020, emissive: 0xff8a00, emissiveIntensity: 1.6 });
  mats.redLight = std({ color: 0xff2a20, emissive: 0xff1a10, emissiveIntensity: 1.8 });
  mats.chain = std({ map: T.chainLinkTex(), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.6 });
  mats.hazard = std({ map: T.stripesTex('#d8b52a', '#1b1b1b', 8, 'hz'), roughness: 0.7 });
  mats.redWhite = std({ map: T.stripesTex('#f2efe6', '#b3261e', 6, 'rw', false), roughness: 0.6 });
  mats.blob = new THREE.MeshBasicMaterial({ map: T.radialShadowTex(), transparent: true, depthWrite: false, opacity: 0.85 });
  mats.paper = std({ color: 0xece4cf, roughness: 0.9 });
  mats.fabricRed = tex(T.fabricTex('#a83b2e', '#e8dcc0', 'plaid', 'c'));
}

// ---------------------------------------------------------------------------
// Paths (vehicle routes)
function curve(pts) {
  return new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
}
function offsetCurve(c, off, n = 120) {
  const pts = c.getSpacedPoints(n);
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    out.push(new THREE.Vector3(pts[i].x + (-dz / l) * off, 0, pts[i].z + (dx / l) * off));
  }
  return out;
}

function buildPaths() {
  const northCenter = curve([[-26, -470], [10, -350], [-12, -235], [-2, -130], [-4.25, -62], [-4.25, -30], [-4.25, -10]]);
  const inLane = offsetCurve(northCenter, -4.25, 140);
  inLane.push(new THREE.Vector3(0, 0, -5), new THREE.Vector3(0, 0, 0));
  const retLaneN = offsetCurve(northCenter, 4.25, 140).reverse();
  const ret = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(-1.6, 0, 3.2), new THREE.Vector3(-5.2, 0, 4.0), new THREE.Vector3(-8.3, 0, 0.8), new THREE.Vector3(-8.5, 0, -6), ...retLaneN.slice(2)];
  const south = curve([[0, 0], [0, 14], [0, 40], [-8, 92], [6, 165], [30, 245], [14, 335], [-26, 425], [-12, 530], [20, 640]]);
  G.paths = {
    northCenter,
    incoming: new THREE.CatmullRomCurve3(inLane, false, 'centripetal'),
    returning: new THREE.CatmullRomCurve3(ret, false, 'centripetal'),
    outgoing: south,
  };
  // road sample points for terrain / tree exclusion
  const samples = [];
  for (const c of [northCenter, south]) for (const p of c.getSpacedPoints(260)) samples.push(p);
  G.roadSamples = samples;
}

function distToRoad(x, z) {
  let best = 1e9;
  for (const p of G.roadSamples) {
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

export function terrainHeight(x, z) {
  const plaza = Math.max(Math.abs(x - 1) - 26, Math.abs(z - 2) - 24);
  const road = G._roadDistFn ? G._roadDistFn(x, z) : 50;
  const flat = Math.min(plaza, road - 7);
  const k = smoothstep(0, 40, flat);
  return (fbm2(x * 0.012, z * 0.012, 4) - 0.35) * 16 * k + (fbm2(x * 0.05, z * 0.05, 2) - 0.5) * 1.2 * k;
}

// ---------------------------------------------------------------------------
function buildTerrain(root) {
  // coarse grid lookup for road distance
  const cellSize = 8, range = 900;
  const n = Math.ceil((range * 2) / cellSize);
  const grid = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) grid[j * n + i] = distToRoad(-range + i * cellSize, -range + j * cellSize);
  G._roadDistFn = (x, z) => {
    const fx = (x + range) / cellSize, fz = (z + range) / cellSize;
    const i = Math.max(0, Math.min(n - 2, Math.floor(fx))), j = Math.max(0, Math.min(n - 2, Math.floor(fz)));
    const tx = Math.min(1, Math.max(0, fx - i)), tz = Math.min(1, Math.max(0, fz - j));
    const a = grid[j * n + i], b = grid[j * n + i + 1], c = grid[(j + 1) * n + i], d = grid[(j + 1) * n + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  };
  const size = 1700, seg = 170;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h - 0.02);
    const v = fbm2(x * 0.03 + 7, z * 0.03, 3);
    const c = new THREE.Color().setRGB(0.85 + v * 0.3, 0.9 + v * 0.2, 0.8 + v * 0.2);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size / 9, uv.getY(i) * size / 9);
  const m = mats.ground.clone();
  m.vertexColors = true;
  const mesh = new THREE.Mesh(geo, m);
  mesh.receiveShadow = true;
  root.add(mesh);

  // roads
  const heightAt = (x, z) => Math.max(0, terrainHeight(x, z)) + 0.02;
  const asphalt = mats.asphalt.clone();
  asphalt.map = asphalt.map.clone(); asphalt.map.repeat.set(1, 1); asphalt.map.needsUpdate = true;
  asphalt.normalMap = asphalt.normalMap.clone(); asphalt.normalMap.repeat.set(1, 1); asphalt.normalMap.needsUpdate = true;
  const roadDefs = [
    { c: G.paths.northCenter, w: 10.5, n: 220 },
    { c: G.paths.outgoing, w: 7.5, n: 320 },
  ];
  for (const r of roadDefs) {
    const pts = r.c.getSpacedPoints(r.n);
    const shoulder = ribbon(pts, r.w + 3.2, { heightAt: (x, z) => heightAt(x, z) - 0.008, vScale: 0.12 });
    const sm = new THREE.Mesh(shoulder, mats.dirt);
    sm.receiveShadow = true;
    root.add(sm);
    const g = ribbon(pts, r.w, { heightAt, vScale: 1 / 6 });
    const uvs = g.attributes.uv;
    for (let i = 0; i < uvs.count; i++) uvs.setX(i, uvs.getX(i) * r.w / 6);
    const rm = new THREE.Mesh(g, asphalt);
    rm.receiveShadow = true;
    root.add(rm);
    // dashed centre line
    const dashes = T.signTex('dash', 32, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(235,230,210,0.85)';
      ctx.fillRect(8, 0, 16, h * 0.55);
    });
    dashes.wrapS = dashes.wrapT = THREE.RepeatWrapping;
    const lg = ribbon(pts, 0.16, { heightAt: (x, z) => heightAt(x, z) + 0.006, vScale: 1 / 6 });
    const lm = new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ map: dashes, transparent: true, roughness: 0.8, depthWrite: false }));
    lm.receiveShadow = true;
    root.add(lm);
  }
}

// ---------------------------------------------------------------------------
// Trees: layered pine built from noisy lathe tiers with vertex colours.
function pineGeometry(seed, height) {
  const rng = mulberry32(seed);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.12 * height / 10, 0.28 * height / 10, height * 0.35, 7);
  trunk.translate(0, height * 0.175, 0);
  colorGeo(trunk, 0x4a3628);
  parts.push(trunk);
  const tiers = 7 + Math.floor(rng() * 3);
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const y0 = height * (0.18 + f * 0.74);
    const r = height * 0.24 * (1 - f * 0.82) + 0.25;
    const h = height * 0.22 * (1 - f * 0.4);
    const seg = 14;
    const geo = new THREE.ConeGeometry(r, h, seg, 2, true);
    const p = geo.attributes.position;
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = Math.atan2(z, x);
      const bottom = y < -h * 0.3;
      const jag = bottom ? 1 + Math.sin(a * 7 + t) * 0.14 + (rng() - 0.5) * 0.18 : 1;
      p.setX(i, x * jag);
      p.setZ(i, z * jag);
      if (bottom) p.setY(i, y - 0.25 * (jag - 0.85) * h);
      const shade = (y + h / 2) / h;
      const g = 0.16 + shade * 0.1 + rng() * 0.03;
      colors[i * 3] = g * 0.55; colors[i * 3 + 1] = g; colors[i * 3 + 2] = g * 0.62;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.translate(0, y0, 0);
    geo.computeVertexNormals();
    parts.push(geo.index ? geo.toNonIndexed() : geo);
  }
  const all = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    return n;
  });
  return mergeGeometries(all);
}

function buildForest(root) {
  const variants = [pineGeometry(1, 14), pineGeometry(2, 18), pineGeometry(3, 11), pineGeometry(4, 21)];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = G.windUniform;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float sway = sin(uTime * 0.9 + instanceMatrix[3].x * 0.3 + instanceMatrix[3].z * 0.2) * 0.012 * position.y;
      transformed.x += sway; transformed.z += sway * 0.6;`);
  };
  const rng = mulberry32(99);
  const lists = variants.map(() => []);
  const tries = 9000;
  for (let i = 0; i < tries; i++) {
    const a = rng() * Math.PI * 2;
    const r = 20 + Math.pow(rng(), 0.7) * 460;
    const x = Math.cos(a) * r + 2, z = Math.sin(a) * r;
    if (Math.abs(x - 1) < 24 && z > -16 && z < 22) continue;
    const dr = G._roadDistFn(x, z);
    if (dr < 9 + rng() * 4) continue;
    if (fbm2(x * 0.02, z * 0.02, 3) < 0.36 && r > 60) continue; // clearings
    const v = Math.floor(rng() * variants.length);
    const s = 0.7 + rng() * 0.6;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, terrainHeight(x, z) - 0.2, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * 6.28), new THREE.Vector3(s, s * (0.85 + rng() * 0.3), s));
    lists[v].push({ m, near: r < 70 });
  }
  variants.forEach((geo, i) => {
    const near = lists[i].filter((e) => e.near), far = lists[i].filter((e) => !e.near);
    for (const [arr, shadow] of [[near, true], [far, false]]) {
      if (!arr.length) continue;
      const im = new THREE.InstancedMesh(geo, mat, arr.length);
      arr.forEach((e, k) => im.setMatrixAt(k, e.m));
      im.castShadow = shadow;
      im.receiveShadow = true;
      root.add(im);
    }
  });
  // trunk colliders for nearby trees
  for (const l of lists) for (const e of l) {
    const p = new THREE.Vector3().setFromMatrixPosition(e.m);
    if (Math.abs(p.x) < 40 && Math.abs(p.z) < 40) addCircleCollider(p.x, p.z, 0.4);
  }
}

function buildGrass(root) {
  const blade = T.grassBladeTex();
  const geo = new THREE.PlaneGeometry(0.9, 0.55);
  geo.translate(0, 0.27, 0);
  const g2 = geo.clone().rotateY(Math.PI / 2);
  const tuft = mergeGeometries([geo, g2]);
  const mat = new THREE.MeshStandardMaterial({ map: blade, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = G.windUniform;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.x += sin(uTime * 2.0 + instanceMatrix[3].x + instanceMatrix[3].z) * 0.08 * position.y;`);
  };
  const flowerGeo = new THREE.PlaneGeometry(0.35, 0.35);
  flowerGeo.translate(0, 0.18, 0);
  const fl = mergeGeometries([flowerGeo, flowerGeo.clone().rotateY(Math.PI / 2)]);
  const fmat = new THREE.MeshStandardMaterial({ map: T.flowerTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 });
  const rng = mulberry32(7);
  const tufts = [], flowers = [];
  for (let i = 0; i < 9000; i++) {
    const x = -70 + rng() * 140, z = -60 + rng() * 140;
    if (x > -13 && x < 9.5 && z > -11 && z < 11) continue; // plaza
    if (G._roadDistFn(x, z) < 6.5) continue;
    if (x > 9 && x < 16 && z > -7 && z < 12) { if (rng() < 0.7) continue; }
    const y = terrainHeight(x, z);
    const s = 0.6 + rng() * 0.9;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * 3), new THREE.Vector3(s, s, s));
    if (rng() < 0.08 && fbm2(x * 0.08, z * 0.08) > 0.5) flowers.push(m);
    else tufts.push(m);
  }
  const im = new THREE.InstancedMesh(tuft, mat, tufts.length);
  tufts.forEach((m, i) => im.setMatrixAt(i, m));
  im.receiveShadow = true;
  root.add(im);
  const fm = new THREE.InstancedMesh(fl, fmat, flowers.length);
  flowers.forEach((m, i) => fm.setMatrixAt(i, m));
  root.add(fm);
}

function buildMountains(root) {
  const geo = new THREE.BufferGeometry();
  const rings = 26, segs = 220;
  const pos = [], col = [], idx = [];
  const snow = new THREE.Color(0xe8ecef), rock = new THREE.Color(0x6c7276), forest = new THREE.Color(0x2c3a2e);
  for (let j = 0; j <= rings; j++) {
    const r = 650 + (j / rings) * 650;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const ridge = 1 - Math.abs(fbm2(x * 0.0025, z * 0.0025, 5) * 2 - 1);
      const env = Math.sin((j / rings) * Math.PI);
      let h = (Math.pow(ridge, 2.2) * 520 + fbm2(x * 0.01, z * 0.01, 3) * 60) * env;
      if (j === 0 || j === rings) h = -20;
      pos.push(x, h - 10, z);
      const c = h > 300 + fbm2(x * 0.02, z * 0.02) * 80 ? snow : h > 140 ? rock.clone().lerp(snow, 0.15) : forest.clone().lerp(rock, h / 160);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < segs; i++) {
    const a = j * (segs + 1) + i, b = a + 1, c = a + segs + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false });
  G.hazeUniform = { value: new THREE.Color(0xc0c8c6) };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uHaze = G.hazeUniform;
    sh.fragmentShader = 'uniform vec3 uHaze;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
      gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, 0.62);`);
  };
  const m = new THREE.Mesh(geo, mat);
  root.add(m);
}

// ---------------------------------------------------------------------------
// Checkpoint structures
function M(x = 0, y = 0, z = 0, ry = 0, s = 1) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(s, s, s));
}
function box(b, w, h, d, mat, x, y, z, ry = 0, uv = 1) {
  b.add(worldUV(new THREE.BoxGeometry(w, h, d), uv), mat, M(x, y, z, ry));
}

function buildPlaza(root, b) {
  // concrete slab
  const slab = worldUV(new THREE.BoxGeometry(20, 0.18, 19), 0.25);
  b.add(slab, mats.concrete, M(-1.5, -0.06, 0.5), { castShadow: false });
  // painted lines
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e4d6, roughness: 0.8 });
  const yellowPaint = new THREE.MeshStandardMaterial({ color: 0xd6b032, roughness: 0.8 });
  b.add(new THREE.BoxGeometry(3.6, 0.01, 0.3), white, M(0, 0.035, 3.3), { castShadow: false });
  for (let z = -8; z < 9; z += 2.2) b.add(new THREE.BoxGeometry(0.12, 0.01, 1.2), yellowPaint, M(-2.3, 0.035, z), { castShadow: false });
  for (let z = -8; z < 4; z += 1) b.add(new THREE.BoxGeometry(0.12, 0.01, 0.6), white, M(1.85, 0.035, z), { castShadow: false });
  // "STOP" letters on the ground
  const stop = T.signTex('stopground', 256, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(235,230,215,0.9)';
    ctx.font = 'bold 110px Oswald, Arial Narrow, Arial';
    ctx.textAlign = 'center';
    ctx.fillText('STOP', w / 2, 105);
  });
  const sm = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshStandardMaterial({ map: stop, transparent: true, depthWrite: false, roughness: 0.8 }));
  sm.rotation.x = -Math.PI / 2;
  sm.rotation.z = Math.PI;
  sm.position.set(0, 0.04, 2.0);
  root.add(sm);
  // kerb island between lanes
  const kerb = worldUV(rbox(1.2, 0.22, 11, 0.06), 0.6);
  b.add(kerb, mats.concrete, M(-4.25, 0.08, -3.5));
  b.add(new THREE.BoxGeometry(1.0, 0.05, 10.8), mats.ground, M(-4.25, 0.2, -3.5), { castShadow: false });
}

function buildCanopy(root, b) {
  const H = 5.1;
  const posts = [[-3.4, -5], [-3.4, 5], [5.9, -5], [5.9, 5]];
  for (const [x, z] of posts) {
    // I-beam post
    box(b, 0.32, H, 0.06, mats.yellow, x, H / 2, z - 0.13);
    box(b, 0.32, H, 0.06, mats.yellow, x, H / 2, z + 0.13);
    box(b, 0.06, H, 0.26, mats.yellow, x, H / 2, z);
    box(b, 0.5, 0.25, 0.5, mats.concrete, x, 0.12, z);
    addBoxCollider(x, z, 0.25, 0.25);
  }
  // roof beams
  for (const z of [-5, 5]) box(b, 9.9, 0.45, 0.3, mats.yellow, 1.25, H + 0.2, z);
  for (const x of [-3.4, 1.25, 5.9]) box(b, 0.25, 0.35, 10.6, mats.yellow, x, H + 0.15, 0);
  // corrugated roof
  const roof = new THREE.PlaneGeometry(10.6, 11.4, 1, 1);
  roof.rotateX(-Math.PI / 2);
  const ruv = roof.attributes.uv;
  for (let i = 0; i < ruv.count; i++) ruv.setXY(i, ruv.getX(i) * 4, ruv.getY(i) * 4);
  b.add(roof, mats.corrugated, M(1.25, H + 0.45, 0));
  // fascia with stripes & sign
  for (const z of [-5.75, 5.75]) {
    const f = new THREE.BoxGeometry(10.8, 0.7, 0.12);
    b.add(f, mats.redWhite, M(1.25, H + 0.1, z));
  }
  const sign = T.signTex('canopysign', 1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1c3a2a'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e9dfc4'; ctx.lineWidth = 6; ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#efe6cf'; ctx.font = '600 70px Oswald, Arial Narrow, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('ZOLVANIA  ·  BORDER CONTROL  ·  POST 7', w / 2, h / 2 + 4);
  });
  const sg = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 0.9), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.7 }));
  sg.position.set(0.6, H + 1.0, -5.83);
  sg.rotation.y = Math.PI;
  root.add(sg);
  box(b, 7.4, 1.05, 0.08, mats.greyMetal, 0.6, H + 1.0, -5.78);
  // fluorescent tubes
  for (const x of [-1.5, 1.5]) for (const z of [-2.5, 2.5]) {
    box(b, 0.25, 0.08, 1.4, mats.greyMetal, x, H - 0.06, z);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.25, 8), mats.lamp);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(x, H - 0.13, z);
    root.add(tube);
  }
  G.world.canopyLights = new THREE.PointLight(0xfff1d6, 0, 14, 1.6);
  G.world.canopyLights.position.set(0.5, H - 0.4, 0);
  root.add(G.world.canopyLights);
}

function buildBooth(root, b) {
  const g = new THREE.Group();
  g.position.set(4.25, 0, -0.6);
  root.add(g);
  const W = 2.4, D = 2.9, H = 2.55;
  const bb = new Batcher();
  // plinth
  bb.add(worldUV(new THREE.BoxGeometry(W + 0.3, 0.3, D + 0.3), 0.6), mats.concrete, M(0, 0.15, 0));
  // lower walls (painted metal)
  bb.add(worldUV(new THREE.BoxGeometry(W, 1.05, 0.08), 0.6), mats.yellow, M(0, 0.82, -D / 2));
  bb.add(worldUV(new THREE.BoxGeometry(W, 1.05, 0.08), 0.6), mats.yellow, M(0, 0.82, D / 2));
  bb.add(worldUV(new THREE.BoxGeometry(0.08, 1.05, D), 0.6), mats.yellow, M(-W / 2, 0.82, 0));
  bb.add(worldUV(new THREE.BoxGeometry(0.08, H - 0.3, D * 0.45), 0.6), mats.yellow, M(W / 2, (H - 0.3) / 2 + 0.3, -D * 0.27));
  // corner posts & window frames
  for (const [x, z] of [[-W / 2, -D / 2], [-W / 2, D / 2], [W / 2, -D / 2], [W / 2, D / 2]]) bb.add(new THREE.BoxGeometry(0.1, H, 0.1), mats.greyMetal, M(x, H / 2 + 0.3, z));
  for (const z of [-D / 2, D / 2]) {
    bb.add(new THREE.BoxGeometry(W, 0.08, 0.12), mats.greyMetal, M(0, 1.36, z));
    bb.add(new THREE.BoxGeometry(0.06, 1.3, 0.1), mats.greyMetal, M(0, 2.0, z));
  }
  bb.add(new THREE.BoxGeometry(0.12, 0.08, D), mats.greyMetal, M(-W / 2, 1.36, 0));
  bb.add(new THREE.BoxGeometry(0.1, 1.3, 0.06), mats.greyMetal, M(-W / 2, 2.0, 0));
  bb.add(new THREE.BoxGeometry(0.14, 0.06, D + 0.04), mats.greyMetal, M(-W / 2 - 0.04, 1.4, 0)); // sill
  // roof: overhanging corrugated, slight slope
  const roof = new THREE.BoxGeometry(W + 0.9, 0.08, D + 0.9);
  bb.add(worldUV(roof, 1.2), mats.corrugatedRust, M(0, H + 0.36, 0));
  bb.add(new THREE.BoxGeometry(W + 0.95, 0.18, D + 0.95), mats.greyMetal, M(0, H + 0.26, 0));
  // interior desk etc
  bb.add(worldUV(new THREE.BoxGeometry(0.7, 0.06, D - 0.3), 1), mats.woodDark, M(-W / 2 + 0.45, 1.05, 0));
  bb.add(worldUV(new THREE.BoxGeometry(0.6, 0.95, 0.05), 1), mats.woodDark, M(-W / 2 + 0.45, 0.55, -D / 2 + 0.25));
  bb.add(new THREE.BoxGeometry(0.4, 0.25, 0.25), mats.dark, M(-W / 2 + 0.4, 1.21, 0.95)); // radio
  bb.add(new THREE.BoxGeometry(0.42, 0.04, 0.3), mats.paper, M(-W / 2 + 0.45, 1.1, -0.3));
  bb.add(new THREE.CylinderGeometry(0.04, 0.05, 0.08, 10), mats.red, M(-W / 2 + 0.4, 1.12, 0.3)); // stamp
  bb.add(new THREE.BoxGeometry(0.5, 1.9, 0.5), mats.greenMetal, M(W / 2 - 0.35, 1.25, D / 2 - 0.35)); // locker
  bb.build(g);
  // glass
  const glassSides = [[0, 2.0, -D / 2, 0, W], [0, 2.0, D / 2, 0, W], [-W / 2, 2.0, 0, Math.PI / 2, D]];
  for (const [x, y, z, ry, w] of glassSides) {
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.1, 1.2), mats.glass);
    gl.position.set(x, y, z);
    gl.rotation.y = ry;
    g.add(gl);
  }
  // beacon on roof
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.2, 12), mats.amber);
  beacon.position.set(0.7, H + 0.5, 0.8);
  g.add(beacon);
  G.world.beacon = beacon;
  // desk lamp light (warm)
  const lamp = new THREE.PointLight(0xffc98a, 1.2, 4, 2);
  lamp.position.set(-W / 2 + 0.5, 1.8, 0.2);
  g.add(lamp);
  addBoxCollider(4.25, -0.6, W / 2 + 0.15, D / 2 + 0.15);
  G.world.booth = g;
}

function buildButtonPost(root) {
  const g = new THREE.Group();
  g.position.set(2.35, 0, -3.6);
  const b = new Batcher();
  b.add(worldUV(new THREE.BoxGeometry(0.14, 1.1, 0.14), 1), mats.blueMetal, M(0, 0.55, 0));
  b.add(worldUV(rbox(0.36, 0.44, 0.22, 0.03), 1), mats.yellow, M(0, 1.25, 0));
  b.add(new THREE.BoxGeometry(0.22, 0.09, 0.02), mats.black, M(0, 1.38, -0.11));
  b.build(g);
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.06, 20), new THREE.MeshStandardMaterial({ color: 0xd42a20, roughness: 0.4, emissive: 0x400000 }));
  btn.rotation.x = Math.PI / 2;
  btn.position.set(0, 1.18, -0.12);
  g.add(btn);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.07), new THREE.MeshBasicMaterial({ color: 0xff3020 }));
  screen.position.set(0, 1.38, -0.112);
  screen.rotation.y = Math.PI;
  g.add(screen);
  g.rotation.y = 0;
  root.add(g);
  addCircleCollider(2.35, -3.6, 0.2);
  G.world.callButton = { group: g, button: btn, screen };
}

function buildBarrier(root) {
  const g = new THREE.Group();
  g.position.set(2.7, 0, 4.7);
  const b = new Batcher();
  b.add(worldUV(rbox(0.5, 1.0, 0.5, 0.04), 1), mats.yellow, M(0, 0.5, 0));
  b.add(worldUV(rbox(0.55, 0.3, 0.6, 0.04), 1), mats.greyMetal, M(0, 1.15, 0));
  b.add(worldUV(new THREE.BoxGeometry(0.5, 0.3, 0.5), 1), mats.concrete, M(0, 0.1, 0));
  b.build(g);
  const pivot = new THREE.Group();
  pivot.position.set(0, 1.15, -0.35);
  g.add(pivot);
  const arm = new THREE.Mesh(worldUV(new THREE.BoxGeometry(5.9, 0.12, 0.1), 0.6), mats.redWhite);
  const uvs = arm.geometry.attributes.uv;
  for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i), uvs.getY(i) * 0.15);
  arm.position.x = -2.85;
  arm.castShadow = true;
  pivot.add(arm);
  const cw = new THREE.Mesh(rbox(0.5, 0.26, 0.2, 0.03), mats.dark);
  cw.position.x = 0.45;
  pivot.add(cw);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mats.redLight);
  light.position.set(-5.7, 0.09, 0);
  pivot.add(light);
  // rest support on the far side
  const rest = new THREE.Group();
  const rb = new Batcher();
  rb.add(new THREE.BoxGeometry(0.1, 1.05, 0.1), mats.yellow, M(0, 0.52, 0));
  rb.add(new THREE.BoxGeometry(0.25, 0.06, 0.2), mats.yellow, M(0, 1.06, 0));
  rb.build(rest);
  rest.position.set(-3.25, 0, 4.35);
  root.add(rest);
  root.add(g);
  addBoxCollider(2.7, 4.7, 0.3, 0.3);
  G.world.barrier = { group: g, pivot, angle: 0, target: 0, collider: addBoxCollider(-0.2, 4.35, 3.0, 0.08, 0, 'barrier') };
}

function buildJerseyBarriers(b) {
  const prof = new THREE.Shape();
  prof.moveTo(-0.3, 0); prof.lineTo(0.3, 0); prof.lineTo(0.3, 0.08); prof.lineTo(0.12, 0.3); prof.lineTo(0.1, 0.8); prof.lineTo(-0.1, 0.8); prof.lineTo(-0.12, 0.3); prof.lineTo(-0.3, 0.08); prof.closePath();
  const geo = new THREE.ExtrudeGeometry(prof, { depth: 2.0, bevelEnabled: false });
  geo.translate(0, 0, -1.0);
  const g = worldUV(geo, 0.5);
  const stripe = new THREE.BoxGeometry(0.25, 0.18, 1.96);
  const place = (x, z, ry = 0) => {
    b.add(g, mats.concrete, M(x, 0, z, ry));
    b.add(stripe, mats.hazard, M(x, 0.62, z, ry));
    addBoxCollider(x, z, ry ? 1.0 : 0.3, ry ? 0.3 : 1.0, 0);
  };
  for (const z of [-7.5, -5.4]) place(1.9, z);
  for (const z of [-8.8, -6.7]) place(-2.6, z);
  for (const x of [8, 10.1]) place(x, -9.2, Math.PI / 2);
  for (const z of [6.4, 8.5]) place(-11.8, z);
}

function buildHut(root, b) {
  const g = new THREE.Group();
  g.position.set(12.2, 0, -2.2);
  g.rotation.y = -Math.PI / 2; // front (+z local) faces -x (toward the lane)
  root.add(g);
  const bb = new Batcher();
  const W = 6, D = 4, H = 2.7;
  const plankTex = T.woodTex([104, 76, 52], 'hutplanks');
  const plank = new THREE.MeshStandardMaterial({ map: plankTex.map, normalMap: plankTex.normalMap, roughness: 0.9 });
  const wall = (w, h, x, z, ry) => {
    const geo = new THREE.BoxGeometry(w, h, 0.14);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * h / 2.2, uv.getX(i) * w / 2.2);
    bb.add(geo, plank, M(x, h / 2 + 0.45, z, ry));
  };
  bb.add(worldUV(new THREE.BoxGeometry(W + 0.4, 0.45, D + 0.4), 0.5), mats.concrete, M(0, 0.22, 0));
  wall(W, H, 0, -D / 2, 0);
  wall(D, H, -W / 2, 0, Math.PI / 2);
  wall(D, H, W / 2, 0, Math.PI / 2);
  // front wall with window + door openings
  wall(1.2, H, -2.4, D / 2, 0);
  wall(0.9, H, -0.15, D / 2, 0);
  wall(1.7, H, 2.15, D / 2, 0);
  wall(1.1, 0.75, -1.25, D / 2, 0); // under window (moved down)
  const top = new THREE.BoxGeometry(1.1, 0.55, 0.14);
  bb.add(top, plank, M(-1.25, H + 0.45 - 0.27, D / 2));
  bb.add(new THREE.BoxGeometry(1.0, 0.5, 0.14), plank, M(0.8, H + 0.45 - 0.25, D / 2));
  // window frame white
  const white = new THREE.MeshStandardMaterial({ color: 0xe6e0d0, roughness: 0.7 });
  bb.add(new THREE.BoxGeometry(1.2, 0.08, 0.2), white, M(-1.25, 1.24, D / 2));
  bb.add(new THREE.BoxGeometry(1.2, 0.08, 0.2), white, M(-1.25, 2.6, D / 2));
  for (const x of [-1.8, -1.25, -0.7]) bb.add(new THREE.BoxGeometry(0.07, 1.4, 0.16), white, M(x, 1.92, D / 2));
  bb.add(new THREE.BoxGeometry(1.1, 0.06, 0.16), white, M(-1.25, 1.92, D / 2));
  // door
  bb.add(worldUV(new THREE.BoxGeometry(1.0, 2.15, 0.08), 1), mats.woodGreen, M(0.8, 1.5, D / 2 + 0.02));
  bb.add(new THREE.SphereGeometry(0.04, 8, 6), mats.steel, M(1.18, 1.5, D / 2 + 0.08));
  // roof (gabled, corrugated)
  const slope = 0.42;
  for (const s of [-1, 1]) {
    const rg = new THREE.BoxGeometry(W + 0.8, 0.06, D / 2 / Math.cos(slope) + 0.6);
    bb.add(worldUV(rg, 0.8), mats.corrugatedRust, new THREE.Matrix4().compose(new THREE.Vector3(0, H + 0.45 + 0.45, s * (D / 4 + 0.15)), new THREE.Quaternion().setFromEuler(new THREE.Euler(s * slope, 0, 0)), new THREE.Vector3(1, 1, 1)));
  }
  // gable triangles
  const tri = new THREE.Shape();
  tri.moveTo(-D / 2, 0); tri.lineTo(D / 2, 0); tri.lineTo(0, 0.95); tri.closePath();
  const tg = new THREE.ExtrudeGeometry(tri, { depth: 0.12, bevelEnabled: false });
  for (const x of [-W / 2, W / 2 - 0.12]) bb.add(worldUV(tg, 0.5), plank, new THREE.Matrix4().compose(new THREE.Vector3(x, H + 0.45, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1)));
  // chimney pipe
  bb.add(new THREE.CylinderGeometry(0.1, 0.1, 1.3, 10), mats.rust, M(1.9, H + 1.4, -0.7));
  bb.add(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 10), mats.rust, M(1.9, H + 2.05, -0.7));
  // porch
  bb.add(worldUV(new THREE.BoxGeometry(W, 0.12, 1.5), 1), mats.woodGrey, M(0, 0.5, D / 2 + 0.75));
  for (const x of [-2.8, 2.8]) bb.add(new THREE.BoxGeometry(0.12, 2.6, 0.12), mats.woodDark, M(x, 1.8, D / 2 + 1.4));
  bb.add(worldUV(new THREE.BoxGeometry(W + 0.2, 0.05, 1.7), 0.8), mats.corrugatedRust, new THREE.Matrix4().compose(new THREE.Vector3(0, 3.18, D / 2 + 0.8), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, 0, 0)), new THREE.Vector3(1, 1, 1)));
  bb.add(worldUV(new THREE.BoxGeometry(1.2, 0.25, 0.4), 1), mats.concrete, M(0.8, 0.15, D / 2 + 1.7));
  // gutter + downpipe
  bb.add(new THREE.CylinderGeometry(0.05, 0.05, W + 0.6, 8).rotateZ(Math.PI / 2), mats.rust, M(0, H + 0.55, D / 2 + 0.42));
  bb.add(new THREE.CylinderGeometry(0.04, 0.04, H + 0.2, 8), mats.rust, M(W / 2 + 0.28, (H + 0.55) / 2, D / 2 + 0.42));
  // bench
  for (const x of [-2.2, -0.6]) bb.add(new THREE.BoxGeometry(0.08, 0.45, 0.4), mats.greenMetal, M(x, 0.78, D / 2 + 0.5));
  for (let i = 0; i < 3; i++) bb.add(worldUV(new THREE.BoxGeometry(1.9, 0.04, 0.12), 1), mats.woodGreen, M(-1.4, 1.02, D / 2 + 0.36 + i * 0.14));
  for (let i = 0; i < 2; i++) bb.add(worldUV(new THREE.BoxGeometry(1.9, 0.12, 0.04), 1), mats.woodGreen, M(-1.4, 1.25 + i * 0.16, D / 2 + 0.25));
  bb.build(g);
  // window glass + curtains
  const gl = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.36), mats.glass);
  gl.position.set(-1.25, 1.92, D / 2 + 0.02);
  g.add(gl);
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.3), mats.fabricRed);
  curtain.position.set(-1.25, 1.92, D / 2 - 0.1);
  g.add(curtain);
  const inner = new THREE.PointLight(0xffc07a, 0.8, 5, 2);
  inner.position.set(-1.0, 2.2, 0.8);
  g.add(inner);
  // notice board on the porch wall (shows the daily bulletin, canvas updated by gameplay)
  const nb = document.createElement('canvas');
  nb.width = 512; nb.height = 384;
  const nbTex = new THREE.CanvasTexture(nb);
  nbTex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.05), new THREE.MeshStandardMaterial({ map: nbTex, roughness: 0.85 }));
  board.position.set(2.15, 1.85, D / 2 + 0.09);
  g.add(board);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.15, 0.05), mats.woodDark);
  frame.position.set(2.15, 1.85, D / 2 + 0.06);
  g.add(frame);
  G.world.noticeBoard = { canvas: nb, texture: nbTex, mesh: board };
  addBoxCollider(12.2, -2.2, D / 2 + 0.25, W / 2 + 0.25);
  addBoxCollider(12.2 - D / 2 - 0.75, -2.2, 0.75, W / 2, 0, 'porch');
  G.colliders[G.colliders.length - 1].disabled = true;
  G.world.hut = g;
}

function buildFlag(root, b) {
  b.add(new THREE.CylinderGeometry(0.05, 0.07, 8, 10), mats.steel, M(7.6, 4, -7.4));
  b.add(new THREE.SphereGeometry(0.09, 10, 8), mats.chrome, M(7.6, 8.05, -7.4));
  addCircleCollider(7.6, -7.4, 0.15);
  const flagTex = T.signTex('flag', 512, 320, (ctx, w, h) => {
    const cols = ['#9c1f1a', '#efe8d6', '#2e5a3a'];
    cols.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, (h / 3) * i, w, h / 3 + 1); });
    // golden pine emblem
    ctx.fillStyle = '#d8ae3a';
    ctx.beginPath();
    const cx = w * 0.3, cy = h / 2;
    for (let t = 0; t < 3; t++) {
      const y = cy - 70 + t * 38, r = 26 + t * 16;
      ctx.moveTo(cx, y - 30); ctx.lineTo(cx + r, y + 22); ctx.lineTo(cx - r, y + 22); ctx.closePath();
    }
    ctx.fill();
    ctx.fillRect(cx - 7, cy + 40, 14, 26);
    ctx.strokeStyle = '#d8ae3a'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(cx, cy - 6, 92, 0, Math.PI * 2); ctx.stroke();
  });
  const geo = new THREE.PlaneGeometry(2.4, 1.5, 24, 8);
  geo.translate(1.2, 0, 0);
  const mat = new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.9 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = G.windUniform;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float k = position.x / 2.4;
      transformed.z += sin(position.x * 2.6 - uTime * 4.0) * 0.18 * k + sin(position.y * 3.0 - uTime * 2.3) * 0.05 * k;
      transformed.y -= k * k * 0.12;`);
  };
  const flag = new THREE.Mesh(geo, mat);
  flag.position.set(7.65, 7.1, -7.4);
  flag.castShadow = true;
  root.add(flag);
}

function buildFence(root, b) {
  const geoPanel = new THREE.PlaneGeometry(3, 2.2);
  const uv = geoPanel.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3 * 2, uv.getY(i) * 2.2 * 2);
  const post = worldUV(new THREE.BoxGeometry(0.14, 2.6, 0.14), 1);
  const wire = new THREE.MeshStandardMaterial({ color: 0x777b7d, roughness: 0.5, metalness: 0.7 });
  const runs = [[-80, -12.5], [8.5, 80]];
  for (const [x0, x1] of runs) {
    for (let x = x0; x < x1; x += 3) {
      const zz = -10;
      b.add(geoPanel, mats.chain, M(x + 1.5, 1.15, zz), { castShadow: false });
      b.add(post, mats.concrete, M(x, 1.3, zz));
      b.add(new THREE.BoxGeometry(0.04, 0.5, 0.04).rotateX(-0.5), wire, M(x, 2.75, zz - 0.1));
    }
    for (const dy of [2.6, 2.8, 2.95]) {
      const c = cable(new THREE.Vector3(x0, dy, -10 - (dy - 2.5) * 0.4), new THREE.Vector3(x1, dy, -10 - (dy - 2.5) * 0.4), 0.02, 0.008, 60);
      b.add(c, wire, null, { castShadow: false });
    }
    addBoxCollider((x0 + x1) / 2, -10, (x1 - x0) / 2, 0.15);
  }
}

function buildWatchtower(root, b) {
  const x0 = -15, z0 = -12.5;
  const legH = 5.5;
  for (const [dx, dz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) {
    const leg = worldUV(new THREE.BoxGeometry(0.2, legH, 0.2), 1);
    b.add(leg, mats.woodDark, new THREE.Matrix4().compose(new THREE.Vector3(x0 + dx * 0.9, legH / 2, z0 + dz * 0.9), new THREE.Quaternion().setFromEuler(new THREE.Euler(dz * 0.06, 0, -dx * 0.06)), new THREE.Vector3(1, 1, 1)));
  }
  for (const y of [1.6, 3.6]) {
    for (const s of [-1, 1]) {
      b.add(worldUV(new THREE.BoxGeometry(2.3, 0.12, 0.08), 1), mats.woodDark, new THREE.Matrix4().compose(new THREE.Vector3(x0, y, z0 + s * 1.05), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.6 * s)), new THREE.Vector3(1, 1, 1)));
      b.add(worldUV(new THREE.BoxGeometry(0.08, 0.12, 2.3), 1), mats.woodDark, new THREE.Matrix4().compose(new THREE.Vector3(x0 + s * 1.05, y, z0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.6 * s, 0, 0)), new THREE.Vector3(1, 1, 1)));
    }
  }
  b.add(worldUV(new THREE.BoxGeometry(3, 0.15, 3), 1), mats.wood, M(x0, legH, z0));
  for (const [dx, dz, w, d] of [[0, -1.45, 3, 0.08], [0, 1.45, 3, 0.08], [-1.45, 0, 0.08, 3], [1.45, 0, 0.08, 3]]) {
    b.add(worldUV(new THREE.BoxGeometry(w, 1.0, d), 1), mats.wood, M(x0 + dx, legH + 0.55, z0 + dz));
  }
  for (const [dx, dz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) b.add(new THREE.BoxGeometry(0.1, 2.0, 0.1), mats.woodDark, M(x0 + dx, legH + 1.05, z0 + dz));
  const roof = new THREE.ConeGeometry(2.5, 1.1, 4, 1);
  roof.rotateY(Math.PI / 4);
  b.add(worldUV(roof, 0.8), mats.corrugatedRust, M(x0, legH + 2.55, z0));
  // ladder
  for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(0.06, legH + 0.3, 0.06), mats.wood, new THREE.Matrix4().compose(new THREE.Vector3(x0 + s * 0.25, legH / 2, z0 + 1.9), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, 0, 0)), new THREE.Vector3(1, 1, 1)));
  for (let y = 0.4; y < legH; y += 0.4) b.add(new THREE.BoxGeometry(0.5, 0.04, 0.04), mats.wood, M(x0, y, z0 + 1.9 + (y - legH / 2) * 0.18));
  addBoxCollider(x0, z0, 1.2, 1.2);
  // searchlight
  const sl = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.4, 14).rotateX(Math.PI / 2), mats.greyMetal);
  sl.position.set(x0 + 1.2, legH + 1.25, z0 + 1.2);
  root.add(sl);
}

function buildProps(root, b) {
  // oil drums
  const drum = worldUV(new THREE.CylinderGeometry(0.3, 0.3, 0.88, 16), 1.2);
  const rim = new THREE.TorusGeometry(0.3, 0.015, 4, 20).rotateX(Math.PI / 2);
  const drumMats = [mats.blueMetal, mats.red, mats.greenMetal, mats.rust, mats.yellow];
  const drums = [[7.3, 2.6], [7.9, 2.9], [7.5, 3.4], [-10.6, -7.2], [-11.2, -6.8], [14.6, 3.2], [9.3, -6.4]];
  drums.forEach(([x, z], i) => {
    const m = drumMats[i % drumMats.length];
    b.add(drum, m, M(x, 0.44, z, i));
    for (const y of [0.3, 0.6]) b.add(rim, m, M(x, y, z));
    addCircleCollider(x, z, 0.32);
  });
  // crates
  const crate = (x, z, s = 1, ry = 0, y = 0) => {
    const w = 0.8 * s;
    b.add(worldUV(new THREE.BoxGeometry(w, w * 0.75, w), 1.4), mats.wood, M(x, y + w * 0.375, z, ry));
    for (const d of [-1, 1]) b.add(worldUV(new THREE.BoxGeometry(w + 0.02, 0.08, 0.08), 1.4), mats.woodDark, M(x, y + w * 0.375, z + d * w * 0.46, ry));
    if (y === 0) addBoxCollider(x, z, w / 2, w / 2, ry);
  };
  crate(8.6, 3.6, 1, 0.2); crate(8.5, 3.6, 0.8, 0.5, 0.6); crate(-10.5, -4.2, 1.1, 0.1); crate(-10.6, -3.1, 0.9, -0.2); crate(14.8, -7.0, 1, 0.3);
  // pallets
  const pallet = (x, z, ry, y = 0) => {
    for (let i = 0; i < 5; i++) b.add(worldUV(new THREE.BoxGeometry(1.2, 0.03, 0.14), 1), mats.woodGrey, M(x, y + 0.13, z - 0.4 + i * 0.2, ry));
    for (const d of [-0.5, 0, 0.5]) b.add(new THREE.BoxGeometry(0.1, 0.1, 1.0), mats.woodGrey, M(x + d, y + 0.05, z, ry));
  };
  pallet(-11.0, 2.0, 0.1); pallet(-11.0, 2.0, -0.05, 0.15); pallet(15.5, 0.5, 0.4);
  // tyre stack
  const tyre = new THREE.TorusGeometry(0.3, 0.12, 8, 18).rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) b.add(tyre, mats.rubber, M(-9.8, 0.12 + i * 0.22, 6.8));
  addCircleCollider(-9.8, 6.8, 0.42);
  // jerry cans
  const can = worldUV(rbox(0.18, 0.46, 0.34, 0.03), 2);
  b.add(can, mats.red, M(7.0, 0.23, 3.7, 0.3));
  b.add(can, mats.greenMetal, M(6.8, 0.23, 3.9, 0.1));
  // sandbags wall near tower
  const bag = new THREE.SphereGeometry(0.3, 10, 6);
  bag.scale(1.4, 0.45, 0.8);
  const bagMat = new THREE.MeshStandardMaterial({ map: T.tarpTex([140, 124, 96], 'sb').map, roughness: 1 });
  for (let row = 0; row < 3; row++) for (let i = 0; i < 5; i++) b.add(bag, bagMat, M(-17.5 + i * 0.75 + (row % 2) * 0.35, 0.13 + row * 0.24, -8.5, 0.05 * i));
  addBoxCollider(-16, -8.5, 2.0, 0.35);
  // traffic cones
  const coneGeo = new THREE.ConeGeometry(0.17, 0.62, 14);
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xe0561c, roughness: 0.6 });
  for (const [x, z] of [[-2.9, -9.8], [-2.9, 9.5], [1.6, 8.9], [-6.3, 8.2], [-12.5, -9.5]]) {
    b.add(coneGeo, coneMat, M(x, 0.31, z));
    b.add(new THREE.BoxGeometry(0.4, 0.04, 0.4), coneMat, M(x, 0.02, z));
  }
  // power poles with sagging wires
  const polePts = [[-20, 14], [-20, -14], [-20, -45], [18, 16], [18, -16], [18, -48]];
  for (const [x, z] of polePts) {
    b.add(worldUV(new THREE.CylinderGeometry(0.12, 0.16, 9, 8), 1), mats.woodDark, M(x, 4.5, z));
    b.add(new THREE.BoxGeometry(1.8, 0.12, 0.12), mats.woodDark, M(x, 8.4, z));
    for (const dx of [-0.75, 0.75]) b.add(new THREE.CylinderGeometry(0.04, 0.05, 0.14, 8), mats.whiteMetal, M(x + dx, 8.55, z));
    addCircleCollider(x, z, 0.2);
  }
  const wire = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
  for (const xs of [-20, 18]) for (let i = 0; i < 2; i++) for (const dx of [-0.75, 0.75]) {
    const zA = [16, -16][i] * (xs < 0 ? 14 / 16 : 1), zB = [-16, -48][i] * (xs < 0 ? (i ? 45 / 48 : 14 / 16) : 1);
    b.add(cable(new THREE.Vector3(xs + dx, 8.6, zA), new THREE.Vector3(xs + dx, 8.6, zB), 0.9, 0.012, 24), wire, null, { castShadow: false });
  }
  // wire from pole to booth roof
  b.add(cable(new THREE.Vector3(17.25, 8.55, 16), new THREE.Vector3(5.2, 3.0, -0.6), 1.1, 0.012, 24), wire, null, { castShadow: false });
  // lamp posts
  for (const [x, z, ry] of [[-6.5, -9.3, 0], [7.4, 10.8, Math.PI]]) {
    b.add(new THREE.CylinderGeometry(0.07, 0.1, 6.5, 8), mats.greyMetal, M(x, 3.25, z));
    b.add(new THREE.BoxGeometry(0.08, 0.08, 1.4), mats.greyMetal, M(x, 6.4, z + (ry ? -0.6 : 0.6)));
    b.add(new THREE.BoxGeometry(0.3, 0.12, 0.5), mats.greyMetal, M(x, 6.35, z + (ry ? -1.2 : 1.2)));
    addCircleCollider(x, z, 0.15);
  }
  // road signs
  const speedTex = T.signTex('speed20', 128, 128, (ctx, w) => {
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(64, 64, 60, 0, 7); ctx.fill();
    ctx.strokeStyle = '#c0231c'; ctx.lineWidth = 14; ctx.beginPath(); ctx.arc(64, 64, 53, 0, 7); ctx.stroke();
    ctx.fillStyle = '#111'; ctx.font = 'bold 56px Oswald, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('20', 64, 68);
  });
  const stopTex = T.signTex('stopsign', 128, 128, (ctx) => {
    ctx.fillStyle = '#c0231c'; ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; ctx.lineTo(64 + Math.cos(a) * 62, 64 + Math.sin(a) * 62); }
    ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 40px Oswald, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('STOP', 64, 66);
  });
  const sign = (tex, x, z, ry) => {
    b.add(new THREE.CylinderGeometry(0.035, 0.035, 2.4, 8), mats.greyMetal, M(x, 1.2, z));
    const s = new THREE.Mesh(new THREE.CircleGeometry(0.34, 24), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, side: THREE.DoubleSide }));
    s.position.set(x, 2.2, z);
    s.rotation.y = ry;
    root.add(s);
    addCircleCollider(x, z, 0.1);
  };
  sign(speedTex, 2.4, -14, Math.PI);
  sign(stopTex, 1.9, -9.6, Math.PI);
  // welcome billboard
  const bill = T.signTex('billboard', 1024, 512, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#7fb0d8'); sky.addColorStop(1, '#f2dcae');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#5b7f4a';
    ctx.beginPath(); ctx.moveTo(0, h * 0.75);
    for (let x = 0; x <= w; x += 40) ctx.lineTo(x, h * 0.62 + Math.sin(x * 0.01) * 40);
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill();
    ctx.fillStyle = '#2f4a2c';
    for (let i = 0; i < 18; i++) { const x = 40 + i * 55, y = h * 0.66; ctx.beginPath(); ctx.moveTo(x, y - 90); ctx.lineTo(x + 26, y); ctx.lineTo(x - 26, y); ctx.fill(); }
    ctx.fillStyle = '#fffaf0'; ctx.strokeStyle = '#8a1f1a'; ctx.lineWidth = 10;
    ctx.font = '600 110px Oswald, Arial Narrow, Arial'; ctx.textAlign = 'center';
    ctx.strokeText('WELCOME TO ZOLVANIA', w / 2, 140); ctx.fillText('WELCOME TO ZOLVANIA', w / 2, 140);
    ctx.font = '48px Oswald, Arial'; ctx.fillStyle = '#3a2a1a';
    ctx.fillText('Land of pines, cheese & honest papers', w / 2, h - 40);
  });
  const bm = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshStandardMaterial({ map: bill, roughness: 0.8 }));
  bm.position.set(-9.5, 4.4, -16);
  bm.rotation.y = 0.35;
  root.add(bm);
  for (const dx of [-2, 2]) b.add(worldUV(new THREE.BoxGeometry(0.2, 4.4, 0.2), 1), mats.woodDark, M(-9.5 + dx * Math.cos(0.35), 2.2, -16.05 - dx * Math.sin(0.35)));
  b.add(worldUV(new THREE.BoxGeometry(6.2, 3.2, 0.1), 1), mats.woodDark, M(-9.5 - 0.05 * Math.sin(0.35), 4.4, -16.06 - 0.05 * Math.cos(0.35), 0.35));
  // evidence table (contraband gets displayed here)
  const tx = 6.6, tz = 6.3;
  b.add(worldUV(new THREE.BoxGeometry(2.6, 0.08, 1.2), 1), mats.wood, M(tx, 0.86, tz));
  for (const [dx, dz] of [[-1.2, -0.5], [1.2, -0.5], [-1.2, 0.5], [1.2, 0.5]]) b.add(new THREE.BoxGeometry(0.08, 0.84, 0.08), mats.woodDark, M(tx + dx, 0.42, tz + dz));
  addBoxCollider(tx, tz, 1.35, 0.65);
  G.world.evidenceTable = { x: tx, y: 0.9, z: tz, items: [] };
  // puddles
  const puddleMat = new THREE.MeshStandardMaterial({ color: 0x2a3030, roughness: 0.02, metalness: 0.6, transparent: true, opacity: 0.6, depthWrite: false });
  for (const [x, z, s] of [[-1.2, -6.5, 1.4], [-7.5, 5.5, 1.1], [3.0, 7.6, 0.9]]) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(s, 24), puddleMat);
    p.rotation.x = -Math.PI / 2;
    p.scale.set(1, 0.6, 1);
    p.position.set(x, 0.035, z);
    root.add(p);
  }
  // scattered paper litter
  const litter = new THREE.PlaneGeometry(0.18, 0.24).rotateX(-Math.PI / 2);
  const rng = mulberry32(3);
  for (let i = 0; i < 18; i++) b.add(litter, mats.paper, M(-12 + rng() * 26, 0.04, -8 + rng() * 18, rng() * 6), { castShadow: false });
}

// The supply shop: a striped-awning stall beside the lane, in view from where the player starts,
// with a lit sign and the tools for sale on a pegboard. A floating pin marks it from anywhere.
const SHOP_POS = { x: 4.3, z: -8.0, ry: -0.25 }; // front (+z local) faces the booth
function iconPath(ctx, name, x, y, s, color, width) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 32, s / 32);
  ctx.strokeStyle = color;
  ctx.lineWidth = width * 32 / s;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const m of ICONS[name].matchAll(/d="([^"]+)"/g)) ctx.stroke(new Path2D(m[1]));
  ctx.restore();
}
function buildShop(root) {
  const g = new THREE.Group();
  g.position.set(SHOP_POS.x, 0, SHOP_POS.z);
  g.rotation.y = SHOP_POS.ry;
  root.add(g);
  g.updateMatrixWorld(true);
  const bb = new Batcher();
  const W = 2.6, D = 1.6, H = 2.45;
  box(bb, W + 0.2, 0.12, D + 0.2, mats.concrete, 0, 0.06, 0);
  // walls: green planks, open above the counter
  box(bb, W, H, 0.08, mats.woodGreen, 0, 0.12 + H / 2, -D / 2 + 0.04);
  for (const sx of [-1, 1]) box(bb, 0.08, H, D, mats.woodGreen, sx * (W / 2 - 0.04), 0.12 + H / 2, 0);
  box(bb, W, 0.96, 0.08, mats.woodGreen, 0, 0.12 + 0.48, D / 2 - 0.04);
  box(bb, W, 0.26, 0.08, mats.woodGreen, 0, 0.12 + H - 0.13, D / 2 - 0.04);
  for (const sx of [-1, 1]) box(bb, 0.1, H, 0.1, mats.woodDark, sx * (W / 2 - 0.04), 0.12 + H / 2, D / 2 - 0.04);
  // counter, shelf and goods
  box(bb, W + 0.16, 0.06, 0.46, mats.wood, 0, 1.11, D / 2 + 0.02);
  box(bb, W - 0.3, 0.04, 0.32, mats.wood, 0, 1.0, -D / 2 + 0.26);
  const goods = [[-0.95, 0.22, 0.18, mats.red], [-0.68, 0.16, 0.24, mats.blueMetal], [-0.4, 0.26, 0.16, mats.yellow], [0.42, 0.2, 0.2, mats.greenMetal], [0.7, 0.14, 0.26, mats.red], [0.98, 0.24, 0.18, mats.whiteMetal]];
  for (const [x, h, w, m] of goods) box(bb, w, h, 0.2, m, x, 1.02 + h / 2, -D / 2 + 0.26);
  box(bb, 0.28, 0.13, 0.24, mats.greyMetal, 0.8, 1.2, D / 2 - 0.02); // till
  box(bb, 0.22, 0.1, 0.03, mats.dark, 0.8, 1.33, D / 2 - 0.1);
  // roof
  box(bb, W + 0.5, 0.14, D + 0.6, mats.greenMetal, 0, 0.12 + H + 0.07, 0.1);
  bb.add(worldUV(new THREE.BoxGeometry(W + 0.44, 0.06, D + 0.54), 1.2), mats.corrugatedRust, M(0, 0.12 + H + 0.17, 0.1));
  bb.build(g);
  // striped awning over the counter, with a valance
  const stripes = new THREE.MeshStandardMaterial({ map: T.stripesTex('#f2efe6', '#2f7d4a', 10, 'shopawning', false), roughness: 0.8, side: THREE.DoubleSide });
  const aw = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.03, 0.85), stripes);
  aw.position.set(0, 2.3, D / 2 + 0.36);
  aw.rotation.x = 0.48;
  const val = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.16, 0.02), stripes);
  val.position.set(0, 2.03, D / 2 + 0.74);
  g.add(aw, val);
  // lit sign on the roof
  const signTex = T.signTex('shopsign', 1024, 320, (ctx, w, h) => {
    ctx.fillStyle = '#173a26'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffc94a'; ctx.lineWidth = 12; ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.fillStyle = '#ffc94a'; ctx.beginPath(); ctx.arc(170, h / 2, 108, 0, 7); ctx.fill();
    iconPath(ctx, 'bag', 98, h / 2 - 72, 144, '#173a26', 13);
    ctx.fillStyle = '#fff6dc'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = '700 168px Oswald, Arial Narrow, Arial';
    ctx.fillText('SHOP', 318, 190);
    ctx.fillStyle = '#ffc94a'; ctx.font = '600 52px Oswald, Arial Narrow, Arial';
    ctx.fillText('TOOLS · UPGRADES', 322, 262);
  });
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.6 });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.75), signMat);
  sign.position.set(0, 3.12, D / 2 + 0.13);
  g.add(sign);
  const sb = new Batcher();
  sb.add(new THREE.BoxGeometry(2.5, 0.85, 0.06), mats.greyMetal, M(0, 3.12, D / 2 + 0.09));
  for (const sx of [-1, 1]) sb.add(new THREE.BoxGeometry(0.07, 0.5, 0.07), mats.greyMetal, M(sx * 0.95, 2.6, D / 2 + 0.09));
  sb.build(g);
  // pegboard with the tools on sale
  const pegTex = T.signTex('shoppeg', 512, 224, (ctx, w, h) => {
    ctx.fillStyle = '#b89668'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(60,40,20,.45)';
    for (let y = 12; y < h; y += 22) for (let x = 12; x < w; x += 22) { ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill(); }
    const row = ['knife', 'crowbar', 'uv', 'drill', 'gloves'];
    row.forEach((n, i) => iconPath(ctx, n, 18 + i * 98, 54, 88, '#2a2622', 4.5));
    ctx.font = '600 22px Oswald, Arial'; ctx.textAlign = 'center';
    row.forEach((n, i) => {
      ctx.fillStyle = '#7a1f18'; ctx.fillRect(28 + i * 98, 170, 68, 28);
      ctx.fillStyle = '#fff4dc'; ctx.fillText(`Ƶ${UPGRADES.find((u) => u.id === n)?.price ?? ''}`, 62 + i * 98, 192);
    });
  });
  const peg = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.96), new THREE.MeshStandardMaterial({ map: pegTex, roughness: 0.85 }));
  peg.position.set(0, 1.72, -D / 2 + 0.09);
  g.add(peg);
  addBoxCollider(SHOP_POS.x, SHOP_POS.z, W / 2 + 0.12, D / 2 + 0.12, SHOP_POS.ry);
  // floating pin over the stall, drawn on top of everything
  const pinTex = T.signTex('shoppin', 256, 320, (ctx, w) => {
    const cx = w / 2, cy = 118, r = 104;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.8, Math.PI * 0.2);
    ctx.lineTo(cx, 308);
    ctx.closePath();
    ctx.fillStyle = '#2f9a55'; ctx.fill();
    ctx.lineWidth = 10; ctx.strokeStyle = '#fff6dc'; ctx.stroke();
    iconPath(ctx, 'bag', cx - 50, cy - 74, 100, '#fff6dc', 9);
    ctx.fillStyle = '#fff6dc'; ctx.font = '700 46px Oswald, Arial Narrow, Arial'; ctx.textAlign = 'center';
    ctx.fillText('SHOP', cx, cy + 82);
  });
  const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: pinTex, depthTest: false, depthWrite: false, transparent: true }));
  pin.center.set(0.5, 0);
  pin.renderOrder = 990;
  pin.frustumCulled = false;
  const top = g.localToWorld(new THREE.Vector3(0, 3.6, D / 2 + 0.1));
  root.add(pin);
  G.world.shop = { group: g, pin, top, keeperSpot: g.localToWorld(new THREE.Vector3(-0.3, 0.12, -0.25)), ry: SHOP_POS.ry };
}

function buildCarport(root, b) {
  const x0 = 13.2, z0 = 8.2;
  for (const [dx, dz] of [[-2, -3], [2, -3], [-2, 3], [2, 3]]) {
    b.add(worldUV(new THREE.BoxGeometry(0.16, 2.8, 0.16), 1), mats.woodDark, M(x0 + dx, 1.4, z0 + dz));
    addCircleCollider(x0 + dx, z0 + dz, 0.15);
  }
  for (const dz of [-3, 3]) b.add(worldUV(new THREE.BoxGeometry(4.3, 0.2, 0.14), 1), mats.woodDark, M(x0, 2.85, z0 + dz));
  b.add(worldUV(new THREE.BoxGeometry(4.8, 0.06, 6.8), 0.8), mats.corrugated, new THREE.Matrix4().compose(new THREE.Vector3(x0, 3.0, z0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.12)), new THREE.Vector3(1, 1, 1)));
  b.add(worldUV(new THREE.BoxGeometry(4.6, 0.06, 6.6), 0.3), mats.concrete, M(x0, 0.03, z0), { castShadow: false });
  // workbench + tools for the restoration vibe
  b.add(worldUV(new THREE.BoxGeometry(0.7, 0.08, 2.0), 1), mats.wood, M(x0 + 1.85, 0.92, z0 - 1.6));
  for (const dz of [-0.9, 0.9]) b.add(new THREE.BoxGeometry(0.6, 0.9, 0.08), mats.woodDark, M(x0 + 1.85, 0.45, z0 - 1.6 + dz));
  b.add(new THREE.BoxGeometry(0.45, 0.2, 0.25), mats.red, M(x0 + 1.85, 1.06, z0 - 2.0));
  addBoxCollider(x0 + 1.85, z0 - 1.6, 0.4, 1.05);
  G.world.carport = { x: x0 - 0.2, z: z0, ry: -Math.PI / 2 };
  const light = new THREE.PointLight(0xffe3b0, 0.0, 8, 2);
  light.position.set(x0, 2.6, z0);
  root.add(light);
  G.world.carportLight = light;
}

export function buildWorld(scene) {
  initMats();
  G.windUniform = { value: 0 };
  const root = new THREE.Group();
  root.name = 'world';
  scene.add(root);
  buildPaths();
  buildTerrain(root);
  buildMountains(root);
  buildForest(root);
  buildGrass(root);
  const b = new Batcher();
  buildPlaza(root, b);
  buildCanopy(root, b);
  buildBooth(root, b);
  buildButtonPost(root);
  buildBarrier(root);
  buildJerseyBarriers(b);
  buildHut(root, b);
  buildFlag(root, b);
  buildFence(root, b);
  buildWatchtower(root, b);
  buildProps(root, b);
  buildCarport(root, b);
  buildShop(root);
  b.build(root);
  // play-area boundary
  addBoxCollider(1, -10.6, 40, 0.3, 0, 'bound');
  addBoxCollider(1, 17.5, 40, 0.3, 0, 'bound');
  addBoxCollider(-18.5, 3, 0.3, 30, 0, 'bound');
  addBoxCollider(19.5, 3, 0.3, 30, 0, 'bound');
  G.worldRoot = root;
  return root;
}
