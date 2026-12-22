// Vehicles following lane paths: queue to the booth, then leave, turn back, get impounded or flee.
import * as THREE from 'three';
import { G, addBoxCollider, removeCollider, updateBoxCollider } from './core.js';
import { Vehicle } from './vehicles.js';
import { Character, randomLook } from './character.js';
import { clamp, damp } from './util.js';

const _p = new THREE.Vector3(), _t = new THREE.Vector3();
const WAIT_GAP = 13; // how far before the stop the first car waits until it is called

export class Path {
  constructor(curve) {
    this.curve = curve;
    this.length = curve.getLength();
    // dense lookup table for fast arc-length sampling
    const n = Math.max(64, Math.ceil(this.length / 0.5));
    this.n = n;
    this.pts = curve.getSpacedPoints(n);
  }
  point(d, out = new THREE.Vector3()) {
    const L = this.length;
    if (d <= 0) { this.tangent(0, _t); return out.copy(this.pts[0]).addScaledVector(_t, d); }
    if (d >= L) { this.tangent(L, _t); return out.copy(this.pts[this.n]).addScaledVector(_t, d - L); }
    const f = (d / L) * this.n;
    const i = Math.floor(f);
    return out.copy(this.pts[i]).lerp(this.pts[Math.min(this.n, i + 1)], f - i);
  }
  tangent(d, out = new THREE.Vector3()) {
    const f = clamp(d / this.length, 0, 1) * this.n;
    const i = Math.min(this.n - 1, Math.floor(f));
    return out.copy(this.pts[i + 1]).sub(this.pts[i]).normalize();
  }
}

export class TrafficCar {
  constructor(c, opts = {}) {
    this.case = c;
    const v = c.vehicle;
    this.vehicle = new Vehicle(v.type, { paint: v.paint, plate: v.plate, plateStyle: v.plateStyle, plateCode: v.code, dirt: 0.1 + Math.random() * 0.4, company: c.cargo?.company });
    this.group = this.vehicle.group;
    G.scene.add(this.group);
    this.driver = opts.driver || new Character(c.person.look);
    this.seatDriver();
    this.path = G.trafficPaths.incoming;
    this.d = opts.startD ?? 0;
    this.speed = opts.speed ?? 8;
    this.target = 0;
    this.state = 'queue';
    this.maxSpeed = 9;
    this.heading = 0;
    this.vehicle.engineOn = true;
    this.collider = addBoxCollider(0, 0, this.vehicle.S.W + 0.08, (this.vehicle.front - this.vehicle.back) / 2 + 0.05, 0, 'car');
    this.place(0);
  }

  seatDriver() {
    const ch = this.driver;
    const v = this.vehicle;
    ch.setState('sit');
    // tall people (and big hats) are scaled down to fit under the roof
    const above = ch.headCenter[1] + ch.headRadius - ch.hipsBaseY;
    const room = v.S.body === 'convertible' ? above : v.S.roof - 0.08 - (v.driverSeat.y + 0.02);
    const k = Math.min(1, room / above);
    ch.group.scale.setScalar(k);
    ch.group.position.set(v.driverSeat.x, v.driverSeat.y - ch.hipsBaseY * k + 0.02, v.driverSeat.z);
    ch.group.rotation.set(0, 0, 0);
    v.root.add(ch.group);
    this.seated = true;
  }

  // window position in world space (where documents are exchanged)
  windowWorld(out = new THREE.Vector3()) {
    return out.copy(this.vehicle.windowPoint).applyMatrix4(this.vehicle.root.matrixWorld);
  }

  place(dt) {
    const p = this.path.point(this.d, _p);
    const t = this.path.tangent(this.d, _t);
    const g = this.group;
    // runaways weave across the lane
    if (this.state === 'flee' && this.weave != null) {
      const lat = Math.sin(this.weave * 0.9) * 1.6 * Math.min(1, this.weave * 0.3);
      p.x += t.z * lat; p.z -= t.x * lat;
      const dl = Math.cos(this.weave * 0.9) * 0.9 * 1.6 * Math.min(1, this.weave * 0.3) / Math.max(4, this.speed);
      t.set(t.x + t.z * dl, 0, t.z - t.x * dl).normalize();
    }
    g.position.set(p.x, 0, p.z);
    const h = Math.atan2(t.x, t.z);
    const prev = this.heading;
    let dh = h - prev;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    this.heading = prev + dh;
    g.rotation.y = this.heading;
    const wheelbase = this.vehicle.S.axF - this.vehicle.S.axR;
    if (dt > 0 && Math.abs(this.speed) > 0.2) {
      const yawRate = dh / dt;
      this.vehicle.steer = damp(this.vehicle.steer, clamp((yawRate * wheelbase) / this.speed, -0.6, 0.6), 6, dt);
    }
    // collider centred on body
    const mid = (this.vehicle.front + this.vehicle.back) / 2;
    updateBoxCollider(this.collider, p.x + Math.sin(this.heading) * mid, p.z + Math.cos(this.heading) * mid, this.heading);
  }

