// Random funny events: escaped goats & chickens, the undercover inspector, fog, tourists,
// Paprika the sniffer dog, and runaway drivers with a patrol-van chase.
import * as THREE from 'three';
import { G, addInteractable, removeInteractable } from './core.js';
import { UI } from './ui.js';
import { Audio } from './audio.js';
import { SDK } from './sdk.js';
import { Input } from './input.js';
import { Animal } from './creatures.js';
import { Drive } from './chase.js';
import { LINES } from './data.js';
import { formatMoney, clamp } from './util.js';
import { DAY_START } from './game.js';

const _v = new THREE.Vector3();
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const PLAZA = { x0: -11, x1: 9, z0: -8.5, z1: 13 };

export class Events {
  constructor(game) {
    this.game = game;
    this.animals = [];
    this.weather = 0.3;
    this.baseWeather = 0.3;
    this.chase = null;
    this.dog = null;
    this.flash = 0;
  }

  planDay(day, rng) {
    this.baseWeather = 0.12 + rng() * 0.4;
    this.weather = this.baseWeather;
    this.plan = {
      goat: day >= 1 && rng() < 0.55,
      chicken: day >= 2 && rng() < 0.5,
      inspectorAt: day >= 2 && rng() < 0.65 ? DAY_START + 90 + rng() * 360 : null,
      fogAt: rng() < 0.35 ? DAY_START + 60 + rng() * 400 : null,
      photo: 0.07,
    };
    this.inspectorUsed = false;
    this.ensureDog();
  }

  ensureDog() {
    if (this.game.upgradeSet?.has('dog') && !this.dog) {
      const d = new Animal('dog');
      d.home = new THREE.Vector3(5.6, 0, -3.4);
      d.group.position.copy(d.home);
      d.heading = -2.2;
      G.scene.add(d.group);
      d.state = 'sit';
      this.dog = d;
      addInteractable({ object: d.mesh, range: 2, prompt: () => ({ key: 'E', text: 'Pet Paprika' }), use: () => { d.wag = 2; d.bark = 0.5; Audio.sfx('bark'); UI.toast('Paprika: *happy tail noises*'); } });
    }
  }

  wantInspector() {
    const p = this.plan;
    if (!p || this.inspectorUsed || p.inspectorAt == null) return false;
    if (this.game.minutes < p.inspectorAt) return false;
    this.inspectorUsed = true;
    return true;
  }

  busy() { return !!this.chase || !!this.joy || this.animals.some((a) => a.loose); }

  // ------------------------------------------------------------------ hooks
  onArrive(car) {
    if (this.dog) this.dogInspect(car);
    if (car.case.inspector) car.case.inspectorName = pick(['Hedvika Dobrova', 'Otto Pfefferkorn', 'Klara Szikra']);
    else if (!car.case.smuggler && !this.game.save.tutorial) this.touristPhoto(car);
  }

  onCargoOpen(car) {
    const c = car.case;
    if (this.plan?.goat && c.vehicle.type === 'mamut' && !car.goatDone) {
      car.goatDone = true;
      this.plan.goat = false;
      const p = car.vehicle.root.localToWorld(new THREE.Vector3(0, 1.2, car.vehicle.back - 0.3));
      this.spawnAnimal('goat', p, car);
      UI.say(c.person.first, 'NOO! Not Gizella! She is my best goat!', 3);
      UI.banner('GOAT ON THE LOOSE!', 'Catch her! [E]');
    } else if (this.plan?.chicken && c.vehicle.type !== 'mamut' && c.vehicle.type !== 'kasten' && !car.chickenDone && Math.random() < 0.5) {
      car.chickenDone = true;
      this.plan.chicken = false;
      const area = car.vehicle.cargoArea;
      const p = car.vehicle.root.localToWorld(new THREE.Vector3(0, (area?.y ?? 0.6) + 0.4, area ? area.z0 : car.vehicle.back));
      this.spawnAnimal('chicken', p, car);
      UI.say(c.person.first, 'My chicken! She was asleep in the trunk!', 3);
      UI.banner('CHICKEN ESCAPE!', 'Catch the chicken! [E]');
    }
  }
  onLuggage() {}
  onCrate() {}
  onBribe(car) {
    if (car.case.inspector) {
      setTimeout(() => {
        UI.banner('BUSTED!', 'That was an undercover HQ inspector!', true);
        this.game.addMoney(-Math.round(car.case.bribe * 2.5), 'Bribery fine');
        Audio.sfx('bad');
      }, 800);
    }
  }

