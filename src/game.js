// Core game loop: shifts, the inspection flow, searching, decisions, scoring, objectives, saving.
import * as THREE from 'three';
import { G, addInteractable, removeInteractable, addBoxCollider } from './core.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { Audio } from './audio.js';
import { SDK } from './sdk.js';
import { Folder } from './folder.js';
import { generateCase, VIOLATIONS } from './docs.js';
import { portrait, portraitOfLook } from './portrait.js';
import { makeLuggage, makeCrate, makeContraband, sparkle } from './props.js';
import { CONTRABAND, CONTRABAND_BY_ID, HARMLESS, LINES, RANKS, rankFor, rulesForDay, OBJECTIVE_POOL, COMET_STAGES, FIRST_M, FIRST_F, LAST, forgeName, RULES } from './data.js';
import { mulberry32, formatMoney, clamp } from './util.js';
import { Character, randomLook } from './character.js';
import { guardLook } from './traffic.js';
import { Vehicle, typeReady } from './vehicles.js';
import { Guide } from './guide.js';

export const DAY_START = 8 * 60, DAY_END = 18 * 60;
const MIN_PER_SEC = 1.25; // 10 game hours ≈ 8 real minutes

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const pickR = (rng, a) => a[Math.floor(rng() * a.length)];

export function defaultSave() {
  return {
    v: 1, day: 1, money: 60, xp: 0, comet: 0,
    owned: ['hand', 'screwdriver'], upgrades: [],
    stats: { processed: 0, correct: 0, seized: 0, arrests: 0, chases: 0, earned: 0 },
    settings: { volume: 0.8, music: 0.5, sens: 1, quality: 'high' },
    tutorial: true,
  };
}

export class Game {
  constructor({ engine, player, tools, traffic }) {
    this.engine = engine;
    this.player = player;
    this.tools = tools;
    this.traffic = traffic;
    this.folder = new Folder();
    this.guide = new Guide(G.scene);
    this.save = Object.assign(defaultSave(), SDK.load() || {});
    this.save.stats = Object.assign(defaultSave().stats, this.save.stats || {});
    this.save.settings = Object.assign(defaultSave().settings, this.save.settings || {});
    for (const t of this.save.owned) this.tools.owned.add(t);
    this.tools.refreshHotbar();
    this.active = null;
    this.items = []; // revealed contraband props
    this.photoCache = new Map();
    this.evidence = [];
    this.running = false;
    this.ending = false;
    this.holdK = 0;
    this.holdTarget = null;
    this.folder.onDecision = (k) => this.decide(k);
    this.folder.onClose = () => this.onFolderClose();
    this.folder.onStamp = () => Audio.sfx('stamp');
    this.folder.onBribe = (take) => this.bribe(take);
    this.folder.onCompare = (res) => Audio.sfx(res.ok ? 'click' : 'bad');
    this.setupStatic();
    this.applyUpgrades();
  }

  // ------------------------------------------------------------------ setup
  setupStatic() {
    const W = G.world;
    // call button
    addInteractable({
      object: W.callButton.group,
      range: 2.4,
      prompt: () => {
        if (!this.running) return null;
        const f = this.traffic.front();
        if (f && !f.called && !this.active) return { key: 'E', text: 'Call next vehicle' };
        if (this.save.autoCall) return { text: 'Vehicles now pull up on their own', warn: true };
        if (!f) return { text: 'No vehicles waiting', warn: true };
        if (f.called) return { text: 'Vehicle on its way', warn: true };
        return { text: 'Finish the current vehicle first', warn: true };
      },
      use: () => this.callNext(),
    });
    // the supply shop stall (see environment.js), with a shopkeeper behind the counter
    const shop = W.shop;
    addInteractable({ object: shop.group, range: 3.2, prompt: () => ({ key: 'E', text: 'Shop: tools & upgrades' }), use: () => this.menus?.openShop('tools') });
    const kl = randomLook(31337, { female: true, old: true, glasses: true, hat: 'scarf' });
    kl.model = 'babushka';
    this.keeper = new Character(kl);
    this.keeper.group.position.copy(shop.keeperSpot);
    this.keeper.group.rotation.y = shop.ry;
    this.keeper.lookTarget = false;
    this.keeper.update(0, G.camera.position); // posed before the shift starts
    G.scene.add(this.keeper.group);
    // golden comet in the carport
    const cp = W.carport;
    this.comet = new Vehicle('comet', { paint: { name: 'Gold', hex: '#d9a838' }, plate: 'COMET', stage: this.save.comet });
    this.comet.group.position.set(cp.x, 0, cp.z);
    this.comet.group.rotation.y = cp.ry;
    G.scene.add(this.comet.group);
    addInteractable({ object: this.comet.body, range: 3.5, prompt: () => ({ key: 'E', text: this.save.comet >= COMET_STAGES.length - 1 ? 'Admire / drive the Golden Comet' : 'Restore the Golden Comet' }), use: () => this.menus?.openShop('comet') });
    // patrol van
    const van = new Vehicle('police', { paint: { name: 'White', hex: '#e9e7e0' }, plate: 'BP7-007', plateStyle: 'police' });
    van.group.position.set(-8.6, 0, 8.4);
    van.group.rotation.y = 0;
    G.scene.add(van.group);
    W.policeVan = van;
    this.van = van;
    this.vanCollider = addBoxCollider(-8.6, 8.4, van.S.W + 0.08, (van.front - van.back) / 2, 0, 'van');
    // notice board
    if (W.noticeBoard) addInteractable({ object: W.noticeBoard.mesh, range: 3, prompt: () => ({ key: 'E', text: 'Read the bulletin' }), use: () => this.showBulletin() });
  }

  applyUpgrades() {
    const u = new Set(this.save.upgrades);
    this.player.speedBonus = u.has('coffee') ? 0.2 : 0;
    this.searchMult = u.has('gloves') ? 0.65 : 1;
    this.has = (id) => u.has(id) || this.tools.owned.has(id);
    if (G.world.floodlights) G.world.floodlights.visible = u.has('lights');
    this.upgradeSet = u;
  }

  persist() {
    this.save.owned = [...this.tools.owned];
    SDK.save(this.save);
  }

