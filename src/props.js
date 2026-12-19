// Small smooth props: luggage, crates, cargo goods and contraband items.
import * as THREE from 'three';
import { rbox } from './geom.js';
import { meshShape, hex } from './sdf.js';
import { woodTex, signTex } from './textures.js';

const matCache = new Map();
function m(color, rough = 0.6, metal = 0, extra = {}) {
  const k = `${color}|${rough}|${metal}|${JSON.stringify(extra)}`;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }));
  return matCache.get(k);
}
function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = true;
  return o;
}
let woodMat;
function wood() {
  if (!woodMat) { const t = woodTex([160, 118, 72], 'cratewood'); woodMat = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughness: 0.85 }); }
  return woodMat;
}

// ------------------------------------------------------------- luggage
export function makeLuggage(kind, seed = 1) {
  const g = new THREE.Group();
  const cols = ['#7a3a2a', '#3a4a6a', '#5a6a3a', '#8a6a3a', '#6a3a5a', '#2a2a2a', '#a05a2a'];
  const col = cols[seed % cols.length];
  if (kind === 'suitcase') {
    const body = mesh(rbox(0.56, 0.2, 0.4, 0.05), m(col, 0.55), 0, 0.1, 0);
    const lid = new THREE.Group();
    lid.position.set(0, 0.2, -0.2);
    const lidM = mesh(rbox(0.56, 0.035, 0.4, 0.03), m(col, 0.55), 0, 0.0, 0.2);
    lid.add(lidM);
    const handle = mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12, Math.PI), m('#1a1a1a', 0.5), 0, 0.12, 0.205, 0, 0, 0);
    handle.rotation.set(0, 0, 0);
    const handleG = new THREE.Group();
    handleG.add(handle);
    handleG.position.set(0, 0, 0);
    g.add(body, lid);
    for (const x of [-0.18, 0.18]) g.add(mesh(new THREE.BoxGeometry(0.04, 0.03, 0.02), m('#c9b26a', 0.3, 0.8), x, 0.2, 0.2));
    g.add(mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12, Math.PI), m('#1a1a1a', 0.5), 0, 0.1, 0.21, 0, 0, Math.PI / 2 * 0));
    g.userData.lid = lid;
    g.userData.openAxis = 'x';
    g.userData.size = [0.56, 0.24, 0.4];
  } else if (kind === 'duffel') {
    const geo = new THREE.CapsuleGeometry(0.13, 0.38, 6, 14);
    geo.rotateZ(Math.PI / 2);
    geo.scale(1, 0.85, 1);
    g.add(mesh(geo, m(col, 0.9), 0, 0.12, 0));
    g.add(mesh(new THREE.TorusGeometry(0.1, 0.012, 6, 16, Math.PI), m('#222', 0.8), 0, 0.22, 0));
    g.add(mesh(new THREE.BoxGeometry(0.5, 0.012, 0.012), m('#bbb', 0.3, 0.8), 0, 0.235, 0.0));
    g.userData.size = [0.64, 0.26, 0.26];
  } else {
    // cardboard box with tape
    g.add(mesh(rbox(0.42, 0.3, 0.34, 0.012), m('#b08a58', 0.9), 0, 0.15, 0));
    g.add(mesh(new THREE.BoxGeometry(0.43, 0.004, 0.06), m('#d8c89a', 0.5), 0, 0.302, 0));
    g.add(mesh(new THREE.BoxGeometry(0.06, 0.29, 0.345), m('#d8c89a', 0.5), 0, 0.15, 0));
    g.userData.size = [0.42, 0.3, 0.34];
  }
  return g;
}

// ------------------------------------------------------------- crates
export function makeCrate(prop, seed = 1) {
  const g = new THREE.Group();
  const w = wood();
  const body = mesh(rbox(0.72, 0.52, 0.6, 0.02), w, 0, 0.26, 0);
  g.add(body);
  for (const y of [0.08, 0.44]) g.add(mesh(new THREE.BoxGeometry(0.74, 0.06, 0.62), w, 0, y, 0));
  const lid = new THREE.Group();
  lid.position.set(0, 0.52, 0);
  lid.add(mesh(rbox(0.74, 0.04, 0.62, 0.01), w, 0, 0.02, 0));
  g.add(lid);
  const tex = signTex('stencil' + prop, 256, 96, (ctx, W, H) => {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(30,30,30,0.85)';
    ctx.font = 'bold 44px Oswald, Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prop.toUpperCase(), W / 2, H / 2);
  });
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.18), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
  lab.position.set(0, 0.26, 0.302);
  g.add(lab);
  g.userData.lid = lid;
  g.userData.size = [0.74, 0.56, 0.62];
  // goods visible on top inside
  const goods = makeGoods(prop, seed);
  goods.position.y = 0.36;
  goods.visible = false;
  g.add(goods);
  g.userData.goods = goods;
  return g;
}

