// Visual guidance for the training day: a bouncing 3D arrow over the target, a flowing trail of
// chevrons on the ground, an edge arrow when the target is off screen, and a pointing arrow with a
// pulsing ring for UI elements (folder fields, buttons). Labels are a key cap or a number plus at
// most one word.
import * as THREE from 'three';
import { G } from './core.js';

const GOLD = 0xffc94a;
const ARROW_SVG = '<svg viewBox="0 0 64 64"><path d="M32 60 8 30h14V4h20v26h14z"/></svg>';
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

function onTop(m, order = 1000) {
  m.renderOrder = order;
  m.material.depthTest = false;
  m.material.depthWrite = false;
  m.material.transparent = true;
  m.frustumCulled = false;
  return m;
}

export class Guide {
  constructor(scene) {
    // --- 3D arrow: dark outline behind a gold arrow, always drawn on top
    const arrow = (this.arrow = new THREE.Group());
    const parts = (mat, s) => {
      const cone = onTop(new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 0.38 * s, 20), mat()), s > 1 ? 1000 : 1001);
      cone.rotation.x = Math.PI;
      cone.position.y = 0.19;
      const shaft = onTop(new THREE.Mesh(new THREE.CylinderGeometry(0.075 * s, 0.075 * s, 0.36, 12), mat()), s > 1 ? 1000 : 1001);
      shaft.position.y = 0.5;
      arrow.add(cone, shaft);
    };
    parts(() => new THREE.MeshBasicMaterial({ color: 0x1a1206, opacity: 0.55 }), 1.28);
    parts(() => new THREE.MeshBasicMaterial({ color: GOLD }), 1);
    arrow.visible = false;
    scene.add(arrow);
    // ground ring at the target
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 40), new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    scene.add(this.ring);
    // chevron trail on the ground
    const sh = new THREE.Shape();
    sh.moveTo(-0.26, -0.12); sh.lineTo(0, 0.12); sh.lineTo(0.26, -0.12); sh.lineTo(0.26, -0.24); sh.lineTo(0, -0.02); sh.lineTo(-0.26, -0.24);
    const cg = new THREE.ShapeGeometry(sh);
    cg.rotateX(-Math.PI / 2);
    this.trailN = 40;
    this.trail = new THREE.InstancedMesh(cg, new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }), this.trailN);
    this.trail.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.trail.frustumCulled = false;
    this.trail.count = 0;
    scene.add(this.trail);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();

    // --- DOM layer
    const layer = (this.layer = document.createElement('div'));
    layer.id = 'guide';
    layer.innerHTML = `
      <div class="g-tag"></div>
      <div class="g-edge">${ARROW_SVG}</div>
      <div class="g-ui">${ARROW_SVG}<span></span></div>
      <div class="g-ring"></div>
      <div class="g-pop">✓</div>`;
    document.body.appendChild(layer);
    this.tag = layer.querySelector('.g-tag');
    this.edge = layer.querySelector('.g-edge');
    this.ui = layer.querySelector('.g-ui');
    this.uiLabel = this.ui.querySelector('span');
    this.uiRing = layer.querySelector('.g-ring');
    this.popEl = layer.querySelector('.g-pop');
    this.spec = null;
    this.t = 0;
  }

  // spec: { world: Vector3|null, label: html, trail: bool, ui: Element|null, uiLabel: html } or null
  set(spec) { this.spec = spec; }

  pop() {
    const p = this.popEl;
    p.classList.remove('show');
    void p.offsetWidth;
    p.classList.add('show');
  }

  update(dt) {
    this.t += dt;
    const s = this.spec;
    const world = s && s.world;
    const cam = G.camera;
    // 3D arrow + ring + trail
    if (world) {
      const d = cam.position.distanceTo(world);
      const k = Math.max(0.55, Math.min(2.6, d * 0.11));
      this.arrow.visible = true;
      this.arrow.position.set(world.x, world.y + 0.28 * k + Math.abs(Math.sin(this.t * 3.6)) * 0.22 * k, world.z);
      this.arrow.scale.setScalar(k);
      this.arrow.rotation.y += dt * 2.2;
      this.ring.visible = s.ring !== false && world.y < 1.6;
      this.ring.position.set(world.x, 0.03, world.z);
      this.ring.scale.setScalar(0.8 + (this.t * 0.9) % 1 * 0.6);
      this.ring.material.opacity = 0.85 * (1 - ((this.t * 0.9) % 1));
      this.updateTrail(world, s.trail !== false);
    } else {
      this.arrow.visible = this.ring.visible = false;
      this.trail.count = 0;
    }
    // screen-space: tag over the arrow, or an edge arrow toward it
    if (world && !G.paused) {
      _v.copy(this.arrow.position).add(_w.set(0, 0.75 * this.arrow.scale.y, 0)).project(cam);
      const behind = _v.z > 1;
      const W = window.innerWidth, H = window.innerHeight;
      const onScreen = !behind && Math.abs(_v.x) < 0.92 && Math.abs(_v.y) < 0.88;
      if (onScreen) {
        this.edge.style.display = 'none';
        this.tag.style.display = s.label ? 'flex' : 'none';
        if (s.label && this.tag.innerHTML !== s.label) this.tag.innerHTML = s.label;
        this.tag.style.transform = `translate(${(_v.x * 0.5 + 0.5) * W}px, ${(-_v.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
      } else {
        this.tag.style.display = 'none';
        let x = _v.x, y = _v.y;
        if (behind) { x = -x; y = -y; if (Math.abs(x) < 0.01 && Math.abs(y) < 0.01) x = 1; }
        const a = Math.atan2(y, x);
        const ex = Math.cos(a), ey = Math.sin(a);
        const sc = Math.min(0.42 * W / Math.max(1e-3, Math.abs(ex)), 0.4 * H / Math.max(1e-3, Math.abs(ey)));
        const px = W / 2 + ex * sc, py = H / 2 - ey * sc;
        this.edge.style.display = 'block';
        // the SVG arrow points down (+y on screen); rotate it toward the target
        this.edge.style.transform = `translate(${px}px, ${py}px) translate(-50%, -50%) rotate(${-a * 180 / Math.PI - 90}deg)`;
      }
    } else {
      this.tag.style.display = 'none';
      this.edge.style.display = 'none';
    }
    // UI element pointer
    const el = s && s.ui;
    if (el && el.isConnected && el.offsetParent !== null) {
      const r = el.getBoundingClientRect();
      const pad = 6;
      Object.assign(this.uiRing.style, { display: 'block', left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
      const below = r.top < 90; // no room above: point up from below
      const bob = Math.abs(Math.sin(this.t * 5)) * 10;
      const x = r.left + r.width / 2;
      const y = below ? r.bottom + 8 + bob : r.top - 8 - bob;
      this.ui.style.display = 'flex';
      this.ui.classList.toggle('up', below);
      this.ui.style.transform = `translate(${x}px, ${y}px) translate(-50%, ${below ? '0' : '-100%'})`;
      const lbl = s.uiLabel || '';
      if (this.uiLabel.innerHTML !== lbl) this.uiLabel.innerHTML = lbl;
      this.uiLabel.style.display = lbl ? 'flex' : 'none';
    } else {
      this.ui.style.display = 'none';
      this.uiRing.style.display = 'none';
    }
  }

  updateTrail(to, show) {
    const from = G.player?.pos;
    if (!show || !from || G.game?.driving) { this.trail.count = 0; return; }
    const dx = to.x - from.x, dz = to.z - from.z;
    const len = Math.hypot(dx, dz);
    if (len < 2.4) { this.trail.count = 0; return; }
    const step = 0.75, start = 1.0, end = len - 0.9;
    const off = (this.t * 1.4) % step;
    const yaw = Math.atan2(dx, dz);
    this._q.setFromAxisAngle(_w.set(0, 1, 0), yaw);
    let n = 0;
    for (let d = start + off; d < end && n < this.trailN; d += step) {
      const f = Math.min(1, (d - start) / 1.2, (end - d) / 1.2);
      this._s.setScalar(0.35 + 0.65 * Math.max(0, f));
      _v.set(from.x + (dx / len) * d, 0.035, from.z + (dz / len) * d);
      this._m.compose(_v, this._q, this._s);
      this.trail.setMatrixAt(n++, this._m);
    }
    this.trail.count = n;
    this.trail.instanceMatrix.needsUpdate = true;
  }

  clear() { this.spec = null; this.update(0); }
}