  onContrabandFound(car) {
    // occasionally the smuggler panics and floors it mid-search
    if (car.fleeRolled || this.game.save.tutorial || this.game.day < 2) return;
    car.fleeRolled = true;
    if (Math.random() < 0.14) {
      setTimeout(() => {
        if (this.game.active !== car || car.decided) return;
        car.decided = 'flee';
        this.game.ds.processed++;
        this.game.removeCarInteractions(car);
        this.game.active = null;
        UI.folderBadge(false);
        if (this.game.folder.isOpen) this.game.folder.close();
        this.startFlee(car);
      }, 1800);
    }
  }

  onDecision(car, kind, correct) {
    const c = car.case;
    if (c.inspector) {
      setTimeout(() => {
        if (car.bribeTaken) return;
        if (correct) { UI.banner('INSPECTOR IMPRESSED', `That was HQ Inspector ${c.inspectorName}! +${formatMoney(80)}`); this.game.addMoney(80, null, true); this.game.addXP(30); SDK.happytime(); Audio.sfx('levelup'); }
        else { UI.banner('INSPECTOR DISAPPOINTED', `That was HQ Inspector ${c.inspectorName}. −${formatMoney(40)}`, true); this.game.addMoney(-40, null, true); }
      }, 2200);
    }
  }

  shouldFlee(car, kind) {
    if (this.game.save.tutorial || this.game.day < 2 || this.chase) return false;
    return Math.random() < (kind === 'arrest' ? 0.3 : 0.12);
  }

  // ------------------------------------------------------------------ animals
  spawnAnimal(kind, pos, car) {
    const a = new Animal(kind);
    a.group.position.set(pos.x, 0, pos.z);
    a.jump = { y: pos.y, vy: 2.5, t: 0 };
    a.loose = true;
    a.state = 'flee';
    a.timer = 75;
    a.car = car;
    G.scene.add(a.group);
    this.animals.push(a);
    Audio.sfx(kind === 'goat' ? 'goat' : 'cluck');
    a.inter = addInteractable({
      object: a.mesh, range: kind === 'chicken' ? 1.6 : 2.0,
      enabled: () => a.loose,
      prompt: () => ({ key: 'E', text: kind === 'goat' ? 'Grab the goat!' : 'Grab the chicken!' }),
      use: () => this.catchAnimal(a),
    });
  }

  catchAnimal(a) {
    a.loose = false;
    removeInteractable(a.inter);
    const reward = a.kind === 'goat' ? 35 : 20;
    UI.banner(a.kind === 'goat' ? 'GOAT CAUGHT!' : 'CHICKEN CAUGHT!', `The owner is very grateful · +${formatMoney(reward)}`);
    this.game.addMoney(reward, null, true);
    this.game.addXP(15);
    Audio.sfx(a.kind === 'goat' ? 'goat' : 'cluck');
    Audio.sfx('good');
    SDK.happytime();
    a.removeT = 0.4;
  }

  updateAnimals(dt) {
    const cam = G.camera.position;
    for (let i = this.animals.length - 1; i >= 0; i--) {
      const a = this.animals[i];
      const g = a.group;
      if (a.removeT != null) {
        a.removeT -= dt;
        g.scale.setScalar(Math.max(0.01, a.removeT / 0.4));
        if (a.removeT <= 0) { G.scene.remove(g); this.animals.splice(i, 1); }
        continue;
      }
      if (a.jump) {
        a.jump.t += dt;
        a.jump.vy -= 9.8 * dt;
        a.jump.y += a.jump.vy * dt;
        if (a.jump.y <= 0) { a.jump = null; g.position.y = 0; } else g.position.y = a.jump.y;
      }
      a.timer -= dt;
      if (a.timer <= 0 && a.loose) {
        a.loose = false;
        removeInteractable(a.inter);
        UI.toast(`The ${a.kind} ran off into the forest...`, 'bad');
        a.removeT = 0.4;
        continue;
      }
      // flee from the player, wander otherwise
      const dx = g.position.x - cam.x, dz = g.position.z - cam.z;
      const d = Math.hypot(dx, dz);
      let tx, tz, sp;
      if (d < 4.5) {
        tx = g.position.x + (dx / d) * 3 + Math.sin(a.t * 2) * 1.5;
        tz = g.position.z + (dz / d) * 3 + Math.cos(a.t * 1.7) * 1.5;
        sp = a.kind === 'chicken' ? 3.6 : 3.2;
        a.state = 'flee';
        if (Math.random() < dt * 0.8) Audio.sfx(a.kind === 'goat' ? 'goat' : 'cluck');
      } else {
        a.wander ||= new THREE.Vector2(g.position.x, g.position.z);
        if (Math.random() < dt * 0.4) a.wander.set(PLAZA.x0 + Math.random() * (PLAZA.x1 - PLAZA.x0), PLAZA.z0 + Math.random() * (PLAZA.z1 - PLAZA.z0));
        tx = a.wander.x; tz = a.wander.y; sp = 1.0;
        a.state = a.speed < 0.1 && a.kind === 'goat' ? 'graze' : 'walk';
      }
      tx = clamp(tx, PLAZA.x0, PLAZA.x1);
      tz = clamp(tz, PLAZA.z0, PLAZA.z1);
      a.moveTo(tx, tz, sp, dt);
      a.animate(dt);
    }
  }