export function makeGoods(prop, seed = 1) {
  const g = new THREE.Group();
  let rs = seed * 9301 + 49297;
  const rnd = () => ((rs = (rs * 9301 + 49297) % 233280) / 233280);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const x = -0.22 + (i % 3) * 0.22 + (rnd() - 0.5) * 0.05, z = -0.13 + Math.floor(i / 3) * 0.26 + (rnd() - 0.5) * 0.05;
    let o;
    switch (prop) {
      case 'cabbage': o = mesh(new THREE.IcosahedronGeometry(0.11, 2), m('#7aa84a', 0.8), x, 0.08, z); o.scale.set(1, 0.85, 1); break;
      case 'potato': o = mesh(new THREE.IcosahedronGeometry(0.07, 1), m('#b08a50', 0.9), x, 0.06, z); o.scale.set(1.3, 0.8, 1); break;
      case 'apple': o = mesh(new THREE.SphereGeometry(0.065, 12, 10), m(i % 2 ? '#c4392d' : '#8ab83a', 0.5), x, 0.06, z); break;
      case 'jars': o = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 12), m('#9ab87a', 0.15, 0, { transparent: true, opacity: 0.8 }), x, 0.08, z); break;
      case 'radio': o = mesh(rbox(0.2, 0.12, 0.08, 0.015), m('#5a3a2a', 0.5), x, 0.06, z); break;
      case 'tyre': o = mesh(new THREE.TorusGeometry(0.09, 0.04, 8, 16), m('#1d1d1d', 0.9), x, 0.05, z, Math.PI / 2); break;
      default: o = mesh(rbox(0.14, 0.1, 0.14, 0.02), m(['#c4392d', '#3a6aa8', '#e8b83a', '#4a9a5a'][i % 4], 0.6), x, 0.05, z, 0, rnd()); break;
    }
    g.add(o);
  }
  return g;
}

// ------------------------------------------------------------- contraband
let parrotGeo;
function parrot() {
  if (!parrotGeo) {
    const P = [
      { t: 'ellipsoid', c: [0, 0.12, 0], r: [0.065, 0.1, 0.07], mat: 'green' },
      { t: 'sphere', c: [0, 0.23, 0.02], r: 0.055, mat: 'red', k: 0.03 },
      { t: 'ellipsoid', c: [0, 0.205, 0.075], r: [0.02, 0.026, 0.03], mat: 'beak', k: 0.008 },
      { t: 'ellipsoid', c: [0.06, 0.12, -0.01], r: [0.02, 0.07, 0.05], mat: 'blue', k: 0.02 },
      { t: 'ellipsoid', c: [-0.06, 0.12, -0.01], r: [0.02, 0.07, 0.05], mat: 'blue', k: 0.02 },
      { t: 'capsule', a: [0, 0.06, -0.05], b: [0, -0.04, -0.13], ra: 0.03, rb: 0.012, mat: 'blue', k: 0.03 },
      { t: 'sphere', c: [0.032, 0.245, 0.045], r: 0.014, mat: 'white', k: 0.004 },
      { t: 'sphere', c: [-0.032, 0.245, 0.045], r: 0.014, mat: 'white', k: 0.004 },
    ];
    parrotGeo = meshShape(P, { cell: 0.005, palette: { green: hex('#3aa84a'), red: hex('#d83a2a'), beak: hex('#f2c84a'), blue: hex('#2a6ad0'), white: hex('#f8f8f0') }, ao: true, aoStep: 0.01 });
  }
  const g = new THREE.Group();
  const body = mesh(parrotGeo, m('#ffffff', 0.6, 0, { vertexColors: true }));
  g.add(body);
  for (const sx of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(0.007, 8, 6), m('#111', 0.3), sx * 0.04, 0.25, 0.052));
  g.userData.alive = body;
  return g;
}

let paintTex;
function paintingTex() {
  if (!paintTex) paintTex = signTex('painting', 256, 192, (ctx, W, H) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#e8b070'); sky.addColorStop(1, '#f6e0b0');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#4a6a4a';
    ctx.beginPath(); ctx.moveTo(0, 130); ctx.quadraticCurveTo(80, 90, 140, 120); ctx.quadraticCurveTo(200, 140, 256, 110); ctx.lineTo(256, 192); ctx.lineTo(0, 192); ctx.fill();
    ctx.fillStyle = '#f4d060'; ctx.beginPath(); ctx.arc(190, 60, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a3a2a';
    for (let i = 0; i < 6; i++) { const x = 20 + i * 18; ctx.beginPath(); ctx.moveTo(x, 135); ctx.lineTo(x + 8, 95); ctx.lineTo(x + 16, 135); ctx.fill(); }
  });
  return paintTex;
}