  // ------------------------------------------------------------------ days
  startDay() {
    const s = this.save;
    this.day = s.day;
    this.rng = mulberry32(s.day * 7919 + 13 + Math.floor(Math.random() * 1e6));
    this.rules = rulesForDay(s.day);
    this.minutes = DAY_START;
    this.ds = { processed: 0, correct: 0, wrong: 0, seized: 0, seizedValue: 0, earned: 0, fines: 0, arrests: 0, caughtDocs: 0, streak: 0, bestStreak: 0, hiddenFound: 0, bribes: 0, bribeCash: 0, objBonus: 0, chases: 0, log: [] };
    this.ending = false;
    this.running = true;
    this.clearEvidence();
    // objectives
    const pool = OBJECTIVE_POOL.filter((o) => (o.minDay ?? 0) <= s.day);
    const chosen = [];
    while (chosen.length < 3 && pool.length) {
      const o = pool.splice(Math.floor(this.rng() * pool.length), 1)[0];
      const n = o.n[Math.min(o.n.length - 1, Math.floor(this.rng() * o.n.length * Math.min(1, 0.4 + s.day * 0.15)))];
      chosen.push({ ...o, target: n, done: false });
    }
    this.objectives = chosen;
    // wanted person (from day 2)
    this.wanted = null;
    if (s.day >= 2) {
      const look = randomLook(Math.floor(this.rng() * 1e9));
      const first = pickR(this.rng, look.female ? FIRST_F : FIRST_M), last = pickR(this.rng, LAST);
      const name = `${first} ${last}`;
      this.wanted = { look, first, last, name, alias: this.rng() < 0.5 ? forgeName(name, this.rng) : `${pickR(this.rng, look.female ? FIRST_F : FIRST_M)} ${last}`, photo: portraitOfLook(look, 'wanted'), appeared: false, at: DAY_START + 120 + this.rng() * 360 };
    }
    // events
    this.events?.planDay(s.day, this.rng);
    // two cars are already waiting in line when the shift starts
    this.spawnCar({ atLine: true });
    this.spawnCar({ atLine: true });
    this.spawnT = 6;
    this.autoT = 2.5;
    this.drawNoticeBoard();
    this.updateHUD();
    UI.banner(`DAY ${s.day}`, s.day === 1 ? 'Welcome to Border Post 7, Cadet!' : this.dayIntro());
    Audio.sfx('levelup');
    SDK.gameplayStart();
  }

  dayIntro() {
    const nr = RULES[(this.rulesNew = rulesForDay(this.day).filter((r) => !rulesForDay(this.day - 1).includes(r)))[0]];
    return nr ? `New rule: ${nr.text}` : 'Keep the border safe. And the cheese legal.';
  }

  endDay() {
    if (this.ending) return;
    this.ending = true;
    this.running = false;
    SDK.gameplayStop();
    const rank = rankFor(this.save.xp);
    const wage = RANKS[rank].wage;
    this.ds.wage = wage;
    this.addMoney(wage, null, true);
    // internal affairs may notice bribes
    this.ds.iaFine = 0;
    if (this.ds.bribes > 0 && Math.random() < 0.35) {
      this.ds.iaFine = Math.round(this.ds.bribeCash * 1.5);
      this.addMoney(-this.ds.iaFine, null, true);
    }
    this.save.day += 1;
    this.save.stats.days = (this.save.stats.days || 0) + 1;
    this.save.tutorial = false;
    this.persist();
    UI.fade(true);
    setTimeout(() => {
      this.traffic.clearAll();
      this.cleanupActive();
      this.menus.openReport(this.ds, this.day);
    }, 700);
  }

  nextDay() {
    this.menus.closeAll();
    UI.fade(true);
    this.player.teleport(2.4, -1.2, 0.45);
    setTimeout(() => { UI.fade(false); this.startDay(); }, 500);
  }

  // ------------------------------------------------------------------ traffic
  // auto: called by the automatic flow (after the player's first call), not the button
  callNext(auto = false) {
    const f = this.traffic.front();
    if (!f || f.called || this.active) {
      if (this.active && !auto) UI.toast('Finish the current vehicle first', 'bad');
      return;
    }
    f.called = true;
    const s = G.world.callButton.screen;
    s.material.color.setHex(0x30ff60);
    setTimeout(() => s.material.color.setHex(0xff3020), 1500);
    if (!auto) {
      Audio.sfx('button');
      G.world.callButton.button.position.z = -0.1;
      setTimeout(() => (G.world.callButton.button.position.z = -0.12), 200);
      // one call is enough: from now on every next vehicle pulls up by itself
      if (!this.save.autoCall) {
        this.save.autoCall = true;
        this.persist();
        setTimeout(() => UI.toast('From now on, vehicles pull up <b>automatically</b>', 'gold'), 900);
      }
    }
    this.tutorialStep('called');
  }

  spawnCar(opts) {
    const n = this.ds.spawned = (this.ds.spawned || 0) + 1;
    const forceClean = this.save.tutorial && n === 1;
    const forceViolation = this.save.tutorial && n === 2;
    const forceSmuggler = this.save.tutorial && n === 3;
    const makeWanted = !this.save.tutorial && this.wanted && !this.wanted.appeared && this.minutes > this.wanted.at && this.rng() < 0.5;
    if (makeWanted) this.wanted.appeared = true;
    const c = generateCase({ day: this.day, rng: this.rng, rules: this.rules, tools: this.tools.owned, wanted: this.wanted, makeWanted, forceClean, forceViolation, forceSmuggler, inspector: this.events?.wantInspector(), ready: typeReady });
    const car = this.traffic.spawn(c, opts);
    car.engine = Audio.engine();
    return car;
  }