  // ------------------------------------------------------------------ dog
  dogInspect(car) {
    const d = this.dog;
    const v = car.vehicle;
    const W = v.S.W + 0.6;
    const pts = [[W, v.front + 0.5], [-W, v.front + 0.5], [-W, v.back - 0.5], [W, v.back - 0.5], [W, 0]].map(([x, z]) => v.root.localToWorld(new THREE.Vector3(x, 0, z)));
    d.route = pts;
    d.routeI = 0;
    d.state = 'sniff';
    d.car = car;
    d.result = null;
  }

  updateDog(dt) {
    const d = this.dog;
    if (!d) return;
    if (d.route) {
      const p = d.route[d.routeI];
      const dist = d.moveTo(p.x, p.z, 2.4, dt);
      if (dist < 0.3) {
        d.routeI++;
        if (d.routeI >= d.route.length) {
          d.route = null;
          const car = d.car;
          const spot = car.vehicle.spots.find((s) => s.contents.length) || null;
          const lug = car.luggage?.find((l) => l.contents.length) || car.crateList?.find((c) => c.contents.length);
          if (car.case.smuggler && (spot || lug)) {
            const target = spot ? car.vehicle.root.localToWorld(spot.hit.position.clone()) : lug.obj.getWorldPosition(new THREE.Vector3());
            d.target = target;
            d.result = spot ? spot.label.toLowerCase() : 'the luggage';
          } else {
            d.target = d.home.clone();
            d.result = 'clean';
            UI.toast('Paprika sniffed around: nothing suspicious');
            d.wag = 3;
          }
        }
      }
    } else if (d.target) {
      // stand next to the target, outside the car
      const car = d.car;
      const local = car.vehicle.root.worldToLocal(d.target.clone());
      local.x = Math.sign(local.x || 1) * (car.vehicle.S.W + 0.55);
      const tgt = car.vehicle.root.localToWorld(local);
      const dist = d.moveTo(tgt.x, tgt.z, 2.4, dt);
      if (dist < 0.3) {
        if (d.result !== 'clean') {
          d.state = 'sit';
          d.bark = 0.6;
          Audio.sfx('bark');
          UI.toast(`Paprika is barking at the <b>${d.result}</b>!`, 'gold');
          d.target = null;
          d.barkT = 3;
        } else { d.target = null; d.state = 'sit'; }
      }
    } else {
      // return home when the car is gone
      if (d.car && (d.car.decided || d.car.state !== 'stopped' && d.car.state !== 'queue')) {
        const dist = d.moveTo(d.home.x, d.home.z, 2, dt);
        d.state = dist > 0.3 ? 'walk' : 'sit';
        if (dist < 0.3) d.car = null;
      } else if (d.barkT != null) {
        d.barkT -= dt;
        if (d.barkT <= 0) { d.barkT = 4 + Math.random() * 3; d.bark = 0.5; Audio.sfx('bark'); }
        d.speed = 0;
      } else d.speed = 0;
    }
    if (d.wag > 0) d.wag -= dt;
    d.animate(dt);
  }