  setPath(path, d0 = 0) { this.path = path; this.d = d0; }

  update(dt) {
    // speed control toward target distance (or free run)
    const v = this.vehicle;
    let want;
    if (this.state === 'queue' || this.state === 'stopped') {
      const gap = this.target - this.d;
      want = gap <= 0.02 ? 0 : Math.min(this.maxSpeed, Math.sqrt(2 * 3.2 * gap));
    } else if (this.state === 'parked') want = 0;
    else want = this.maxSpeed;
    const acc = want > this.speed ? (this.state === 'flee' ? 7 : 2.6) : 5;
    const prevSpeed = this.speed;
    this.speed += clamp(want - this.speed, -acc * dt, acc * dt);
    if ((this.state === 'queue' || this.state === 'stopped') && this.d + this.speed * dt > this.target) { this.speed = Math.max(0, (this.target - this.d) / Math.max(dt, 1e-3)); }
    v.braking = clamp((prevSpeed - this.speed) / Math.max(dt, 1e-3) / 4, 0, 1) + (this.speed < 0.05 && this.state !== 'leaving' ? 0.3 : 0);
    v.accel = clamp((this.speed - prevSpeed) / Math.max(dt, 1e-3) / 3, -1, 1);
    this.d += this.speed * dt;
    v.speed = this.speed;
    this.place(dt);
    v.update(dt);
    if (this.seated) {
      const cam = G.camera.position;
      const near = this.group.position.distanceTo(cam) < 9;
      this.driver.lookTarget = near ? null : false;
      this.driver.update(dt, cam);
    }
    if (this.onUpdate) this.onUpdate(dt);
    if ((this.state === 'leaving' || this.state === 'returning' || this.state === 'impound') && this.d > this.path.length + 5) this.state = 'gone';
  }

  dispose() {
    removeCollider(this.collider);
    if (this.driver && this.seated) this.driver.dispose();
    this.vehicle.dispose();
  }
}

export class Traffic {
  constructor() {
    this.cars = [];
    G.trafficPaths = {
      incoming: new Path(G.paths.incoming),
      outgoing: new Path(G.paths.outgoing),
      returning: new Path(G.paths.returning),
    };
    this.inPath = G.trafficPaths.incoming;
  }

  // queue = cars still waiting in line (including the one at the stop)
  queue() { return this.cars.filter((c) => c.state === 'queue' || c.state === 'stopped'); }

  stopDistFor(car) {
    return this.inPath.length - car.vehicle.windowPoint.z;
  }

  // atLine: the car is already standing in line (start of a shift): at the waiting line, or right
  // behind the last car. An empty road spawns the car closer, so nobody waits long for the next one.
  spawn(c, { atLine = false } = {}) {
    const q = this.queue();
    const last = q[q.length - 1];
    let start = Math.max(0, this.inPath.length - (last ? 160 : 95));
    if (last) start = Math.min(start, last.d + last.vehicle.back - 30);
    const car = new TrafficCar(c, { startD: start, speed: 8 });
    if (atLine) {
      car.d = last ? last.d + last.vehicle.back - 2.6 - car.vehicle.front : this.stopDistFor(car) - WAIT_GAP;
      car.speed = 0;
      car.place(0);
    }
    this.cars.push(car);
    this.retarget();
    return car;
  }

  retarget() {
    const q = this.queue();
    let ahead = null;
    for (const car of q) {
      if (!ahead) car.target = car.called ? this.stopDistFor(car) : this.stopDistFor(car) - WAIT_GAP;
      else car.target = Math.min(this.stopDistFor(car), ahead.target + ahead.vehicle.back - 2.6 - car.vehicle.front);
      ahead = car;
    }
  }

  front() {
    const q = this.queue();
    return q[0] || null;
  }

  atStop() {
    const f = this.front();
    if (!f) return null;
    return Math.abs(f.d - this.stopDistFor(f)) < 0.15 && f.speed < 0.2 ? f : null;
  }

  depart(car, how) {
    // how: 'leaving' (approved), 'returning' (denied), 'impound', 'flee'
    const off = car.d - this.inPath.length;
    if (how === 'returning') car.setPath(G.trafficPaths.returning, off);
    else car.setPath(G.trafficPaths.outgoing, off);
    car.state = how;
    car.maxSpeed = how === 'flee' ? 19 : how === 'returning' ? 7 : 11;
    this.retarget();
  }

  update(dt) {
    this.retarget();
    for (const c of this.cars) c.update(dt);
    // remove gone cars
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (c.state === 'gone') { c.dispose(); this.cars.splice(i, 1); }
    }
  }

  clearAll() {
    for (const c of this.cars) c.dispose();
    this.cars.length = 0;
  }
}

export function guardLook() {
  return randomLook(424242, { hat: 'officer', shirt: '#55623f', jacket: '#4d5a3c', pants: '#3d4930', mustache: 'walrus', glasses: false, female: false });
}