  // ------------------------------------------------------------------ main update
  update(dt) {
    if (!this.running) return;
    // time
    this.minutes += dt * MIN_PER_SEC * (this.folder.isOpen ? 0.6 : 1);
    const tday = clamp((this.minutes - 6 * 60) / (13 * 60), 0, 1);
    this.engine.setTimeOfDay(tday, this.events?.weather ?? 0.3);
    const evening = clamp((this.minutes - 16.5 * 60) / 90, 0, 1);
    G.world.canopyLights && (G.world.canopyLights.intensity = evening * 18);
    // spawning
    this.spawnT -= dt;
    const q = this.traffic.queue().filter((c) => !c.arrived);
    if (this.spawnT <= 0 && q.length < 3 && this.minutes < DAY_END - 25) {
      this.spawnCar();
      // keep at least one car in line, so the next one is never far away
      this.spawnT = q.length < 1 ? 3 + this.rng() * 3 : 8 + this.rng() * 10;
    }
    if (q.length === 0) this.spawnT = Math.min(this.spawnT, 1);
    // after the player's first call, each next car pulls up by itself shortly after the last one leaves
    const front = this.traffic.front();
    if (this.save.autoCall && front && !front.called && !this.active && !this.driving && !this.events?.busy() && this.minutes < DAY_END) {
      this.autoT = (this.autoT ?? 1.2) - dt;
      if (this.autoT <= 0) { this.autoT = null; this.callNext(true); }
    } else if (!front || front.called) this.autoT = null;
    if (front && !front.called && !this.active) {
      front.waitT = (front.waitT || 0) + dt;
      if (front.waitT > 3 && front.d > front.target - 0.5 && Math.random() < dt * 0.2) Audio.sfx('honk', { pitch: 0.9 + Math.random() * 0.3 });
    }
    // arrival
    const at = this.traffic.atStop();
    if (at && !at.arrived) this.onArrive(at);
    // driver chatter while waiting
    if (this.active && !this.active.decided) {
      const a = this.active;
      a.idleT = (a.idleT || 0) + dt;
      if (a.idleT > 35 && !a.docsGiven) { a.idleT = 0; this.say(a, pickR(this.rng, LINES.wait)); }
    }
    // barrier
    const B = G.world.barrier;
    B.angle += clamp(B.target - B.angle, -dt * 1.4, dt * 1.4);
    B.pivot.rotation.z = -B.angle * 1.45;
    B.collider.disabled = B.angle > 0.4;
    if (B.target > 0 && B.closeWhenClear) {
      const anyNear = this.traffic.cars.some((c) => (c.state === 'leaving' || c.state === 'impound') && c.group.position.z < 9 && c.group.position.z > -2);
      if (!anyNear && B.angle >= 0.99) { B.target = 0; B.closeWhenClear = false; Audio.sfx('barrier'); }
    }
    // engines
    for (const c of this.traffic.cars) {
      if (!c.engine) continue;
      const d = c.group.position.distanceTo(G.camera.position);
      _v.copy(c.group.position).sub(G.camera.position).normalize();
      const right = _w.set(1, 0, 0).applyQuaternion(G.camera.quaternion);
      c.engine.set(c.speed, d, _v.dot(right));
      if (c.state === 'gone') c.engine.stop();
    }
    // revealed items bobbing
    for (const it of this.items) {
      it.t += dt;
      if (it.hop < 1) { it.hop = Math.min(1, it.hop + dt * 2.2); }
      const y = it.base.y + Math.sin(it.hop * Math.PI) * 0.35 + (it.hop >= 1 ? Math.sin(it.t * 3) * 0.02 : 0);
      it.obj.position.set(it.base.x, y, it.base.z);
      it.obj.rotation.y += dt * 0.8;
      if (it.spark) { it.spark.scale.setScalar(1 + (it.t % 1) * 1.5); it.spark.material.opacity = 0.8 * (1 - (it.t % 1)); it.spark.position.set(it.base.x, it.base.y + 0.01, it.base.z); }
      if (it.alive) it.alive.rotation.z = Math.sin(it.t * 8) * 0.15;
      if (it.alive && Math.random() < dt * 0.4) Audio.sfx('squawk');
    }
    // seized items flying to the player
    for (let i = (this.flying?.length || 0) - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt * 2.5;
      const target = _v.copy(G.camera.position).add(_w.set(0, -0.4, 0));
      f.obj.position.lerpVectors(f.from, target, Math.min(1, f.t * f.t));
      f.obj.scale.setScalar(Math.max(0.01, 1 - f.t * 0.7));
      if (f.t >= 1) { G.scene.remove(f.obj); this.flying.splice(i, 1); }
    }
    this.updateHold(dt);
    this.updateWalkers(dt);
    this.updateShop(dt);
    this.van.update(dt);
    this.comet.update(dt);
    // clock / end of day
    if (this.minutes >= DAY_END && !this.active && !this.ending && !this.events?.busy()) {
      if (!this.closingAnnounced) {
        this.closingAnnounced = true;
        UI.banner('SHIFT OVER', 'The border is closed for the night');
        for (const c of this.traffic.queue()) if (!c.arrived) { c.called = true; this.traffic.depart(c, 'returning'); }
        setTimeout(() => { this.closingAnnounced = false; this.endDay(); }, 2600);
      }
    }
    UI.clock(Math.min(this.minutes, DAY_END), this.day);
    if (this.active?.case && this.upgradeSet.has('scanner')) UI.scanner(this.active.scan);
    // training arrows
    this.guide.set(this.save.tutorial ? this.guideSpec() : null);
    this.guide.update(dt);
  }

  // ------------------------------------------------------------------ arrival
  onArrive(car) {
    car.arrived = true;
    this.active = car;
    const c = car.case;
    car.found = [];
    car.findings = [];
    car.docsGiven = false;
    car.decided = false;
    car.interact = [];
    car.cargoOpened = false;
    car.crates = null;
    car.scan = c.smuggler ? (Math.random() < 0.9 ? 'bad' : 'ok') : (Math.random() < 0.93 ? 'ok' : 'bad');
    this.placeCargo(car);
    this.setupCarInteractions(car);
    this.say(car, pickR(this.rng, c.smuggler && c.personality === 'nervous' ? LINES.nervous : LINES.greet));
    this.tutorialStep('arrived');
    this.events?.onArrive(car);
    this.updateObjectivesHUD();
  }

  say(car, text, who) {
    const name = who || car.case.person.first;
    const pitch = car.case.person.look.female ? 1.6 + (car.case.person.look.seed % 5) * 0.08 : 0.85 + (car.case.person.look.seed % 7) * 0.06;
    const dur = Audio.voice(text, pitch, car.driver?.mood || 0);
    if (car.driver) car.driver.talk = Math.max(0.6, dur || text.length * 0.05);
    UI.say(name, text, Math.max(2.4, text.length * 0.06));
  }

  // place luggage / crates and contraband for a car at the stop
  placeCargo(car) {
    const v = car.vehicle, c = car.case, rng = this.rng;
    car.luggage = [];
    car.crateList = [];
    const area = v.cargoArea;
    if (c.vehicle.truck && c.cargo) {
      const n = c.cargo.actualCrates;
      const cols = 2, rows = Math.ceil(n / cols);
      for (let i = 0; i < n; i++) {
        const crate = makeCrate(c.cargo.prop, i + c.id);
        const x = (i % cols === 0 ? -1 : 1) * 0.42;
        const z = area.z1 - 0.4 - Math.floor(i / cols) * 0.72;
        crate.position.set(x, area.y, z);
        crate.rotation.y = (rng() - 0.5) * 0.1;
        v.root.add(crate);
        car.crateList.push({ obj: crate, contents: [], opened: false, extra: c.extraCrate && i === n - 1, hidden: false });
      }
      void rows;
    } else if (area) {
      const n = 1 + Math.floor(rng() * (area.truck ? 0 : 3));
      const kinds = ['suitcase', 'duffel', 'box'];
      for (let i = 0; i < n; i++) {
        const kind = pickR(rng, kinds);
        const l = makeLuggage(kind, Math.floor(rng() * 100));
        const xs = n === 1 ? 0 : (i - (n - 1) / 2) * Math.min(0.55, (area.x1 - area.x0) / n);
        const z = (area.z0 + area.z1) / 2 + (rng() - 0.5) * 0.1;
        l.position.set(clamp(xs, area.x0 + 0.25, area.x1 - 0.25), area.y + 0.02, z);
        l.rotation.y = (rng() - 0.5) * 0.4 + (kind === 'duffel' ? 0.1 : 0);
        v.root.add(l);
        car.luggage.push({ obj: l, kind, contents: [], opened: false, harmless: pickR(rng, HARMLESS) });
      }
    }
    if (v.roofBagSlot && rng() < 0.6) {
      const l = makeLuggage('duffel', 3);
      l.position.copy(v.roofBagSlot);
      v.root.add(l);
      car.luggage.push({ obj: l, kind: 'roofbag', contents: [], opened: false, harmless: pickR(rng, HARMLESS), roof: true });
    }
    // contraband placement (training: right inside the trunk, so it pops out when opened)
    const trunk = v.spots.find((s) => s.kind === 'lid' && s.lid === v.cargoLid);
    if (c.smuggler && this.save.tutorial && trunk) {
      trunk.contents.push(pickR(rng, CONTRABAND.filter((x) => x.value < 100)).id);
      car.contrabandTotal = 1;
    } else if (c.smuggler) {
      const slots = [];
      for (const s of v.spots) {
        if (s.kind === 'lid' && s.id !== 'glovebox') continue;
        if (s.id === 'glovebox') { slots.push({ type: 'spot', s, w: 1 }); continue; }
        if (!this.tools.owned.has(s.tool)) continue;
        slots.push({ type: 'spot', s, w: 1.6 + this.day * 0.1 });
      }
      for (const l of car.luggage) slots.push({ type: 'lug', l, w: 1.4 });
      for (const cr of car.crateList) slots.push({ type: 'crate', cr, w: cr.extra ? 6 : 1.2 });
      const n = c.contrabandCount || 1;
      const pool = CONTRABAND.filter((x) => this.day > 1 || x.value < 100);
      for (let k = 0; k < n && slots.length; k++) {
        let tot = slots.reduce((a, b) => a + b.w, 0), r = rng() * tot, idx = 0;
        for (; idx < slots.length; idx++) { if ((r -= slots[idx].w) < 0) break; }
        const slot = slots.splice(Math.min(idx, slots.length - 1), 1)[0];
        const item = pickR(rng, pool);
        if (slot.type === 'spot') { slot.s.contents.push(item.id); slot.s.hidden = slot.s.kind !== 'lid'; }
        else if (slot.type === 'lug') slot.l.contents.push(item.id);
        else slot.cr.contents.push(item.id);
      }
      car.contrabandTotal = n;
    }
  }

