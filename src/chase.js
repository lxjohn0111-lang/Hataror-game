// Player driving (patrol van chases, Golden Comet joyride) with simple arcade physics.
import * as THREE from 'three';
import { G, resolveCircle } from './core.js';
import { Input } from './input.js';
import { terrainHeight } from './environment.js';
import { clamp, damp } from './util.js';

const _v = new THREE.Vector3();

export class Drive {
  constructor(vehicle, opts = {}) {
    this.v = vehicle;
    this.vmax = opts.vmax ?? 21;
    this.accel = opts.accel ?? 8.5;
    const g = vehicle.group;
    this.x = g.position.x; this.z = g.position.z;
    this.h = g.rotation.y;
    this.speed = 0;
    this.steer = 0;
    this.lookYaw = 0;
    this.lookPitch = -0.05;
    this.shake = 0;
    this.wheelbase = vehicle.S.axF - vehicle.S.axR;
    this.offroad = 0;
  }

  update(dt) {
    const v = this.v;
    const ax = Input.axis;
    const up = Input.down('KeyW') || Input.down('ArrowUp') || ax.y > 0.3;
    const down = Input.down('KeyS') || Input.down('ArrowDown') || ax.y < -0.3;
    const left = Input.down('KeyA') || Input.down('ArrowLeft');
    const right = Input.down('KeyD') || Input.down('ArrowRight');
    const hand = Input.down('Space');
    let a = 0;
    if (up) a = this.accel * (1 - Math.max(0, this.speed) / this.vmax);
    if (down) a = this.speed > 0.5 ? -16 : -5 * (1 + this.speed / 6);
    if (!up && !down) a = -Math.sign(this.speed) * Math.min(Math.abs(this.speed) / dt, 1.4);
    if (hand) a -= Math.sign(this.speed) * 10;
    this.speed += a * dt;
    this.speed = clamp(this.speed, -6, this.vmax);
    // offroad drag
    const rd = G._roadDistFn ? G._roadDistFn(this.x, this.z) : 0;
    const plaza = Math.abs(this.x - 1) < 20 && Math.abs(this.z - 2) < 17;
    this.offroad = !plaza && rd > 5.5 ? 1 : 0;
    if (this.offroad) this.speed -= this.speed * 0.9 * dt;
    // keys steer fully; the touch stick steers proportionally
    const steerIn = Input.axis.x ? clamp(-Input.axis.x * 1.4, -1, 1) : (left ? 1 : 0) - (right ? 1 : 0);
    const sTarget = steerIn * 0.55 * (1 - Math.min(0.65, Math.abs(this.speed) / 34));
    this.steer = damp(this.steer, sTarget, 7, dt);
    this.h += (this.speed * Math.tan(this.steer)) / this.wheelbase * dt * (hand ? 1.6 : 1);
    this.x += Math.sin(this.h) * this.speed * dt;
    this.z += Math.cos(this.h) * this.speed * dt;
    // keep near the roads
    if (!plaza && rd > 16) {
      // pull back toward the nearest road sample
      let best = null, bd = 1e9;
      for (const p of G.roadSamples) { const d = (p.x - this.x) ** 2 + (p.z - this.z) ** 2; if (d < bd) { bd = d; best = p; } }
      if (best) { this.x += (best.x - this.x) * dt * 2; this.z += (best.z - this.z) * dt * 2; this.speed *= 1 - dt * 2; }
    }
    // collide with static props near the post (two circles)
    for (const off of [1.2, -1.2]) {
      const p = { x: this.x + Math.sin(this.h) * off, z: this.z + Math.cos(this.h) * off };
      const ox = p.x, oz = p.z;
      resolveCircle(p, v.S.W + 0.1, 'bound');
      const dx = p.x - ox, dz = p.z - oz;
      if (dx || dz) {
        this.x += dx; this.z += dz;
        if (Math.hypot(dx, dz) > 0.02 && Math.abs(this.speed) > 4) { this.speed *= 0.5; this.shake = 0.4; this.onCrash?.(); }
      }
    }
    const y = this.offroad ? Math.max(-0.5, terrainHeight(this.x, this.z)) : 0;
    v.group.position.set(this.x, y, this.z);
    v.group.rotation.y = this.h;
    v.speed = this.speed;
    v.steer = this.steer;
    v.braking = down && this.speed > 0 ? 1 : 0;
    v.accel = up ? 1 : 0;
    v.update(dt);
    if (this.offroad) v.root.position.y += (Math.random() - 0.5) * 0.03 * Math.min(1, Math.abs(this.speed) / 6);
    // camera from the driver's seat
    if (Input.look) {
      this.lookYaw = clamp(this.lookYaw - Input.mouseDX * 0.0022, -1.9, 1.9);
      this.lookPitch = clamp(this.lookPitch - Input.mouseDY * 0.0022, -0.7, 0.5);
    }
    if (!Input.held(2)) this.lookYaw = damp(this.lookYaw, 0, Math.abs(Input.mouseDX) > 0 ? 0.5 : 1.6, dt);
    this.shake = Math.max(0, this.shake - dt);
    const cam = G.camera;
    v.root.updateMatrixWorld(true);
    const eye = _v.copy(v.driverSeat).add(new THREE.Vector3(0, 0.7, 0.05));
    v.root.localToWorld(eye);
    cam.position.copy(eye);
    if (this.shake > 0) cam.position.add(new THREE.Vector3((Math.random() - 0.5) * this.shake * 0.1, (Math.random() - 0.5) * this.shake * 0.1, 0));
    cam.quaternion.setFromEuler(new THREE.Euler(this.lookPitch, this.h + Math.PI + this.lookYaw, -this.steer * 0.05, 'YXZ'));
  }
}
