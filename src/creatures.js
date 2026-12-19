// Skinned SDF animals: goat, chicken and Paprika the sniffer dog.
import * as THREE from 'three';
import { meshShape, hex } from './sdf.js';
import { G, resolveCircle } from './core.js';
import { clamp, damp } from './util.js';

const geoCache = new Map();

function skinned(key, prims, bonesDef, palette, cell) {
  const names = Object.keys(bonesDef);
  const index = Object.fromEntries(names.map((n, i) => [n, i]));
  if (!geoCache.has(key)) geoCache.set(key, meshShape(prims, { cell, palette, bones: index, ao: true, aoStep: cell * 2, weightSoftness: 0.025 }));
  const geo = geoCache.get(key);
  const bones = {};
  for (const n of names) { bones[n] = new THREE.Bone(); bones[n].name = n; }
  for (const n of names) {
    const d = bonesDef[n];
    const p = d.parent ? bonesDef[d.parent].pos : [0, 0, 0];
    bones[n].position.set(d.pos[0] - p[0], d.pos[1] - p[1], d.pos[2] - p[2]);
    if (d.parent) bones[d.parent].add(bones[n]);
  }
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  mesh.add(bones[names[0]]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(names.map((n) => bones[n])));
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return { mesh, bones };
}

function legs(P, pts, mat, r) {
  for (const [name, hip, foot] of pts) P.push({ t: 'capsule', a: hip, b: foot, ra: r, rb: r * 0.75, bone: name, mat, k: 0.03 });
}

export class Animal {
  constructor(kind) {
    this.kind = kind;
    this.group = new THREE.Group();
    this.t = Math.random() * 10;
    this.vel = new THREE.Vector3();
    this.speed = 0;
    this.heading = 0;
    let built;
    if (kind === 'goat') built = this.buildGoat();
    else if (kind === 'chicken') built = this.buildChicken();
    else built = this.buildDog();
    this.mesh = built.mesh;
    this.bones = built.bones;
    this.group.add(this.mesh);
    this.state = 'idle';
  }

  buildGoat() {
    const B = {
      root: { pos: [0, 0, 0] }, body: { parent: 'root', pos: [0, 0.62, 0] }, head: { parent: 'body', pos: [0, 0.82, 0.38] },
      lfl: { parent: 'body', pos: [0.12, 0.52, 0.26] }, lfr: { parent: 'body', pos: [-0.12, 0.52, 0.26] },
      lbl: { parent: 'body', pos: [0.12, 0.52, -0.24] }, lbr: { parent: 'body', pos: [-0.12, 0.52, -0.24] }, tail: { parent: 'body', pos: [0, 0.72, -0.36] },
    };
    const P = [
      { t: 'ellipsoid', c: [0, 0.64, 0], r: [0.2, 0.2, 0.36], bone: 'body', mat: 'fur', k: 0.05 },
      { t: 'capsule', a: [0, 0.68, 0.28], b: [0, 0.86, 0.4], ra: 0.09, rb: 0.075, bone: 'head', mat: 'fur', k: 0.06 },
      { t: 'ellipsoid', c: [0, 0.88, 0.5], r: [0.085, 0.09, 0.15], bone: 'head', mat: 'fur', k: 0.04 },
      { t: 'ellipsoid', c: [0, 0.84, 0.62], r: [0.055, 0.06, 0.06], bone: 'head', mat: 'nose', k: 0.03 },
      { t: 'capsule', a: [0, 0.8, 0.56], b: [0, 0.7, 0.56], ra: 0.025, rb: 0.012, bone: 'head', mat: 'beard', k: 0.02 },
      { t: 'capsule', a: [0.05, 0.96, 0.45], b: [0.09, 1.08, 0.36], ra: 0.022, rb: 0.012, bone: 'head', mat: 'horn', k: 0.015 },
      { t: 'capsule', a: [-0.05, 0.96, 0.45], b: [-0.09, 1.08, 0.36], ra: 0.022, rb: 0.012, bone: 'head', mat: 'horn', k: 0.015 },
      { t: 'ellipsoid', c: [0.1, 0.92, 0.43], r: [0.06, 0.022, 0.03], bone: 'head', mat: 'fur', k: 0.02 },
      { t: 'ellipsoid', c: [-0.1, 0.92, 0.43], r: [0.06, 0.022, 0.03], bone: 'head', mat: 'fur', k: 0.02 },
      { t: 'capsule', a: [0, 0.7, -0.33], b: [0, 0.78, -0.42], ra: 0.03, rb: 0.015, bone: 'tail', mat: 'fur', k: 0.03 },
      { t: 'sphere', c: [0.045, 0.92, 0.56], r: 0.016, bone: 'head', mat: 'eye', k: 0.003 },
      { t: 'sphere', c: [-0.045, 0.92, 0.56], r: 0.016, bone: 'head', mat: 'eye', k: 0.003 },
    ];
    legs(P, [['lfl', [0.12, 0.56, 0.24], [0.12, 0.02, 0.26]], ['lfr', [-0.12, 0.56, 0.24], [-0.12, 0.02, 0.26]], ['lbl', [0.12, 0.56, -0.22], [0.12, 0.02, -0.24]], ['lbr', [-0.12, 0.56, -0.22], [-0.12, 0.02, -0.24]]], 'leg', 0.038);
    for (const [x, z] of [[0.12, 0.26], [-0.12, 0.26], [0.12, -0.24], [-0.12, -0.24]]) P.push({ t: 'sphere', c: [x, 0.03, z], r: 0.03, bone: z > 0 ? (x > 0 ? 'lfl' : 'lfr') : (x > 0 ? 'lbl' : 'lbr'), mat: 'hoof', k: 0.01 });
    const pal = { fur: hex('#ece6d6'), nose: hex('#d8b8a8'), beard: hex('#d8d0bc'), horn: hex('#8a7a62'), leg: hex('#e4dccb'), hoof: hex('#3a3430'), eye: hex('#2a1a10') };
    return skinned('goat', P, B, pal, 0.016);
  }

