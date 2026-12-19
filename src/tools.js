// First-person viewmodel: a smooth sculpted hand holding the active tool, hotbar UI and the UV lamp.
import * as THREE from 'three';
import { meshAsync, hex } from './sdf.js';
import { G } from './core.js';
import { TOOLS } from './data.js';
import { damp, clamp } from './util.js';

const ICONS = {
  hand: '<path d="M9 20v-8.5a1.5 1.5 0 013 0V17M12 16V9a1.5 1.5 0 013 0v7M15 16V8.5a1.5 1.5 0 013 0V16M18 16.5V10a1.5 1.5 0 013 0v8c0 4-3 7-7 7h-1c-2.5 0-4-1-5.5-3L5 18.5a1.6 1.6 0 012.3-2.2L9 18"/>',
  screwdriver: '<path d="M6 26l9-9M15 17l2 2M17 19l9-9-2-2-9 9"/><path d="M24 8l3-3"/>',
  uv: '<path d="M6 12h10l6-4v16l-6-4H6z"/><path d="M25 10l3-2M25 16h4M25 22l3 2"/>',
  crowbar: '<path d="M8 26L24 10c2-2 4-1 4 1"/><path d="M8 26l-3-2"/>',
  knife: '<path d="M5 22l12-12 4 4-12 12z"/><path d="M17 10l6-5 4 4-6 5"/>',
};

export class Tools {
  constructor(engine) {
    this.engine = engine;
    this.scene = engine.viewScene;
    this.cam = engine.viewCamera;
    this.current = 'hand';
    this.owned = new Set(['hand', 'screwdriver']);
    this.swap = 0; // 0..1 lowered amount
    this.pending = null;
    this.useT = 0;
    this.useKind = null;
    this.bob = 0;
    this.sway = new THREE.Vector2();
    this.holding = 0; // progress anim intensity
    this.hidden = false;
    this.setupLights();
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.buildHand();
    this.buildTools();
    this.buildHotbar();
    // UV lamp (lives in the main scene, attached to the camera)
    const spot = new THREE.SpotLight(0x9a5cff, 0, 9, 0.42, 0.55, 1.2);
    spot.position.set(0.2, -0.15, 0);
    spot.target.position.set(0, -0.1, -3);
    engine.camera.add(spot, spot.target);
    if (!engine.camera.parent) engine.scene.add(engine.camera);
    this.uvSpot = spot;
    G.uvLamp = { on: false, dir: new THREE.Vector3() };
    this.setTool('hand', true);
  }