  setupCarInteractions(car) {
    const v = car.vehicle, c = car.case;
    const live = () => this.active === car && !car.decided;
    // driver window
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 1.1), new THREE.MeshBasicMaterial({ visible: false }));
    win.position.copy(v.windowPoint).add(new THREE.Vector3(-0.1, 0.15, -0.1));
    v.root.add(win);
    car.interact.push(addInteractable({
      object: win, range: 2.6, enabled: live,
      prompt: () => (!car.docsGiven ? { key: 'E', text: `Ask ${c.person.first} for documents` } : { key: 'E', text: 'Inspect documents  (F)' }),
      use: () => (!car.docsGiven ? this.askDocs(car) : this.openFolder()),
    }));
    // vehicle spots
    for (const s of v.spots) {
      car.interact.push(addInteractable({
        object: s.hit, range: s.crouch ? 2.4 : 2.3,
        enabled: () => live() && (!s.needsLid || v.isLidOpen(v.cargoLid)) && !(s.kind !== 'lid' && s.opened),
        prompt: (tool) => this.spotPrompt(car, s, tool),
        hold: (tool) => this.spotHold(s, tool),
        use: (tool) => this.useSpot(car, s, tool),
      }));
    }
    for (const l of car.luggage) {
      car.interact.push(addInteractable({
        object: l.obj, range: 2.4,
        enabled: () => live() && !l.opened && (l.roof || v.isLidOpen(v.cargoLid)),
        prompt: (tool) => {
          if (l.kind === 'box') return tool === 'knife' ? { key: 'Hold LMB', text: 'Cut open the box' } : { key: 'Hold LMB', text: 'Tear open the box (Knife is faster)' };
          return { key: 'E', text: l.kind === 'suitcase' ? 'Open suitcase' : 'Unzip bag' };
        },
        hold: (tool) => (l.kind === 'box' ? (tool === 'knife' ? 0.8 : 2.2) * this.searchMult : 0),
        use: (tool) => this.openLuggage(car, l, tool),
      }));
    }
    for (const cr of car.crateList) {
      car.interact.push(addInteractable({
        object: cr.obj, range: 2.6,
        enabled: () => live() && !cr.opened && v.isLidOpen(v.cargoLid),
        prompt: (tool) => (tool === 'crowbar' ? { key: 'Hold LMB', text: 'Pry open crate' } : { key: 'Hold LMB', text: this.tools.owned.has('crowbar') ? 'Lift crate lid (Crowbar is faster)' : 'Lift crate lid (slow)' }),
        hold: (tool) => (tool === 'crowbar' ? 1.1 : 3.0) * this.searchMult,
        use: () => this.openCrate(car, cr),
      }));
    }
  }

  spotPrompt(car, s, tool) {
    const v = car.vehicle;
    if (s.kind === 'lid') {
      const open = s.lid.target > 0.5;
      return { key: 'E', text: open ? s.verb.replace('Open', 'Close').replace('Roll up', 'Roll down') : s.verb };
    }
    if (tool === 'uv' && G.uvLamp.on) return { text: s.label, warn: false };
    const need = s.tool;
    if (!this.tools.owned.has(need)) return { text: `${s.label} — needs ${toolName(need)} (Shop · ${Input.touch ? 'SHOP button' : 'B'})`, warn: true };
    if (tool !== need) return { text: `${s.label} — select ${toolName(need)} [${toolKey(need)}]`, warn: true };
    void v;
    return { key: 'Hold LMB', text: s.verb };
  }

  spotHold(s, tool) {
    if (s.kind === 'lid') return 0;
    if (tool !== s.tool) return -1;
    let t = s.tool === 'screwdriver' ? 2.2 : s.tool === 'crowbar' ? 1.6 : 1.3;
    if (s.tool === 'screwdriver' && this.upgradeSet.has('drill')) t = 0.75;
    return t * this.searchMult;
  }

  useSpot(car, s, tool) {
    const v = car.vehicle;
    if (s.kind === 'lid') {
      const open = s.lid.target < 0.5;
      v.setLid(s.lid, open);
      if (s.lid2) v.setLid(s.lid2, open);
      Audio.sfx(s.id === 'tarp' ? 'zip' : 'lid');
      this.tools.use('hand');
      if (open) {
        if (s.lid === v.cargoLid && car.case.vehicle.truck && !car.cargoOpened) {
          car.cargoOpened = true;
          car.crates = car.crateList.length;
          UI.toast(`You count <b>${car.crates}</b> crates of ${car.case.cargo.goods.toLowerCase()}`);
        }
        if (s.lid === v.cargoLid) { this.tutorialStep('trunk'); this.events?.onCargoOpen(car); }
        if (s.contents.length && !s.opened) {
          s.opened = true;
          const pos = s.id === 'glovebox' ? v.gloveboxPos.clone() : s.hit.position.clone();
          for (const id of s.contents) this.reveal(car, id, v.root.localToWorld(pos.clone()));
          s.contents = [];
        }
        if (!this.driverReacted && car.case.smuggler && Math.random() < 0.3) this.say(car, pickR(this.rng, LINES.nervous));
      }
      return;
    }
    if (tool !== s.tool) return;
    s.opened = true;
    this.tools.use(tool);
    Audio.sfx(tool === 'screwdriver' ? 'pop' : tool === 'crowbar' ? 'pop' : 'cut');
    if (s.contents.length) {
      this.ds.hiddenFound++;
      UI.toast('Hidden compartment!', 'gold');
      const p = v.root.localToWorld(s.hit.position.clone());
      if (s.uvNormal) { const n = new THREE.Vector3(...s.uvNormal).transformDirection(v.root.matrixWorld); p.addScaledVector(n, 0.35); }
      p.y = Math.max(p.y, 0.15);
      for (const id of s.contents) this.reveal(car, id, p);
      s.contents = [];
      this.checkObjectives();
    } else {
      UI.toast(`${s.label}: nothing hidden`);
      if (!car.case.smuggler && Math.random() < 0.35) { this.say(car, pickR(this.rng, LINES.innocent)); car.driver.mood = -0.6; }
    }
    this.tutorialStep('searched');
  }

  openLuggage(car, l, tool) {
    l.opened = true;
    Audio.sfx(l.kind === 'box' ? 'cut' : 'zip');
    this.tools.use(tool === 'knife' ? 'knife' : 'hand');
    if (l.obj.userData.lid) l.obj.userData.lid.rotation.x = -1.2;
    else l.obj.scale.y = 0.75;
    if (l.contents.length) {
      const p = l.obj.getWorldPosition(new THREE.Vector3());
      p.y += 0.3;
      for (const id of l.contents) this.reveal(car, id, p);
      l.contents = [];
    } else UI.toast(`Inside: ${l.harmless}`);
    this.events?.onLuggage(car, l);
  }

  openCrate(car, cr) {
    cr.opened = true;
    Audio.sfx('pry');
    setTimeout(() => Audio.sfx('pop'), 150);
    this.tools.use('crowbar');
    const lid = cr.obj.userData.lid;
    lid.position.set(0.15, 0.62, 0.2);
    lid.rotation.set(0.5, 0.3, 0.6);
    cr.obj.userData.goods.visible = !cr.extra;
    if (cr.contents.length) {
      const p = cr.obj.getWorldPosition(new THREE.Vector3());
      p.y += 0.75;
      for (const id of cr.contents) this.reveal(car, id, p);
      cr.contents = [];
    } else UI.toast(`Crate: ${car.case.cargo.goods.toLowerCase()} only`);
    this.events?.onCrate(car, cr);
  }

  // contraband pops out and can be seized
  reveal(car, id, pos) {
    const def = CONTRABAND_BY_ID[id];
    const obj = makeContraband(id);
    obj.position.copy(pos);
    G.scene.add(obj);
    const spark = sparkle();
    G.scene.add(spark);
    const it = { obj, def, base: pos.clone(), hop: 0, t: 0, spark, car, alive: def.alive ? obj.userData.alive : null };
    this.items.push(it);
    Audio.sfx('found');
    if (def.alive) Audio.sfx('squawk');
    it.inter = addInteractable({
      object: obj, range: 3,
      prompt: () => ({ key: 'E', text: `Seize: ${def.name} (${formatMoney(def.value)})` }),
      use: () => this.seize(it),
    });
    car.driver.react('shock', 1.6);
    car.driver.mood = -0.8;
    if (!car.reactedFound) { car.reactedFound = true; setTimeout(() => this.say(car, pickR(this.rng, LINES.found)), 400); }
    this.events?.onContrabandFound(car);
  }

  seize(it) {
    removeInteractable(it.inter);
    this.items.splice(this.items.indexOf(it), 1);
    G.scene.remove(it.spark);
    (this.flying ||= []).push({ obj: it.obj, from: it.obj.position.clone(), t: 0 });
    const car = it.car;
    car.found.push({ name: it.def.name, value: it.def.value, bad: true, contraband: true });
    this.ds.seized++;
    this.ds.seizedValue += it.def.value;
    this.save.stats.seized++;
    this.addMoney(it.def.value, `${it.def.name} seized`);
    this.addXP(8);
    Audio.sfx('cash');
    this.addEvidence(it.def.id);
    if (this.folder.isOpen) this.folder.renderFound(car.found, car.crates);
    this.checkObjectives();
    this.tutorialStep('seized');
  }

  // ------------------------------------------------------------------ documents
  askDocs(car) {
    if (car.docsGiven || car.asking) return;
    car.asking = true;
    this.say(car, pickR(this.rng, LINES.handover));
    car.driver.handOut = 0;
    const t0 = performance.now();
    const anim = () => {
      const k = (performance.now() - t0) / 1000;
      car.driver.handOut = k < 0.6 ? k / 0.6 : k < 1.6 ? 1 : Math.max(0, 1 - (k - 1.6) / 0.5);
      if (k < 2.1) requestAnimationFrame(anim);
    };
    anim();
    setTimeout(() => {
      car.docsGiven = true;
      car.asking = false;
      Audio.sfx('paper');
      UI.folderBadge(true);
      UI.toast('Documents received — press <b>F</b>');
      this.preparePhotos(car);
      this.tutorialStep('docs');
    }, 1100);
  }

  preparePhotos(car) {
    const c = car.case;
    for (const d of c.docs) if (d.photo && !this.photoCache.has(d.photo.seed)) {
      this.photoCache.set(d.photo.seed, d.photo.seed === c.person.look.seed ? portrait(car.driver, 'passport') : portraitOfLook(d.photo, 'passport'));
    }
    car.livePhoto = portrait(car.driver, 'live');
    if (this.photoCache.size > 40) { const k = this.photoCache.keys().next().value; this.photoCache.delete(k); }
  }

  openFolder() {
    const car = this.active;
    if (!car || !car.docsGiven || this.folder.isOpen) return;
    Input.unlock();
    this.tools.hidden = true;
    Audio.sfx('paper');
    this.folder.open({
      case: car.case, photos: this.photoCache, livePhoto: car.livePhoto,
      wanted: this.wanted ? { photo: this.wanted.photo, name: this.wanted.name } : null,
      rules: this.rules, found: car.found, crates: car.crates, decided: car.decided, findings: car.findings,
      bribe: car.case.bribe && !car.bribeHandled ? car.case.bribe : 0,
    });
    UI.folderBadge(false);
    this.tutorialStep('folder');
  }

  onFolderClose() {
    this.tools.hidden = false;
    if (this.active && this.active.docsGiven && !this.active.decided) UI.folderBadge(true);
    if (this.active) this.active.findings = this.folder.findings;
    if (!this.menus?.anyOpen()) setTimeout(() => Input.lock(), 30);
  }

  bribe(take) {
    const car = this.active;
    if (!car || car.bribeHandled) return;
    car.bribeHandled = true;
    if (take) {
      this.ds.bribes++;
      this.ds.bribeCash += car.case.bribe;
      this.addMoney(car.case.bribe, 'A "gift" from the driver');
      car.bribeTaken = true;
      this.events?.onBribe(car);
    } else {
      this.addXP(15);
      UI.toast('Honest officer! +15 XP', 'good');
      car.driver.react('shrug', 1.2);
    }
  }

  // ------------------------------------------------------------------ decisions
  decide(kind) {
    const car = this.active;
    if (!car || car.decided) return;
    car.decided = kind;
    UI.folderBadge(false);
    const c = car.case;
    const seized = car.found.filter((f) => f.contraband).length;
    const docBad = c.violations.length > 0;
    const serious = c.serious || seized > 0;
    const guilty = docBad || seized > 0;
    let correct = false, pay = 0, xp = 0, verdict = '', partial = false;
    const reasons = c.violations.map((v) => VIOLATIONS[v].label);
    if (kind === 'approve') {
      correct = !guilty;
      if (correct) { pay = 25; xp = 12; verdict = 'Correct: all papers in order'; }
      else { pay = -35; xp = 2; verdict = `Citation: ${reasons[0] || 'contraband found'}`; }
    } else if (kind === 'deny') {
      correct = guilty;
      if (correct && serious) { partial = true; pay = 15; xp = 8; verdict = `Denied — but this deserved an arrest (${reasons[0] || 'contraband'})`; }
      else if (correct) { pay = 25; xp = 12; verdict = `Correct: ${reasons[0]}`; }
      else { pay = -25; xp = 2; verdict = 'Complaint: this traveller was clean'; }
    } else {
      correct = serious;
      if (correct) { pay = 45; xp = 22; verdict = `Arrested: ${reasons[0] || 'smuggling'}`; }
      else if (guilty) { partial = true; pay = 5; xp = 4; verdict = 'Over the top: a denial would do'; }
      else { pay = -40; xp = 2; verdict = 'Wrongful arrest! The traveller was clean'; }
    }
    if (correct) {
      this.ds.streak++;
      this.ds.bestStreak = Math.max(this.ds.bestStreak, this.ds.streak);
      const bonus = Math.min(25, (this.ds.streak - 1) * 5);
      pay += partial ? 0 : bonus;
      this.ds.correct++;
      this.save.stats.correct++;
      if (docBad) this.ds.caughtDocs++;
    } else if (!partial) {
      this.ds.streak = 0;
      this.ds.wrong++;
    }
    if (kind === 'arrest' && correct) { this.ds.arrests++; this.save.stats.arrests++; }
    this.ds.processed++;
    this.save.stats.processed++;
    this.ds.log.push({ name: c.person.name, kind, correct, verdict });
    UI.streak(this.ds.streak);
    this.addMoney(pay, verdict, false, correct ? 'good' : partial ? '' : 'bad');
    this.addXP(xp);
    Audio.sfx(correct ? 'good' : partial ? 'click' : 'bad');
    if (!correct && !partial) UI.banner('MISTAKE', verdict, true);
    else if (this.ds.streak >= 3 && this.ds.streak % 3 === 0) UI.banner(`STREAK ×${this.ds.streak}`, 'Sharp eyes, officer!');
    // inspector
    this.events?.onDecision(car, kind, correct);
    // missed contraband
    const remaining = c.smuggler ? (car.contrabandTotal || 0) - seized : 0;
    if (kind === 'approve' && remaining > 0 && correct) {
      setTimeout(() => { UI.toast(`HQ radio: smuggled goods slipped through! −${formatMoney(20)}`, 'bad'); this.addMoney(-20, null, true); }, 6000);
    }
    this.checkObjectives();
    // exit behaviour
    const flee = kind !== 'approve' && serious && (this.events?.shouldFlee(car, kind) ?? false);
    this.removeCarInteractions(car);
    if (flee) { this.events.startFlee(car); }
    else if (kind === 'approve') {
      this.say(car, pickR(this.rng, LINES.approved));
      car.driver.react('happy', 1.5); car.driver.mood = 1;
      this.closeLids(car);
      setTimeout(() => { G.world.barrier.target = 1; G.world.barrier.closeWhenClear = true; Audio.sfx('barrier'); }, 400);
      setTimeout(() => { this.traffic.depart(car, 'leaving'); }, 1300);
    } else if (kind === 'deny') {
      this.say(car, pickR(this.rng, LINES.denied));
      car.driver.react('angry', 1.6); car.driver.mood = -1;
      this.closeLids(car);
      setTimeout(() => this.traffic.depart(car, 'returning'), 1500);
    } else {
      this.say(car, pickR(this.rng, LINES.arrested));
      car.driver.mood = -1;
      setTimeout(() => this.arrestDriver(car), 900);
    }
    this.active = null;
    this.persist();
    this.tutorialStep('decided');
    this.updateHUD();
  }

  closeLids(car) { for (const l of car.vehicle.lids) l.target = 0; }

  removeCarInteractions(car) {
    for (const i of car.interact || []) removeInteractable(i);
    car.interact = [];
    // leftover revealed items of this car are auto-seized? leave them; remove interactables
    for (const it of [...this.items]) if (it.car === car) {
      removeInteractable(it.inter); G.scene.remove(it.obj); G.scene.remove(it.spark);
      this.items.splice(this.items.indexOf(it), 1);
    }
  }

  arrestDriver(car) {
    const ch = car.driver;
    const v = car.vehicle;
    const wp = v.root.localToWorld(new THREE.Vector3(v.S.W + 0.7, 0, v.driverSeat.z));
    v.root.remove(ch.group);
    ch.group.scale.setScalar(1);
    car.seated = false;
    ch.group.position.set(wp.x, 0, wp.z);
    ch.group.rotation.y = car.heading + Math.PI / 2;
    G.scene.add(ch.group);
    ch.setState('cuffed');
    const van = G.world.policeVan;
    const target = van ? van.group.localToWorld(new THREE.Vector3(0, 0, van.back - 0.9)) : new THREE.Vector3(-8, 0, 12);
    this.walkers ||= [];
    this.walkers.push({ ch, target, t: 0, speed: 1.2, onDone: () => { G.scene.remove(ch.group); ch.dispose(); UI.toast(`${car.case.person.name} is in custody`, 'good'); } });
    // a colleague drives the car to impound
    setTimeout(() => {
      const guard = new Character(guardLook());
      car.driver = guard;
      car.seatDriver();
      this.closeLids(car);
      G.world.barrier.target = 1; G.world.barrier.closeWhenClear = true; Audio.sfx('barrier');
      setTimeout(() => this.traffic.depart(car, 'impound'), 900);
    }, 3500);
  }

  updateWalkers(dt) {
    if (!this.walkers) return;
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      const g = w.ch.group;
      const d = _v.copy(w.target).sub(g.position);
      d.y = 0;
      const dist = d.length();
      if (dist < 0.3) { this.walkers.splice(i, 1); w.onDone?.(); continue; }
      d.normalize();
      g.position.addScaledVector(d, w.speed * dt);
      const yaw = Math.atan2(d.x, d.z);
      let dy = yaw - g.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      g.rotation.y += dy * Math.min(1, dt * 6);
      w.ch.speed = w.speed;
      if (w.ch.state !== 'cuffed') w.ch.setState('walk');
      else w.ch.walkPhase += dt * 6;
      w.ch.update(dt, G.camera.position);
      if (w.ch.state === 'cuffed') {
        // legs walking while cuffed
        const B = w.ch.bones, p = w.ch.walkPhase;
        B.thighL.rotation.x = -Math.sin(p) * 0.5; B.thighR.rotation.x = Math.sin(p) * 0.5;
        B.shinL.rotation.x = Math.max(0, Math.sin(p + 1.4)) * 0.6; B.shinR.rotation.x = Math.max(0, -Math.sin(p + 1.4)) * 0.6;
      }
    }
  }

  // shopkeeper idles and watches the player; the pin over the stall keeps a steady size on screen
  updateShop(dt) {
    const shop = G.world.shop, cam = G.camera.position;
    const d = cam.distanceTo(shop.top);
    if (this.keeper) {
      this.keeper.lookTarget = d < 9 ? null : false;
      this.keeper.update(dt, cam);
    }
    const pin = shop.pin;
    pin.visible = !this.driving;
    const k = Math.max(0.55, d * 0.085);
    pin.scale.set(k * 0.8, k, 1);
    pin.position.copy(shop.top);
    pin.position.y += Math.abs(Math.sin(G.time * 2.6)) * 0.12 * k;
    pin.material.opacity = clamp((d - 7.5) / 3, 0, 1); // up close the sign itself says it
  }

  cleanupActive() {
    if (this.active) { this.removeCarInteractions(this.active); this.active = null; }
    for (const it of this.items) { removeInteractable(it.inter); G.scene.remove(it.obj); G.scene.remove(it.spark); }
    this.items.length = 0;
    UI.folderBadge(false);
    UI.scanner(null);
    if (this.folder.isOpen) this.folder.close();
  }

  // ------------------------------------------------------------------ hold-to-use
  updateHold(dt) {
    const f = this.player.focus;
    const tool = this.tools.current;
    let p = null;
    if (f && !this.folder.isOpen && !this.menus?.anyOpen()) {
      p = f.prompt ? f.prompt(tool) : null;
      if (typeof p === 'string') p = { key: 'E', text: p };
    }
    UI.prompt(p && !this.driving ? p : null);
    if (!f || this.folder.isOpen || this.driving) { this.holdK = 0; UI.hold(0); this.tools.holding = 0; return; }
    const holdT = f.hold ? f.hold(tool) : 0;
    if (holdT > 0) {
      const held = Input.held(0) || Input.down('KeyE');
      if (held && this.holdTarget !== f) { this.holdTarget = f; this.holdK = 0; }
      if (held && this.holdTarget === f) {
        this.holdK += dt / holdT;
        this.tools.holding = 1;
        this.soundT = (this.soundT || 0) - dt;
        if (this.soundT <= 0) {
          this.soundT = 0.35;
          Audio.sfx(tool === 'screwdriver' ? (this.upgradeSet.has('drill') ? 'drill' : 'screw') : tool === 'crowbar' ? 'pry' : tool === 'knife' ? 'cut' : 'paper');
        }
        if (this.holdK >= 1) { this.holdK = 0; this.holdTarget = null; this.tools.holding = 0; f.use(tool, this.player.focusHit); }
      } else { this.holdK = Math.max(0, this.holdK - dt * 3); this.tools.holding = 0; }
      UI.hold(this.holdK);
    } else {
      this.holdK = 0; UI.hold(0); this.tools.holding = 0;
      if (holdT === 0 && (Input.hit('KeyE') || Input.click(0))) {
        if (!(this.tools.current === 'uv' && Input.click(0))) f.use(tool, this.player.focusHit);
      }
    }
  }

  // ------------------------------------------------------------------ money / xp / objectives
  addMoney(v, label, silent = false, cls = '') {
    if (!v) return;
    this.save.money = Math.max(0, this.save.money + v);
    if (this.ds) { if (v > 0) this.ds.earned += v; else this.ds.fines -= v; }
    if (v > 0) this.save.stats.earned += v;
    UI.money(this.save.money, v);
    this.menus?.refreshShopBadge();
    if (label && !silent) UI.toast(`${v > 0 ? '+' : '−'}${formatMoney(Math.abs(v))} · ${label}`, cls || (v > 0 ? 'good' : 'bad'));
    UI.dream(this.save.comet, this.save.money);
  }

  // purchases: not income, not fines
  spend(v) {
    this.save.money = Math.max(0, this.save.money - v);
    this.save.stats.spent = (this.save.stats.spent || 0) + v;
    UI.money(this.save.money, -v);
    UI.dream(this.save.comet, this.save.money);
    this.menus?.refreshShopBadge();
  }

  addXP(n) {
    const before = rankFor(this.save.xp);
    this.save.xp += n;
    const after = rankFor(this.save.xp);
    UI.rank(this.save.xp, after);
    if (after > before) {
      setTimeout(() => { UI.banner('PROMOTED!', `You are now ${RANKS[after].name} — daily wage ${formatMoney(RANKS[after].wage)}`); Audio.sfx('levelup'); SDK.happytime(); }, 700);
    }
  }

  checkObjectives() {
    if (!this.objectives) return;
    for (const o of this.objectives) {
      if (o.done) continue;
      const val = this.ds[o.stat] || 0;
      if (val >= o.target) {
        o.done = true;
        this.ds.objBonus += o.reward;
        setTimeout(() => {
          UI.toast(`Objective complete: ${o.text(o.target)} · +${formatMoney(o.reward)}`, 'gold');
          this.addMoney(o.reward, null, true);
          this.addXP(20);
          Audio.sfx('levelup');
        }, 900);
        if (this.objectives.every((x) => x.done)) setTimeout(() => { UI.banner('ALL OBJECTIVES DONE', 'Bonus Ƶ50'); this.addMoney(50, null, true); SDK.happytime(); }, 2200);
      }
    }
    this.updateObjectivesHUD();
  }

  updateObjectivesHUD() {
    if (!this.objectives) return;
    if (this.tut) {
      // training: no reading, just progress (the arrows show what to do)
      const n = Math.min(3, (this.ds?.processed || 0) + 1);
      UI.objectives(`TRAINING ${n}/3`, []);
      return;
    }
    UI.objectives(`DAY ${this.day} · OBJECTIVES`, this.objectives.map((o) => ({ text: o.text(o.target), done: o.done, progress: o.done ? '' : `${Math.min(this.ds[o.stat] || 0, o.target)}/${o.target}` })));
  }

  updateHUD() {
    UI.money(this.save.money);
    this.menus?.refreshShopBadge();
    UI.rank(this.save.xp, rankFor(this.save.xp));
    UI.dream(this.save.comet, this.save.money);
    UI.streak(this.ds?.streak || 0);
    this.updateObjectivesHUD();
  }

  // ------------------------------------------------------------------ tutorial
  // Training day: three scripted cars (clean, expired papers, smuggler). Each step is shown with
  // arrows (see guideSpec), not text.
  tutorialStep(ev) {
    if (!this.save.tutorial) { this.tut = null; return; }
    this.tut ||= { step: 'call' };
    const T = this.tut, before = T.step;
    if (ev === 'called' && T.step === 'call') T.step = 'wait';
    if (ev === 'arrived' && (T.step === 'wait' || T.step === 'call')) T.step = this.ds.processed === 2 ? 'trunk' : 'ask';
    if (ev === 'trunk' && T.step === 'trunk') T.step = 'take';
    if (ev === 'seized' && T.step === 'take' && !this.items.some((it) => it.car === this.active)) T.step = this.active?.docsGiven ? 'folder' : 'ask';
    if (ev === 'docs' && T.step === 'ask') T.step = 'folder';
    if (ev === 'folder' && T.step === 'folder') T.step = 'compare';
    if (ev === 'decided') T.step = this.ds.processed >= 3 ? 'free' : this.save.autoCall ? 'wait' : 'call';
    if (T.step !== before) this.guide?.pop();
    if (T.step === 'free') {
      this.save.tutorial = false;
      this.tut = null;
      this.guide?.set(null);
      UI.banner('TRAINING COMPLETE', `New tools wait at the SHOP — ${Input.touch ? 'tap SHOP' : 'press B'}`);
      Audio.sfx('levelup');
    }
    this.updateObjectivesHUD();
  }

  // what the arrows point at for the current training step
  guideSpec() {
    const T = this.tut;
    if (!T || this.driving || this.ending) return null;
    const key = (k, w = '') => `<b class="gk">${k}</b>${w ? `<span>${w}</span>` : ''}`;
    const car = this.active;
    const v = car?.vehicle;
    const wp = (obj) => obj.getWorldPosition(new THREE.Vector3());
    if (this.folder.isOpen) {
      if (!car || car.decided) return null;
      const c = car.case;
      const area = this.folder.el;
      const found = this.folder.findings;
      // smuggler: once the goods are found, arrest. Before that the papers are fine, so the only way
      // on is to close the folder and search the car (outside, the arrows then lead to the trunk).
      if (c.smuggler) {
        if (car.found.some((f) => f.contraband)) return { ui: document.getElementById('btn-arrest') };
        return { ui: document.getElementById('btn-close'), uiLabel: key('F', 'SEARCH CAR') };
      }
      if (c.violations.length) {
        if (found.some((f) => f.ok === false)) return { ui: document.getElementById('btn-deny') };
        if (this.folder.sel?.k === 'expiry') return { ui: area.querySelector('#calendar-date .lf'), uiLabel: key('2') };
        return { ui: area.querySelector('.doc .field[data-k="expiry"]'), uiLabel: key('1') };
      }
      if (found.some((f) => f.ok === true)) return { ui: document.getElementById('btn-approve') };
      if (this.folder.sel?.k === 'photo') return { ui: document.getElementById('driver-card'), uiLabel: key('2') };
      return { ui: area.querySelector('.doc .photo.field'), uiLabel: key('1') };
    }
    // a smuggler's goods must be found before anything else, whatever was done first
    if (car && !car.decided && car.case.smuggler && !car.found.some((f) => f.contraband)) {
      const it = this.items.find((x) => x.car === car);
      if (it) return { world: wp(it.obj), label: key('E', 'TAKE'), ring: false };
      const s = v.spots.find((x) => x.kind === 'lid' && x.lid === v.cargoLid);
      if (s && s.contents.length && !v.isLidOpen(v.cargoLid)) return { world: v.root.localToWorld(s.hit.position.clone()), label: key('E', 'OPEN'), ring: false };
    }
    switch (T.step) {
      case 'call': return { world: wp(G.world.callButton.button), label: key('E', 'CALL') };
      case 'wait': {
        const f = this.traffic.queue().find((c) => !c.decided);
        if (!f) return null;
        return { world: wp(f.vehicle.root).add(new THREE.Vector3(0, 2.3, 0)), label: '<span class="gi">⏳</span>', trail: false, ring: false };
      }
      case 'ask': return car ? { world: car.windowWorld().add(new THREE.Vector3(0, 0.25, 0)), label: key('E', 'TALK'), ring: false } : null;
      case 'trunk': {
        const s = v?.spots.find((x) => x.kind === 'lid' && x.lid === v.cargoLid);
        return s ? { world: v.root.localToWorld(s.hit.position.clone()), label: key('E', 'OPEN'), ring: false } : null;
      }
      case 'take': {
        const it = this.items.find((x) => x.car === car);
        return it ? { world: wp(it.obj), label: key('E', 'TAKE'), ring: false } : null;
      }
      case 'folder':
      case 'compare': {
        if (!car?.docsGiven) return null;
        const btn = Input.touch ? document.getElementById('t-docs') : UI.el.folderBadge;
        return { ui: btn, uiLabel: Input.touch ? '' : key('F') };
      }
      default: return null;
    }
  }

  // ------------------------------------------------------------------ evidence & notice board
  addEvidence(id) {
    const T = G.world.evidenceTable;
    const obj = makeContraband(id);
    const i = this.evidence.length;
    obj.position.set(T.x - 0.7 + (i % 4) * 0.45, T.y + 0.01, T.z - 0.25 + Math.floor(i / 4) % 2 * 0.45);
    obj.rotation.y = Math.random() * Math.PI;
    G.scene.add(obj);
    this.evidence.push(obj);
  }
  clearEvidence() { for (const o of this.evidence) G.scene.remove(o); this.evidence.length = 0; }

  drawNoticeBoard() {
    const nb = G.world.noticeBoard;
    if (!nb) return;
    const ctx = nb.canvas.getContext('2d');
    const w = nb.canvas.width, h = nb.canvas.height;
    ctx.fillStyle = '#b08a5a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f4ecd0'; ctx.fillRect(16, 16, w * 0.58, h - 32);
    ctx.fillStyle = '#2a2520';
    ctx.font = 'bold 26px Oswald, Arial';
    ctx.fillText(`BULLETIN · DAY ${this.day}`, 30, 50);
    ctx.font = '17px "Patrick Hand", Arial';
    let y = 82;
    for (const r of this.rules) {
      const words = RULES[r].text.split(' ');
      let line = '• ';
      for (const wd of words) {
        if (ctx.measureText(line + wd).width > w * 0.52) { ctx.fillText(line, 30, y); y += 21; line = '  '; }
        line += wd + ' ';
      }
      ctx.fillText(line, 30, y); y += 25;
    }
    if (this.wanted) {
      const img = new Image();
      img.onload = () => {
        const x0 = w * 0.64, y0 = 22;
        ctx.fillStyle = '#efe6cf'; ctx.fillRect(x0, y0, w * 0.32, h - 44);
        ctx.fillStyle = '#8a1f1f'; ctx.font = 'bold 30px Oswald, Arial'; ctx.fillText('WANTED', x0 + 20, y0 + 38);
        ctx.drawImage(img, x0 + 18, y0 + 50, w * 0.32 - 36, (w * 0.32 - 36) * 1.2);
        ctx.fillStyle = '#2a2520'; ctx.font = '18px "Special Elite", monospace';
        ctx.fillText(this.wanted.name, x0 + 14, h - 40);
        nb.texture.needsUpdate = true;
      };
      img.src = this.wanted.photo;
    }
    nb.texture.needsUpdate = true;
  }

  showBulletin() {
    const lines = this.rules.map((r) => RULES[r].text);
    UI.say('Bulletin', lines.join(' · ') + (this.wanted ? ` · WANTED: ${this.wanted.name}` : ''), 6);
  }
}

function toolName(id) { return { screwdriver: 'Screwdriver', crowbar: 'Crowbar', knife: 'Knife', uv: 'UV Lamp', hand: 'Hand' }[id] || id; }
function toolKey(id) { return { hand: 1, screwdriver: 2, uv: 3, crowbar: 4, knife: 5 }[id]; }
