// First-person border officer: smooth movement, head bob, look, interaction raycast.
import * as THREE from 'three';
import { G, resolveCircle } from './core.js';
import { Input } from './input.js';
import { clamp, damp } from './util.js';

const UP = new THREE.Vector3(0, 1, 0);

export class Player {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3(2.4, 0, -1.2);
    this.vel = new THREE.Vector3();
    this.yaw = 0.45; // looking toward the incoming lane, the call button and the shop
    this.pitch = -0.08;
    this.smoothYaw = this.yaw;
    this.smoothPitch = this.pitch;
    this.eye = 1.64;
    this.bob = 0;
    this.bobAmt = 0;
    this.roll = 0;
    this.stepDist = 0;
    this.sensitivity = 0.0022;
    this.walkSpeed = 3.1;
    this.runSpeed = 5.2;
    this.speedBonus = 0;
    this.frozen = false;
    this.ray = new THREE.Raycaster();
    this.ray.far = 4;
    this.focus = null;
    this.focusHit = null;
    this.onStep = null;
    this.lookOverride = null; // {target: Vector3, t}
  }

  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.smoothYaw) * Math.cos(this.smoothPitch), Math.sin(this.smoothPitch), -Math.cos(this.smoothYaw) * Math.cos(this.smoothPitch));
  }

  update(dt) {
    if (!this.frozen && Input.look) {
      this.yaw -= Input.mouseDX * this.sensitivity;
      this.pitch -= Input.mouseDY * this.sensitivity;
      this.pitch = clamp(this.pitch, -1.45, 1.45);
    }
    if (this.lookOverride) {
      const lo = this.lookOverride;
      const d = lo.target.clone().sub(this.camera.position);
      const ty = Math.atan2(-d.x, -d.z), tp = Math.atan2(d.y, Math.hypot(d.x, d.z));
      let dy = ty - this.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      this.yaw += dy * Math.min(1, dt * 4);
      this.pitch += (tp - this.pitch) * Math.min(1, dt * 4);
      lo.t -= dt;
      if (lo.t <= 0) this.lookOverride = null;
    }
    // smoothing for buttery camera motion
    this.smoothYaw = damp(this.smoothYaw, this.yaw, 28, dt);
    this.smoothPitch = damp(this.smoothPitch, this.pitch, 28, dt);

    // movement
    let mx = 0, mz = 0;
    if (!this.frozen) {
      if (Input.down('KeyW') || Input.down('ArrowUp')) mz += 1;
      if (Input.down('KeyS') || Input.down('ArrowDown')) mz -= 1;
      if (Input.down('KeyA') || Input.down('ArrowLeft')) mx -= 1;
      if (Input.down('KeyD') || Input.down('ArrowRight')) mx += 1;
      mx += Input.axis.x;
      mz += Input.axis.y;
    }
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const running = Input.down('ShiftLeft') || Input.down('ShiftRight');
    const speed = (running ? this.runSpeed : this.walkSpeed) * (1 + this.speedBonus);
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = -fz, rz = fx;
    const tvx = (fx * mz + rx * mx) * speed, tvz = (fz * mz + rz * mx) * speed;
    const accel = len > 0 ? 11 : 13;
    this.vel.x = damp(this.vel.x, tvx, accel, dt);
    this.vel.z = damp(this.vel.z, tvz, accel, dt);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    resolveCircle(this.pos, 0.32);

    // head bob & roll
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.bobAmt = damp(this.bobAmt, clamp(hs / 3, 0, 1.4), 8, dt);
    this.bob += hs * dt * (running ? 2.3 : 2.6);
    this.stepDist += hs * dt;
    if (this.stepDist > (running ? 0.85 : 0.68)) {
      this.stepDist = 0;
      if (this.onStep) this.onStep(running);
    }
    const localStrafe = this.vel.x * rx + this.vel.z * rz;
    this.roll = damp(this.roll, -localStrafe * 0.006 - Input.mouseDX * 0.00015, 6, dt);

    const by = Math.sin(this.bob * 2) * 0.032 * this.bobAmt;
    const bx = Math.cos(this.bob) * 0.022 * this.bobAmt;
    const cam = this.camera;
    cam.position.set(this.pos.x + rx * bx, this.pos.y + this.eye + by, this.pos.z + rz * bx);
    cam.quaternion.setFromEuler(new THREE.Euler(this.smoothPitch, this.smoothYaw, this.roll, 'YXZ'));
    this.updateFocus();
  }

  updateFocus() {
    const cam = this.camera;
    const dir = this.forward();
    this.ray.set(cam.position, dir);
    const objs = [];
    for (const it of G.interactables) {
      if (it.enabled && !it.enabled()) continue;
      const p = it.object.getWorldPosition(new THREE.Vector3());
      if (p.distanceTo(cam.position) > it.range + 3) continue;
      objs.push(it.object);
    }
    const blockers = G.rayBlockers || [];
    const hits = this.ray.intersectObjects(objs.concat(blockers), true);
    this.focus = null;
    this.focusHit = null;
    for (const h of hits) {
      let o = h.object, def = null;
      while (o && !def) { def = o.userData.interact; o = o.parent; }
      if (!def) break; // blocked by something solid
      if (h.distance > def.range) break;
      if (def.enabled && !def.enabled()) continue;
      this.focus = def;
      this.focusHit = h;
      break;
    }
  }

  teleport(x, z, yaw) {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    if (yaw !== undefined) { this.yaw = this.smoothYaw = yaw; }
  }
}

export { UP };