  // ------------------------------------------------------------------ runaway + chase
  startFlee(car) {
    const g = this.game;
    g.say(car, pick(LINES.flee));
    car.driver.react('angry', 1);
    Audio.sfx('honk', { pitch: 1.2 });
    const spikes = g.upgradeSet.has('spikes');
    car.fleeSpeed = Math.min(17.5, 13 + g.day * 0.35) * (spikes ? 0.8 : 1);
    g.closeLids(car);
    setTimeout(() => {
      g.traffic.depart(car, 'flee');
      car.maxSpeed = 5.5; // stalls on the barrier wreck until the chase starts
      car.weave = 0;
      const B = G.world.barrier;
      setTimeout(() => { B.target = 1; B.angle = Math.max(B.angle, 0.6); Audio.sfx('crash'); Audio.sfx('snap'); B.closeWhenClear = true; }, 600);
    }, 500);
    this.chase = { car, phase: 'board', timer: 12, meter: 0, bumpCd: 0 };
    UI.banner('RUNAWAY!', 'Jump into the patrol van! [E]', true);
    Audio.siren(false);
    const van = G.world.policeVan;
    this.vanInter = addInteractable({
      object: van.body, range: 4,
      enabled: () => this.chase && this.chase.phase === 'board',
      prompt: () => ({ key: 'E', text: `Get in the patrol van! (${Math.ceil(this.chase.timer)}s)` }),
      use: () => this.board(),
    });
    g.tools.hidden = false;
  }

  board() {
    const c = this.chase;
    if (!c || c.phase !== 'board') return;
    const g = this.game;
    c.phase = 'drive';
    removeInteractable(this.vanInter);
    const van = G.world.policeVan;
    g.vanCollider.disabled = true;
    // the van screeches onto the southbound road right behind the barrier
    const path = G.trafficPaths.outgoing;
    const d0 = 12;
    const p0 = path.point(d0), t0 = path.tangent(d0);
    van.group.position.set(p0.x, 0, p0.z);
    van.group.rotation.y = Math.atan2(t0.x, t0.z);
    UI.fade(true);
    setTimeout(() => UI.fade(false), 250);
    this.drive = new Drive(van, { vmax: g.upgradeSet.has('turbo') ? 26 : 21 });
    this.drive.speed = 8;
    this.drive.onCrash = () => Audio.sfx('crash');
    g.driving = true;
    g.tools.hidden = true;
    van.sirens = true;
    van.engineOn = true;
    Audio.siren(true);
    this.vanEngine = Audio.engine();
    c.car.maxSpeed = c.car.fleeSpeed;
    UI.chase(true, 0, '');
    UI.say('Radio', 'All units: runaway heading south! Pull them over!', 3);
    Audio.sfx('lid');
  }

  endChase(result) {
    const c = this.chase;
    if (!c || c.phase === 'end') return;
    c.phase = 'end';
    const g = this.game;
    const car = c.car;
    Audio.siren(false);
    if (result === 'caught') {
      car.state = 'parked';
      car.maxSpeed = 0;
      UI.banner('CAUGHT!', `${car.case.person.name} pulled over · +${formatMoney(120)}`);
      g.addMoney(120, null, true);
      g.addXP(40);
      g.ds.arrests++;
      g.ds.chases++;
      g.save.stats.arrests++;
      g.save.stats.chases = (g.save.stats.chases || 0) + 1;
      g.checkObjectives();
      Audio.sfx('levelup');
      SDK.happytime();
    } else {
      UI.banner('ESCAPED...', `The runaway got away · −${formatMoney(40)}`, true);
      g.addMoney(-40, null, true);
      Audio.sfx('bad');
    }
    UI.chase(false);
    setTimeout(() => {
      UI.fade(true);
      setTimeout(() => {
        // reset everything at the post
        if (this.vanEngine) { this.vanEngine.stop(); this.vanEngine = null; }
        const van = G.world.policeVan;
        van.group.position.set(-8.6, 0, 8.4);
        van.group.rotation.y = 0;
        van.sirens = false;
        van.speed = 0;
        van.update(0.016);
        g.vanCollider.disabled = false;
        if (car.state !== 'gone') { car.state = 'gone'; }
        g.driving = false;
        g.tools.hidden = false;
        this.drive = null;
        this.chase = null;
        g.player.teleport(2.4, -1.2, 0.62);
        G.world.barrier.target = 0;
        UI.fade(false);
        g.persist();
      }, 700);
    }, 2200);
  }