  buildChicken() {
    const B = { root: { pos: [0, 0, 0] }, body: { parent: 'root', pos: [0, 0.22, 0] }, head: { parent: 'body', pos: [0, 0.34, 0.08] }, wl: { parent: 'body', pos: [0.08, 0.26, 0] }, wr: { parent: 'body', pos: [-0.08, 0.26, 0] }, ll: { parent: 'body', pos: [0.04, 0.14, 0] }, lr: { parent: 'body', pos: [-0.04, 0.14, 0] } };
    const P = [
      { t: 'ellipsoid', c: [0, 0.22, 0], r: [0.1, 0.1, 0.13], bone: 'body', mat: 'w', k: 0.04 },
      { t: 'ellipsoid', c: [0, 0.28, -0.12], r: [0.05, 0.08, 0.05], bone: 'body', mat: 'w', k: 0.05 },
      { t: 'sphere', c: [0, 0.36, 0.1], r: 0.055, bone: 'head', mat: 'w', k: 0.05 },
      { t: 'ellipsoid', c: [0, 0.42, 0.1], r: [0.012, 0.03, 0.035], bone: 'head', mat: 'red', k: 0.01 },
      { t: 'ellipsoid', c: [0, 0.31, 0.14], r: [0.012, 0.022, 0.012], bone: 'head', mat: 'red', k: 0.01 },
      { t: 'capsule', a: [0, 0.355, 0.145], b: [0, 0.35, 0.18], ra: 0.014, rb: 0.004, bone: 'head', mat: 'beak', k: 0.008 },
      { t: 'ellipsoid', c: [0.09, 0.23, -0.01], r: [0.02, 0.06, 0.09], bone: 'wl', mat: 'w2', k: 0.02 },
      { t: 'ellipsoid', c: [-0.09, 0.23, -0.01], r: [0.02, 0.06, 0.09], bone: 'wr', mat: 'w2', k: 0.02 },
      { t: 'capsule', a: [0.04, 0.14, 0], b: [0.04, 0.01, 0.01], ra: 0.01, bone: 'll', mat: 'beak', k: 0.01 },
      { t: 'capsule', a: [-0.04, 0.14, 0], b: [-0.04, 0.01, 0.01], ra: 0.01, bone: 'lr', mat: 'beak', k: 0.01 },
      { t: 'sphere', c: [0.028, 0.37, 0.14], r: 0.009, bone: 'head', mat: 'eye', k: 0.002 },
      { t: 'sphere', c: [-0.028, 0.37, 0.14], r: 0.009, bone: 'head', mat: 'eye', k: 0.002 },
    ];
    const pal = { w: hex('#f4efe4'), w2: hex('#e6dccb'), red: hex('#d42a20'), beak: hex('#e8b030'), eye: hex('#111') };
    return skinned('chicken', P, B, pal, 0.008);
  }

