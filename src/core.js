// Shared game context, interaction registry and simple 2D collision world.
import * as THREE from 'three';

export const G = {
  engine: null,
  scene: null,
  camera: null,
  time: 0,
  dt: 0,
  paused: false,
  colliders: [],
  interactables: [],
  world: {},
  events: new EventTarget(),
};

export function emit(name, detail) {
  G.events.dispatchEvent(new CustomEvent(name, { detail }));
}
export function on(name, fn) {
  G.events.addEventListener(name, (e) => fn(e.detail));
}

// Interactable: { object, prompt(tool)->string|null, use(tool, hit), range, enabled() }
export function addInteractable(def) {
  def.range ??= 2.6;
  G.interactables.push(def);
  def.object.traverse((o) => { o.userData.interact = def; });
  return def;
}
export function removeInteractable(def) {
  const i = G.interactables.indexOf(def);
  if (i >= 0) G.interactables.splice(i, 1);
  def.object.traverse((o) => { if (o.userData.interact === def) delete o.userData.interact; });
}

// Colliders: axis-aligned or oriented boxes in XZ, and circles.
export function addBoxCollider(cx, cz, hw, hd, rot = 0, tag = null) {
  const c = { type: 'box', cx, cz, hw, hd, rot, cos: Math.cos(rot), sin: Math.sin(rot), tag };
  G.colliders.push(c);
  return c;
}
export function addCircleCollider(cx, cz, r, tag = null) {
  const c = { type: 'circle', cx, cz, r, tag };
  G.colliders.push(c);
  return c;
}
export function removeCollider(c) {
  const i = G.colliders.indexOf(c);
  if (i >= 0) G.colliders.splice(i, 1);
}
export function updateBoxCollider(c, cx, cz, rot) {
  c.cx = cx; c.cz = cz; c.rot = rot; c.cos = Math.cos(rot); c.sin = Math.sin(rot);
}

// Push a circle (player) out of colliders. Returns corrected position.
export function resolveCircle(p, r, skipTag = null) {
  for (let iter = 0; iter < 3; iter++) {
    for (const c of G.colliders) {
      if (c.disabled || (skipTag && c.tag === skipTag)) continue;
      if (c.type === 'circle') {
        const dx = p.x - c.cx, dz = p.z - c.cz;
        const d = Math.hypot(dx, dz), m = c.r + r;
        if (d < m && d > 1e-5) { p.x = c.cx + (dx / d) * m; p.z = c.cz + (dz / d) * m; }
      } else {
        // to box local space
        const dx = p.x - c.cx, dz = p.z - c.cz;
        const lx = dx * c.cos - dz * c.sin;
        const lz = dx * c.sin + dz * c.cos;
        const qx = Math.max(-c.hw, Math.min(c.hw, lx));
        const qz = Math.max(-c.hd, Math.min(c.hd, lz));
        let ox = lx - qx, oz = lz - qz;
        let d = Math.hypot(ox, oz);
        let nlx = lx, nlz = lz;
        if (d < r) {
          if (d < 1e-5) {
            // inside: push out along smallest axis
            const px = c.hw - Math.abs(lx), pz = c.hd - Math.abs(lz);
            if (px < pz) nlx = Math.sign(lx || 1) * (c.hw + r);
            else nlz = Math.sign(lz || 1) * (c.hd + r);
          } else {
            nlx = qx + (ox / d) * r;
            nlz = qz + (oz / d) * r;
          }
          p.x = c.cx + nlx * c.cos + nlz * c.sin;
          p.z = c.cz - nlx * c.sin + nlz * c.cos;
        }
      }
    }
  }
  return p;
}

export const tmpV = new THREE.Vector3();