export function makeContraband(id) {
  const g = new THREE.Group();
  const gold = m('#e0b84a', 0.25, 0.9);
  switch (id) {
    case 'caviar':
      for (let i = 0; i < 3; i++) {
        g.add(mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 20), m('#2a3a6a', 0.35, 0.5), 0, 0.02 + i * 0.037, 0));
        g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.004, 20), gold, 0, 0.039 + i * 0.037, 0));
      }
      break;
    case 'cassettes':
      for (let i = 0; i < 4; i++) {
        g.add(mesh(rbox(0.11, 0.017, 0.07, 0.004), m('#1c1c1c', 0.4), (i % 2) * 0.004, 0.01 + i * 0.018, 0, 0, i * 0.1));
        g.add(mesh(new THREE.BoxGeometry(0.08, 0.018, 0.03), m(['#e8d8a8', '#d84a3a', '#3a8ad8', '#e8c83a'][i], 0.6), (i % 2) * 0.004, 0.01 + i * 0.018, 0.005, 0, i * 0.1));
      }
      break;
    case 'jeans':
      for (let i = 0; i < 3; i++) g.add(mesh(rbox(0.3, 0.045, 0.22, 0.02), m(['#3a5a8a', '#2e4a78', '#4a6a9a'][i], 0.95), 0, 0.023 + i * 0.045, 0, 0, i * 0.08));
      break;
    case 'watches': {
      g.add(mesh(rbox(0.22, 0.05, 0.15, 0.01), m('#3a1a1a', 0.6), 0, 0.025, 0));
      g.add(mesh(new THREE.BoxGeometry(0.2, 0.01, 0.13), m('#8a1a2a', 0.9), 0, 0.052, 0));
      for (let i = 0; i < 3; i++) {
        g.add(mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 16), gold, -0.06 + i * 0.06, 0.062, 0, Math.PI / 2));
        g.add(mesh(new THREE.CircleGeometry(0.017, 16), m('#f4f0e0', 0.3), -0.06 + i * 0.06, 0.066, 0, -Math.PI / 2));
      }
      break;
    }
    case 'parrot': return parrot();
    case 'cheese': {
      const geo = new THREE.CylinderGeometry(0.14, 0.14, 0.1, 28, 1, false, 0, Math.PI * 1.7);
      g.add(mesh(geo, m('#f2c84a', 0.7), 0, 0.05, 0));
      break;
    }
    case 'fireworks':
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 12), m(i % 2 ? '#d83a2a' : '#e8c83a', 0.6), Math.cos(a) * 0.045, 0.11, Math.sin(a) * 0.045));
      }
      g.add(mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.06, 4), m('#3a3a3a'), 0, 0.25, 0));
      break;
    case 'sausage':
      for (let i = 0; i < 3; i++) {
        const geo = new THREE.CapsuleGeometry(0.035, 0.22, 6, 12);
        geo.rotateZ(Math.PI / 2);
        g.add(mesh(geo, m('#8a3a2a', 0.6), 0, 0.035, -0.07 + i * 0.07, 0, i * 0.15));
      }
      break;
    case 'painting': {
      g.add(mesh(new THREE.BoxGeometry(0.42, 0.32, 0.03), gold, 0, 0.17, 0));
      const c = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.26), new THREE.MeshStandardMaterial({ map: paintingTex(), roughness: 0.8 }));
      c.position.set(0, 0.17, 0.016);
      g.add(c);
      g.rotation.x = -0.2;
      break;
    }
    case 'gold':
      for (let i = 0; i < 3; i++) {
        const geo = new THREE.CylinderGeometry(0.05, 0.065, 0.04, 4, 1);
        geo.rotateY(Math.PI / 4);
        geo.scale(1.6, 1, 0.8);
        g.add(mesh(geo, gold, -0.1 + i * 0.1, 0.02, 0));
      }
      break;
    case 'perfume':
      for (let i = 0; i < 3; i++) {
        const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(0.035, 0), new THREE.Vector2(0.04, 0.03), new THREE.Vector2(0.035, 0.08), new THREE.Vector2(0.012, 0.09), new THREE.Vector2(0.012, 0.11), new THREE.Vector2(0, 0.11)];
        g.add(mesh(new THREE.LatheGeometry(pts, 16), m('#d88ad8', 0.1, 0, { transparent: true, opacity: 0.85 }), -0.08 + i * 0.08, 0, 0));
        g.add(mesh(new THREE.SphereGeometry(0.018, 10, 8), gold, -0.08 + i * 0.08, 0.12, 0));
      }
      break;
    case 'stamps':
      g.add(mesh(rbox(0.26, 0.05, 0.2, 0.01), m('#6a2a2a', 0.7), 0, 0.025, 0));
      g.add(mesh(new THREE.BoxGeometry(0.245, 0.04, 0.19), m('#f0e8d0', 0.9), 0.006, 0.025, 0));
      break;
    default:
      g.add(mesh(rbox(0.2, 0.15, 0.2, 0.02), m('#888'), 0, 0.075, 0));
  }
  return g;
}

// glowing pulse used to highlight found contraband
export function sparkle() {
  const s = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.2, 32), new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  s.rotation.x = -Math.PI / 2;
  return s;
}