  buildDog() {
    const B = {
      root: { pos: [0, 0, 0] }, body: { parent: 'root', pos: [0, 0.4, 0] }, head: { parent: 'body', pos: [0, 0.55, 0.3] },
      lfl: { parent: 'body', pos: [0.09, 0.36, 0.2] }, lfr: { parent: 'body', pos: [-0.09, 0.36, 0.2] },
      lbl: { parent: 'body', pos: [0.09, 0.36, -0.2] }, lbr: { parent: 'body', pos: [-0.09, 0.36, -0.2] }, tail: { parent: 'body', pos: [0, 0.46, -0.3] },
    };
    const P = [
      { t: 'ellipsoid', c: [0, 0.42, 0], r: [0.14, 0.14, 0.3], bone: 'body', mat: 'fur', k: 0.05 },
      { t: 'capsule', a: [0, 0.46, 0.24], b: [0, 0.58, 0.32], ra: 0.08, rb: 0.075, bone: 'head', mat: 'fur', k: 0.05 },
      { t: 'sphere', c: [0, 0.6, 0.36], r: 0.1, bone: 'head', mat: 'fur', k: 0.04 },
      { t: 'ellipsoid', c: [0, 0.56, 0.47], r: [0.055, 0.05, 0.07], bone: 'head', mat: 'muzzle', k: 0.04 },
      { t: 'sphere', c: [0, 0.585, 0.535], r: 0.022, bone: 'head', mat: 'nose', k: 0.008 },
      { t: 'ellipsoid', c: [0.09, 0.6, 0.34], r: [0.03, 0.09, 0.05], bone: 'head', mat: 'ear', k: 0.02 },
      { t: 'ellipsoid', c: [-0.09, 0.6, 0.34], r: [0.03, 0.09, 0.05], bone: 'head', mat: 'ear', k: 0.02 },
      { t: 'sphere', c: [0.042, 0.63, 0.44], r: 0.017, bone: 'head', mat: 'eye', k: 0.003 },
      { t: 'sphere', c: [-0.042, 0.63, 0.44], r: 0.017, bone: 'head', mat: 'eye', k: 0.003 },
      { t: 'capsule', a: [0, 0.46, -0.28], b: [0, 0.6, -0.42], ra: 0.03, rb: 0.018, bone: 'tail', mat: 'fur', k: 0.03 },
      { t: 'torus', c: [0, 0.5, 0.25], R: 0.075, r: 0.016, bone: 'head', mat: 'collar', k: 0.01 },
    ];
    legs(P, [['lfl', [0.09, 0.38, 0.19], [0.09, 0.02, 0.21]], ['lfr', [-0.09, 0.38, 0.19], [-0.09, 0.02, 0.21]], ['lbl', [0.09, 0.38, -0.19], [0.09, 0.02, -0.21]], ['lbr', [-0.09, 0.38, -0.19], [-0.09, 0.02, -0.21]]], 'fur', 0.035);
    const pal = { fur: hex('#c27a3e'), muzzle: hex('#e8c8a0'), nose: hex('#1a1210'), ear: hex('#8a4e26'), eye: hex('#1a1008'), collar: hex('#c4302a') };
    return skinned('dog', P, B, pal, 0.012);
  }

  // move toward a target point (x,z) at speed; returns distance
  moveTo(x, z, speed, dt) {
    const g = this.group;
    const dx = x - g.position.x, dz = z - g.position.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.05) {
      const h = Math.atan2(dx, dz);
      let dh = h - this.heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      this.heading += dh * Math.min(1, dt * 7);
      const s = Math.min(speed, d * 3);
      g.position.x += Math.sin(this.heading) * s * dt;
      g.position.z += Math.cos(this.heading) * s * dt;
      this.speed = s;
    } else this.speed = 0;
    const p = { x: g.position.x, z: g.position.z };
    resolveCircle(p, this.kind === 'chicken' ? 0.12 : 0.25);
    g.position.x = p.x; g.position.z = p.z;
    g.rotation.y = this.heading;
    return d;
  }

  animate(dt) {
    this.t += dt;
    const B = this.bones, t = this.t;
    const sp = this.speed;
    const ph = t * (this.kind === 'chicken' ? 18 : 10) * Math.min(1.6, 0.4 + sp * 0.4);
    const amp = Math.min(0.7, sp * 0.25);
    if (this.kind === 'chicken') {
      B.ll.rotation.x = Math.sin(ph) * amp * 1.2;
      B.lr.rotation.x = -Math.sin(ph) * amp * 1.2;
      const flap = this.state === 'flee' ? Math.sin(t * 30) * 0.8 : Math.sin(t * 2) * 0.05;
      B.wl.rotation.z = Math.max(0, flap);
      B.wr.rotation.z = -Math.max(0, flap);
      B.head.position.z = 0.08 + Math.sin(ph * 0.5) * 0.015 * (sp > 0.1 ? 1 : 0);
      B.body.position.y = 0.22 + Math.abs(Math.sin(ph)) * 0.02;
      return;
    }
    B.lfl.rotation.x = Math.sin(ph) * amp; B.lbr.rotation.x = Math.sin(ph) * amp;
    B.lfr.rotation.x = -Math.sin(ph) * amp; B.lbl.rotation.x = -Math.sin(ph) * amp;
    B.body.position.y = (this.kind === 'goat' ? 0.62 : 0.4) + Math.abs(Math.sin(ph)) * 0.02 * (sp > 0.1 ? 1 : 0);
    B.tail.rotation.x = this.kind === 'dog' ? 0 : Math.sin(t * 6) * 0.2;
    B.tail.rotation.y = this.kind === 'dog' ? Math.sin(t * (this.wag ? 18 : 6)) * (this.wag ? 0.6 : 0.2) : 0;
    if (this.state === 'sit' && this.kind === 'dog') {
      B.body.rotation.x = -0.45;
      B.body.position.y = 0.32;
      B.lbl.rotation.x = 1.2; B.lbr.rotation.x = 1.2;
      B.lfl.rotation.x = 0.45; B.lfr.rotation.x = 0.45;
    } else B.body.rotation.x = 0;
    B.head.rotation.x = this.state === 'graze' ? 0.7 + Math.sin(t * 4) * 0.1 : this.state === 'sniff' ? 0.45 + Math.sin(t * 14) * 0.05 : Math.sin(t * 1.3) * 0.05;
    if (this.bark > 0) { this.bark -= dt; B.head.rotation.x = -0.3 + Math.sin(t * 25) * 0.15; }
  }
}