  setupLights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xdde6ea, 0x4a4a3e, 1.4));
    const d = new THREE.DirectionalLight(0xfff3e0, 1.6);
    d.position.set(1, 2, 1.5);
    s.add(d);
    this.viewSun = d;
  }

  buildHand() {
    const palette = { skin: hex('#e2b291'), sleeve: hex('#4d5a3c'), cuff: hex('#3d4930'), nail: hex('#efcfb8') };
    const handPrims = (grip) => {
      const P = [];
      // forearm in sleeve, pointing forward (-z) and slightly up
      P.push({ t: 'capsule', a: [0.05, -0.07, 0.36], b: [0.0, 0, 0.06], ra: 0.05, rb: 0.042, mat: 'sleeve', k: 0.02 });
      P.push({ t: 'torus', c: [0, 0, 0], R: 0, r: 0, mat: 'cuff' });
      P.push({ t: 'capsule', a: [0.008, -0.005, 0.085], b: [0.0, 0, 0.055], ra: 0.048, mat: 'cuff', k: 0.01, prio: 0.004 });
      // wrist + palm
      P.push({ t: 'capsule', a: [0, 0, 0.05], b: [0, 0, -0.01], ra: 0.033, mat: 'skin', k: 0.02 });
      P.push({ t: 'box', c: [0, 0.0, -0.045], h: [0.042, 0.017, 0.045], r: 0.016, mat: 'skin', k: 0.025 });
      // fingers
      const fx = [-0.03, -0.01, 0.01, 0.03];
      const len = [0.05, 0.058, 0.055, 0.045];
      for (let i = 0; i < 4; i++) {
        const base = [fx[i], 0.004, -0.088];
        if (grip) {
          const mid = [fx[i], -0.02, -0.11 + i * 0.002];
          const tip = [fx[i] * 0.9, -0.042, -0.09];
          P.push({ t: 'capsule', a: base, b: mid, ra: 0.0105, mat: 'skin', k: 0.01 });
          P.push({ t: 'capsule', a: mid, b: tip, ra: 0.0095, rb: 0.0085, mat: 'skin', k: 0.008 });
        } else {
          const mid = [fx[i] * 1.1, 0.0, -0.088 - len[i] * 0.6];
          const tip = [fx[i] * 1.2, -0.012, -0.088 - len[i]];
          P.push({ t: 'capsule', a: base, b: mid, ra: 0.0105, mat: 'skin', k: 0.01 });
          P.push({ t: 'capsule', a: mid, b: tip, ra: 0.0095, rb: 0.0085, mat: 'skin', k: 0.008 });
        }
      }
      // thumb (character's right hand: thumb on -x side when palm faces down)
      if (grip) {
        P.push({ t: 'capsule', a: [-0.04, -0.008, -0.03], b: [-0.05, -0.02, -0.07], ra: 0.013, mat: 'skin', k: 0.015 });
        P.push({ t: 'capsule', a: [-0.05, -0.02, -0.07], b: [-0.035, -0.035, -0.095], ra: 0.011, mat: 'skin', k: 0.01 });
      } else {
        P.push({ t: 'capsule', a: [-0.04, -0.008, -0.03], b: [-0.062, -0.012, -0.065], ra: 0.013, mat: 'skin', k: 0.015 });
        P.push({ t: 'capsule', a: [-0.062, -0.012, -0.065], b: [-0.07, -0.014, -0.095], ra: 0.011, mat: 'skin', k: 0.01 });
      }
      return P.filter((p) => !(p.t === 'torus' && p.R === 0));
    };
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    // meshed in the worker pool; the geometry is swapped in when it arrives
    const hopts = { cell: 0.0045, palette, ao: true, aoStep: 0.008, detail: 1 };
    this.handOpen = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.handGrip = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.ready = Promise.all([
      meshAsync(handPrims(false), hopts).then((g) => { this.handOpen.geometry = g; }),
      meshAsync(handPrims(true), hopts).then((g) => { this.handGrip.geometry = g; }),
    ]);
    this.hand = new THREE.Group();
    this.hand.add(this.handOpen, this.handGrip);
    this.root.add(this.hand);
    this.toolMount = new THREE.Group();
    this.toolMount.position.set(0, -0.022, -0.1);
    this.hand.add(this.toolMount);
  }

  buildTools() {
    const metal = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.25, metalness: 0.9 });
    const T = {};
    // screwdriver
    {
      const g = new THREE.Group();
      const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.075, 6, 12), new THREE.MeshStandardMaterial({ color: 0xd8442a, roughness: 0.35 }));
      handle.rotation.x = Math.PI / 2;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0175, 0.0175, 0.02, 12), new THREE.MeshStandardMaterial({ color: 0xf0c030, roughness: 0.4 }));
      band.rotation.x = Math.PI / 2;
      band.position.z = -0.03;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.14, 8), metal);
      shaft.rotation.x = Math.PI / 2;
      shaft.position.z = -0.12;
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.002, 0.012), metal);
      tip.position.z = -0.195;
      g.add(handle, band, shaft, tip);
      T.screwdriver = g;
    }
    // UV lamp
    {
      const g = new THREE.Group();
      const dark = new THREE.MeshStandardMaterial({ color: 0x232527, roughness: 0.45, metalness: 0.4 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.15, 16), dark);
      body.rotation.x = Math.PI / 2;
      body.position.z = -0.03;
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.021, 0.05, 18), dark);
      head.rotation.x = Math.PI / 2;
      head.position.z = -0.13;
      this.uvLensMat = new THREE.MeshStandardMaterial({ color: 0x5a2aa8, emissive: 0x8a4aff, emissiveIntensity: 0.3, roughness: 0.2 });
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.03, 18), this.uvLensMat);
      lens.position.z = -0.156;
      lens.rotation.y = Math.PI;
      const btn = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.02), new THREE.MeshStandardMaterial({ color: 0x8a4aff }));
      btn.position.set(0, 0.021, -0.04);
      g.add(body, head, lens, btn);
      T.uv = g;
    }
    // crowbar
    {
      const g = new THREE.Group();
      const red = new THREE.MeshStandardMaterial({ color: 0xb8281e, roughness: 0.5, metalness: 0.4 });
      const pts = [new THREE.Vector3(0, 0, 0.12), new THREE.Vector3(0, 0, -0.3), new THREE.Vector3(0, 0.01, -0.36), new THREE.Vector3(0, 0.05, -0.38), new THREE.Vector3(0, 0.075, -0.36)];
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.011, 8, false), red);
      const claw = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.004, 0.03), metal);
      claw.position.set(0, -0.004, 0.13);
      g.add(tube, claw);
      T.crowbar = g;
    }
    // utility knife
    {
      const g = new THREE.Group();
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.11), new THREE.MeshStandardMaterial({ color: 0xf0b62a, roughness: 0.4 }));
      handle.position.z = -0.02;
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.017, 0.05), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.8 }));
      grip.position.z = 0.0;
      const shape = new THREE.Shape();
      shape.moveTo(0, 0); shape.lineTo(0, 0.014); shape.lineTo(0.035, 0.006); shape.lineTo(0.04, 0); shape.lineTo(0, 0);
      const bg = new THREE.ExtrudeGeometry(shape, { depth: 0.002, bevelEnabled: false });
      bg.rotateY(Math.PI / 2);
      const blade = new THREE.Mesh(bg, metal);
      blade.position.set(0.001, -0.007, -0.075);
      blade.rotation.y = Math.PI;
      g.add(handle, grip, blade);
      T.knife = g;
    }
    for (const k in T) { T[k].visible = false; this.toolMount.add(T[k]); }
    this.toolMeshes = T;
  }

  buildHotbar() {
    const bar = document.getElementById('hotbar');
    bar.innerHTML = '';
    this.slots = {};
    for (const t of TOOLS) {
      const d = document.createElement('div');
      d.className = 'slot';
      d.innerHTML = `<span class="k">${t.key}</span><svg viewBox="0 0 32 32">${ICONS[t.id]}</svg><span class="nm">${t.name}</span>`;
      // touch layout: tap a slot to switch tools
      d.addEventListener('pointerdown', (e) => { if (G.input?.touch) { e.stopPropagation(); this.onSlot?.(t.id); } });
      bar.appendChild(d);
      this.slots[t.id] = d;
    }
    this.refreshHotbar();
  }

  refreshHotbar() {
    for (const t of TOOLS) {
      const d = this.slots[t.id];
      d.classList.toggle('active', t.id === this.current);
      d.classList.toggle('locked', !this.owned.has(t.id));
    }
  }

  has(id) { return this.owned.has(id); }

  setTool(id, instant = false) {
    if (!this.owned.has(id)) return false;
    if (id === this.current && !instant) return true;
    if (instant) { this.current = id; this.applyTool(); this.refreshHotbar(); return true; }
    this.pending = id;
    return true;
  }

  applyTool() {
    for (const k in this.toolMeshes) this.toolMeshes[k].visible = k === this.current;
    this.handOpen.visible = this.current === 'hand';
    this.handGrip.visible = this.current !== 'hand';
  }

  // play a short use animation
  use(kind) { this.useKind = kind || this.current; this.useT = 1; }

  update(dt, moving, running) {
    // tool swapping
    if (this.pending) {
      this.swap = Math.min(1, this.swap + dt * 7);
      if (this.swap >= 1) { this.current = this.pending; this.pending = null; this.applyTool(); this.refreshHotbar(); G.emit?.('tool', this.current); }
    } else this.swap = Math.max(0, this.swap - dt * 6);
    const targetHide = this.hidden ? 1 : 0;
    this.hideK = damp(this.hideK ?? 0, targetHide, 8, dt);
    // bob and sway
    const sp = moving ? (running ? 1.6 : 1) : 0;
    this.bob += dt * (6 + sp * 3) * (moving ? 1 : 0.3);
    const bobAmt = moving ? 0.012 * sp : 0.002;
    const dx = clamp(-(G.input?.mouseDX || 0) * 0.0006, -0.03, 0.03), dy = clamp((G.input?.mouseDY || 0) * 0.0006, -0.03, 0.03);
    this.sway.x = damp(this.sway.x, dx, 10, dt);
    this.sway.y = damp(this.sway.y, dy, 10, dt);
    const h = this.hand;
    let px = 0.2 + this.sway.x + Math.cos(this.bob) * bobAmt;
    let py = -0.2 + this.sway.y - Math.abs(Math.sin(this.bob)) * bobAmt - this.swap * 0.25 - this.hideK * 0.4;
    let pz = -0.38;
    let rx = 0.08, ry = 0.12, rz = 0.05;
    if (this.current === 'hand') { rx = -0.05; ry = 0.25; rz = 0.25; py += 0.0; }
    if (this.current === 'uv') { ry = 0.06; rx = 0.02; }
    if (this.current === 'crowbar') { rx = 0.22; ry = 0.2; }
    // use animations
    if (this.useT > 0) {
      this.useT = Math.max(0, this.useT - dt * 2.4);
      const u = Math.sin((1 - this.useT) * Math.PI);
      switch (this.useKind) {
        case 'hand': pz -= u * 0.12; py += u * 0.03; break;
        case 'screwdriver': pz -= u * 0.07; this.toolMount.rotation.z = (1 - this.useT) * Math.PI * 4; break;
        case 'crowbar': rx += u * 0.6; py -= u * 0.06; break;
        case 'knife': px -= u * 0.12; rz -= u * 0.5; pz -= u * 0.05; break;
        default: pz -= u * 0.05;
      }
    } else if (this.holding > 0) {
      const t = G.time;
      switch (this.current) {
        case 'screwdriver': pz -= 0.06; this.toolMount.rotation.z += dt * 14; break;
        case 'crowbar': rx += 0.35 + Math.sin(t * 9) * 0.12; py -= 0.04; pz -= 0.05; break;
        case 'knife': px += Math.sin(t * 10) * 0.05; rz += Math.sin(t * 10) * 0.25; pz -= 0.06; break;
        case 'hand': pz -= 0.08 + Math.sin(t * 8) * 0.03; break;
        default: break;
      }
    } else {
      this.toolMount.rotation.z = damp(this.toolMount.rotation.z % (Math.PI * 2), 0, 8, dt);
    }
    h.position.set(px, py, pz);
    h.rotation.set(rx, ry, rz);
    this.root.visible = this.hideK < 0.98;
    // UV lamp
    const uvOn = this.current === 'uv' && !this.pending && (G.input?.held(0) || this.uvToggle) && !this.hidden;
    G.uvLamp.on = uvOn;
    this.uvSpot.intensity = damp(this.uvSpot.intensity, uvOn ? 9 : 0, 14, dt);
    this.uvLensMat.emissiveIntensity = uvOn ? 3 : 0.3;
    this.engine.camera.getWorldDirection(G.uvLamp.dir);
  }
}