  updateChase(dt) {
    const c = this.chase;
    if (!c) return;
    const car = c.car;
    // weaving runaway
    if (car.weave != null) car.weave += dt;
    if (c.phase === 'board') {
      c.timer -= dt;
      if (c.timer <= 0) { removeInteractable(this.vanInter); this.endChase('escaped'); }
      return;
    }
    if (c.phase !== 'drive') return;
    this.drive.update(dt);
    const van = G.world.policeVan;
    const vp = van.group.position;
    const cp = car.group.position;
    const dist = vp.distanceTo(cp);
    this.vanEngine?.set(Math.abs(this.drive.speed), 2, 0, 2.2);
    // bumping
    c.bumpCd -= dt;
    if (dist < 3.6 && c.bumpCd <= 0) {
      c.bumpCd = 0.7;
      c.meter += 0.28;
      this.drive.shake = 0.5;
      this.drive.speed *= 0.8;
      car.speed *= 0.75;
      Audio.sfx('crash');
      UI.toast('BUMP!', 'gold');
    }
    if (dist < 10) c.meter += dt / 3.4;
    else c.meter = Math.max(0, c.meter - dt * 0.04);
    // runaway slows as it gets rattled
    car.maxSpeed = car.fleeSpeed * (1 - c.meter * 0.35);
    const ahead = Math.round(dist);
    UI.chase(true, clamp(c.meter, 0, 1), dist < 10 ? 'PULL THEM OVER! Stay close or ram them!' : `Distance: ${ahead} m`);
    if (c.meter >= 1) this.endChase('caught');
    else if (dist > 170 || car.d > car.path.length - 25) this.endChase('escaped');
  }

  // ------------------------------------------------------------------ Golden Comet joyride
  startJoyride() {
    const g = this.game;
    if (this.chase || this.joy) return;
    g.driving = true;
    g.tools.hidden = true;
    g.comet.engineOn = true;
    g.cometCollider && (g.cometCollider.disabled = true);
    this.joy = new Drive(g.comet, { vmax: 30, accel: 11 });
    this.joy.t = 0;
    this.joyEngine = Audio.engine();
    UI.banner('JOYRIDE!', 'W/S drive · A/D steer · Space handbrake · E to park');
    Audio.radio(true, 1);
  }

  endJoyride() {
    const g = this.game;
    const joy = this.joy;
    if (!joy || joy.ending) return;
    joy.ending = true;
    UI.fade(true);
    setTimeout(() => {
      this.joyEngine?.stop();
      this.joyEngine = null;
      const cp = G.world.carport;
      g.comet.group.position.set(cp.x, 0, cp.z);
      g.comet.group.rotation.y = cp.ry;
      g.comet.speed = 0;
      g.comet.steer = 0;
      g.comet.update(0.016);
      g.cometCollider && (g.cometCollider.disabled = false);
      if (!g.upgradeSet.has('radio')) Audio.radio(false);
      g.driving = false;
      g.tools.hidden = false;
      this.joy = null;
      g.player.teleport(cp.x - 4.2, cp.z, Math.PI / 2);
      UI.fade(false);
    }, 650);
  }

  updateJoyride(dt) {
    const j = this.joy;
    if (!j || j.ending) return;
    j.t += dt;
    j.update(dt);
    this.joyEngine?.set(Math.abs(j.speed), 2, 0, 2.4);
    if (j.t > 0.8 && Input.hit('KeyE')) this.endJoyride();
  }

  // ------------------------------------------------------------------ main
  update(dt) {
    const g = this.game;
    // weather
    const p = this.plan;
    let target = this.baseWeather;
    if (p?.fogAt && g.minutes > p.fogAt && g.minutes < p.fogAt + 90) {
      target = 0.9;
      if (!this.fogAnnounced) { this.fogAnnounced = true; UI.toast('A thick fog rolls in from the forest...'); }
    }
    this.weather += (target - this.weather) * Math.min(1, dt * 0.15);
    this.updateAnimals(dt);
    this.updateDog(dt);
    this.updateChase(dt);
    this.updateJoyride(dt);
    // camera flash (tourist photos)
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 3);
      g.engine.grade.uniforms.uFlash.value.set(1, 1, 1, this.flash);
    }
  }

  touristPhoto(car) {
    if (Math.random() > (this.plan?.photo ?? 0)) return;
    setTimeout(() => {
      this.game.say(car, 'Officer! Can I take a photo with you? For my holiday album!');
      setTimeout(() => {
        this.flash = 1;
        Audio.sfx('camera');
        this.game.addMoney(10, 'Tip from a happy tourist');
      }, 1800);
    }, 2500);
  }
}
void _v;
