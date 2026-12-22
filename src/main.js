// Boot: CrazyGames SDK, renderer, world, systems, then straight into the first shift.
import * as THREE from 'three';
import { G, addCircleCollider } from './core.js';
import { Engine } from './engine.js';
import { buildWorld } from './environment.js';
import { Input } from './input.js';
import { Player } from './player.js';
import { Character, randomLook, CHAR_MODELS } from './character.js';
import { Vehicle, PAINTS, VTYPES, buildTypeAsync } from './vehicles.js';
import { Tools } from './tools.js';
import { Traffic, TrafficCar } from './traffic.js';
import { Game } from './game.js';
import { Events } from './events.js';
import { Menus } from './menus.js';
import { UI } from './ui.js';
import { Audio } from './audio.js';
import { SDK } from './sdk.js';
import { TOOLS } from './data.js';
import { clamp } from './util.js';
import { texturesReady, setTextureScale } from './textures.js';
import { setMeshDetail } from './sdf.js';
import { setModelTextureScale, loadModel } from './models.js';
import { Touch, fitUI } from './touch.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const T0 = performance.now();
const setLoad = (p, t) => {
  if (params.has('prof')) console.log(`[load] ${Math.round(performance.now() - T0)}ms -> ${t}`);
  $('load-fill').style.width = `${Math.round(p * 100)}%`;
  if (t) $('load-text').textContent = t;
};
const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(false), ms))]);

function buildFloodlights(scene) {
  const g = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x5a5f5c, roughness: 0.6, metalness: 0.4 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff2d8, emissiveIntensity: 2.5 });
  g.userData.spots = [];
  for (const [x, z] of [[-12.4, -3.5], [9.4, 3.2]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 7.2, 10), poleMat);
    pole.position.set(x, 3.6, z);
    pole.castShadow = true;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.42, 0.22), lampMat);
    head.position.set(x, 7.1, z);
    head.lookAt(0, 0, 2);
    const spot = new THREE.SpotLight(0xfff0d8, 0, 42, 0.8, 0.55, 1.2);
    spot.position.set(x, 7, z);
    spot.target.position.set(x * 0.15, 0, 2);
    g.add(pole, head, spot, spot.target);
    g.userData.spots.push(spot);
    addCircleCollider(x, z, 0.18, 'pole');
  }
  g.visible = false;
  scene.add(g);
  G.world.floodlights = g;
}

async function boot() {
  setLoad(0.03, 'Contacting HQ…');
  await withTimeout(SDK.init(), 4000);
  SDK.loadingStart();
  fitUI();
  window.addEventListener('resize', fitUI);
  // phones: coarser meshes and half-size textures keep loading and frame times down
  const mobile = Touch.mobile || SDK.isMobile();
  if (mobile) { setMeshDetail(1.3); setTextureScale(0.5); setModelTextureScale(0.5); }
  setLoad(0.06, 'Pouring concrete…');
  await frame();
  const engine = new Engine($('app'), { mobile });
  G.engine = engine;
  G.scene = engine.scene;
  G.camera = engine.camera;
  Input.init(engine.renderer.domElement);
  G.input = Input;
  UI.init();
  // vehicle models mesh in worker threads while the world is built on the main thread: the
  // service van, the comet and one car type are needed at once, the rest follow in the background
  const builds = {};
  // the cast of character models (people are built synchronously, so they must all be here)
  const people = Promise.all(CHAR_MODELS.map((n) => loadModel(n).catch((e) => console.warn(`model ${n}:`, e))));
  const need = ['police', 'comet', 'kometa'];
  for (const t of need) builds[t] = buildTypeAsync(t, 1);
  setLoad(0.15, 'Planting pine trees…');
  await frame();
  buildWorld(engine.scene);
  buildFloodlights(engine.scene);
  engine.setTimeOfDay(0.16, 0.3);
  setLoad(0.42, 'Waking up the border guards…');
  await frame();
  const player = new Player(engine.camera);
  G.player = player;
  player.update(1 / 60); // place the camera at the post before the first frame

  if (params.get('test')) {
    await Promise.all([people, ...Object.keys(VTYPES).map((t) => builds[t] || buildTypeAsync(t, 1))]);
    return runTest(engine, player);
  }

  const tools = new Tools(engine);
  for (const t of ['volna', 'tundra', 'bubo', 'mamut', 'kasten', ...Object.keys(VTYPES)]) builds[t] ||= buildTypeAsync(t, -1);
  let done = 0;
  const waits = [...need.map((t) => builds[t]), people, tools.ready, texturesReady()];
  setLoad(0.5, 'Washing the service van…');
  await Promise.all(waits.map((p) => p.then(() => setLoad(0.5 + (++done / waits.length) * 0.38))));
  setLoad(0.9, 'Brewing coffee…');
  await frame();
  const traffic = new Traffic();
  const game = new Game({ engine, player, tools, traffic });
  const events = new Events(game);
  const menus = new Menus(game);
  game.events = events;
  game.menus = menus;
  G.game = game;

  // settings & audio
  const st = game.save.settings;
  Audio.volume = st.volume;
  Audio.musicVol = st.music;
  Audio.muted = SDK.muteAudio;
  SDK.onMute = (m) => Audio.setMuted(m);
  SDK.onPauseForAd = (on) => { Audio.duck(on); G.adPaused = on; };
  player.sensitivity = 0.0022 * st.sens;
  if (mobile && !st.qualitySet) st.quality = 'medium';
  if (st.quality !== 'high' || mobile) engine.setQuality(st.quality);
  player.onStep = (run) => Audio.sfx('step', { run });

  await texturesReady();
  // pre-compile shaders with the scene in view (in parallel where the driver supports it)
  setLoad(0.94, 'Brewing coffee…');
  if (engine.renderer.compileAsync) await withTimeout(engine.renderer.compileAsync(engine.scene, engine.camera), 8000);
  else engine.renderer.compile(engine.scene, engine.camera);
  game.updateHUD();
  UI.clock(8 * 60, game.save.day);
  setLoad(1, 'Ready');
  SDK.loadingStop();
  $('loading').style.opacity = 0;
  setTimeout(() => $('loading').classList.add('hidden'), 600);
  $('hud').classList.remove('hidden');

  let started = false;
  const start = () => {
    Audio.resume();
    Audio.setMuted(Audio.muted);
    if (!started) {
      started = true;
      document.querySelector('#hint .hint-title').textContent = Input.touch ? 'TAP TO CONTINUE' : 'CLICK TO CONTINUE';
      game.startDay();
      game.tutorialStep('start');
      if (game.upgradeSet.has('radio')) Audio.radio(true, 1);
    }
  };
  engine.renderer.domElement.addEventListener('click', () => {
    if (menus.anyOpen() || game.folder.isOpen) return;
    start();
    Input.lock();
  });
  // touch layout: the overlay starts the shift on the first tap and owns the pause button
  const touchHint = () => {
    document.querySelector('#hint .hint-title').textContent = started ? 'TAP TO CONTINUE' : 'TAP TO START YOUR SHIFT';
    document.querySelector('#hint .hint-keys').innerHTML = '<span><b>LEFT STICK</b> move</span><span><b>DRAG</b> look</span><span><b>E</b> interact · hold to use</span><span><b>F</b> documents</span><span><b>TAP A TOOL</b> switch</span><span><b>SHOP</b> buy tools</span>';
  };
  Touch.init({
    onTap: () => { if (!menus.anyOpen() && !game.folder.isOpen) start(); },
    onPause: () => { if (started && !menus.anyOpen() && !game.folder.isOpen && !game.ending) menus.openPause(); },
    isStarted: () => started,
    onEnable: touchHint,
  });
  // a tool you don't own yet opens the shop right at it: one click to buy, and it's in your hand
  const pickTool = (id) => {
    if (game.driving || game.folder.isOpen) return;
    if (tools.setTool(id)) { Audio.sfx('click'); return; }
    if (started && !game.ending) menus.openShop('tools', null, id);
  };
  tools.onSlot = pickTool;
  const openShop = () => {
    if (!started || game.driving || game.folder.isOpen || game.ending || menus.anyOpen()) return;
    menus.openShop('tools');
  };
  $('shop-btn').addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); openShop(); });
  window.addEventListener('lockchange', (e) => {
    if (e.detail) return;
    // pointer lock lost while playing (Esc) → pause menu
    setTimeout(() => {
      if (!Input.locked && started && !menus.anyOpen() && !game.folder.isOpen && !game.ending) menus.openPause();
    }, 60);
  });
  window.addEventListener('lockrefused', () => {
    UI.toast('Hold a mouse button and drag to look around', 'gold');
  });
  // without pointer lock, Esc opens the pause menu directly
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && Input.fallback && started && !menus.anyOpen() && !game.folder.isOpen && !game.ending) menus.openPause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && started && !menus.anyOpen() && !game.folder.isOpen && !game.ending) menus.openPause();
  });

  const cycleTool = (dir) => {
    const owned = TOOLS.filter((t) => tools.owned.has(t.id));
    const i = owned.findIndex((t) => t.id === (tools.pending || tools.current));
    const n = owned[(i + dir + owned.length) % owned.length];
    if (n) { tools.setTool(n.id); Audio.sfx('click'); }
  };

  let last = performance.now();
  const simulate = (dt) => {
    G.dt = dt;
    G.time += dt;
    if (G.windUniform) G.windUniform.value = G.time;
    const paused = G.paused || G.adPaused || !started || Touch.blocked;
    const folderOpen = game.folder.isOpen;
    const evening = clamp((game.minutes - 16.5 * 60) / 90, 0, 1) || 0;
    if (!paused) {
      if (Input.hit('Escape') && folderOpen) game.folder.close();
      if (!game.driving && !folderOpen) {
        for (const t of TOOLS) if (Input.hit(`Digit${t.key}`)) pickTool(t.id);
        if (Input.hit('KeyB')) openShop();
        if (Input.wheel) cycleTool(Input.wheel > 0 ? 1 : -1);
      }
      if (Input.hit('KeyF') && !game.driving) {
        if (folderOpen) game.folder.close();
        else if (game.active?.docsGiven) game.openFolder();
        else UI.toast(game.active ? 'Ask the driver for documents first [E]' : 'No documents yet: call the next vehicle', 'bad');
      }
      player.frozen = folderOpen;
      if (!game.driving) player.update(dt);
      traffic.update(dt);
      game.update(dt);
      events.update(dt);
      const hs = Math.hypot(player.vel.x, player.vel.z);
      tools.update(dt, hs > 0.6 && !game.driving, Input.down('ShiftLeft'));
      for (const c of traffic.cars) c.vehicle.setNight?.(evening);
    } else {
      tools.update(dt, false, false);
      game.guide.set(null);
      game.guide.update(dt);
    }
    const fl = G.world.floodlights;
    if (fl.visible) for (const s of fl.userData.spots) s.intensity = 6 + evening * 60;
    Audio.tickAmbience(dt, evening);
    UI.update(dt);
  };
  // test hook: advance the simulation without rendering
  window.__sim = (sec, step = 1 / 30) => { for (let t = 0; t < sec; t += step) { simulate(step); Input.endFrame(); } };

  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    simulate(dt);
    const folderOpen = game.folder.isOpen;
    document.body.classList.toggle('driving', !!game.driving);
    $('hint').classList.toggle('hidden', Input.locked || ((Input.fallback || Input.touch) && started) || menus.anyOpen() || folderOpen || game.ending || !!window.__noHint);
    if (window.__camOverride) { const o = window.__camOverride; engine.camera.position.set(...o.p); engine.camera.lookAt(...o.t); }
    if (!window.__noRender) engine.render(G.time);
    Input.endFrame();
  };
  requestAnimationFrame(loop);
  window.__G = G;
  window.__start = start;
  // first-frame hint
  $('hint').classList.remove('hidden');
}

// ---------------------------------------------------------------------- visual test scenes
function runTest(engine, player) {
  if (params.get('test') === 'chars') {
    // the whole cast; ?state=walk|sit|cuffed, ?hand=1 (reaching out), ?react=happy, ?wdbg=1 (skin weights)
    const pal = ['#888', '#f00', '#0f0', '#00f', '#ff0', '#f0f', '#0ff', '#f80', '#fff', '#0ff', '#f80', '#fff', '#a0f', '#8f0', '#000', '#a0f', '#8f0', '#000'].map((c) => new THREE.Color(c));
    CHAR_MODELS.forEach((name, i) => {
      const c = new Character(randomLook(1000 + i * 7, { model: name, ...(name === 'guard' ? { hat: 'officer' } : {}) }));
      c.group.position.set((i - 4) * (+params.get('gap') || 0.8), 0, +params.get('cz') || -3);
      engine.scene.add(c.group);
      (G.testChars ||= []).push(c);
      if (params.get('state')) c.setState(params.get('state'));
      else if (i === 4) c.setState('walk');
      if (params.get('hand')) c.handOut = 1;
      if (params.get('react')) c.react(params.get('react'), 1e9);
      if (params.get('wdbg') && c.shared) {
        const g = c.mesh.geometry.clone(), si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
        const col = new Float32Array(si.count * 3), t = new THREE.Color();
        for (let v = 0; v < si.count; v++) {
          let bk = 0;
          for (let k = 1; k < 4; k++) if (sw.getComponent(v, k) > sw.getComponent(v, bk)) bk = k;
          t.copy(pal[si.getComponent(v, bk)]).multiplyScalar(0.35 + 0.65 * sw.getComponent(v, bk));
          col[v * 3] = t.r; col[v * 3 + 1] = t.g; col[v * 3 + 2] = t.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        c.mesh.geometry = g;
        c.mesh.material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
      }
    });
    if (params.get('portraits')) {
      // passport photos of the whole cast, along the top of the screen
      import('./portrait.js').then(({ portrait }) => {
        const bar = document.createElement('div');
        bar.style.cssText = 'position:fixed;left:0;top:0;display:flex;gap:4px;z-index:99';
        for (const c of G.testChars) { const im = new Image(); im.src = portrait(c, params.get('portraits')); im.style.width = '138px'; bar.appendChild(im); }
        document.body.appendChild(bar);
      });
    }
    player.teleport(0.2, -0.8, 0);
    player.pitch = -0.12;
    if (params.get('cam')) window.__camOverride = { p: params.get('cam').split(',').map(Number), t: params.get('look').split(',').map(Number) };
  }
  if (params.get('test') === 'cars') {
    const types = ['kometa', 'volna', 'tundra', 'bubo', 'police', 'mamut', 'kasten', 'comet'];
    types.forEach((t, i) => {
      const v = new Vehicle(t, { paint: PAINTS[(i * 5) % PAINTS.length], plate: 'ZV ' + (100 + i * 37), stage: 10 });
      v.group.position.set(-14 + i * 3.6, 0, 9 + (t === 'mamut' || t === 'kasten' ? 1 : 0));
      v.group.rotation.y = -0.5;
      engine.scene.add(v.group);
      (G.testVeh ||= []).push(v);
      if (params.get('drivers')) {
        // seated like traffic seats its drivers
        const c = new Character(randomLook(77 + i * 13, { model: CHAR_MODELS[i % CHAR_MODELS.length] }));
        if (params.get('hand')) c.handOut = 1;
        TrafficCar.prototype.seatDriver.call({ driver: c, vehicle: v });
        (G.testChars ||= []).push(c);
      }
    });
    const sp = params.get('cam')?.split(',').map(Number) || [0, 1.7, 1];
    const lk = params.get('look')?.split(',').map(Number);
    player.teleport(sp[0], sp[2], lk ? Math.atan2(-(lk[0] - sp[0]), -(lk[1] - sp[2])) : Math.PI);
    if (params.get('pitch')) player.pitch = +params.get('pitch');
    if (params.get('open')) for (const l of G.testVeh[+params.get('open')].lids) l.target = 1;
  }
  $('loading').classList.add('hidden');
  let last = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    G.time += dt;
    if (G.windUniform) G.windUniform.value = G.time;
    player.update(dt);
    if (G.testChars) for (const c of G.testChars) { c.update(dt, engine.camera.position); if (c.state === 'walk') c.speed = 1.3; }
    if (G.testVeh) for (const v of G.testVeh) v.update(dt);
    if (window.__camOverride) { const o = window.__camOverride; engine.camera.position.set(...o.p); engine.camera.lookAt(...o.t); }
    engine.render(G.time);
    Input.endFrame();
  };
  requestAnimationFrame(loop);
  window.__G = G;
}

boot().catch((e) => {
  console.error(e);
  $('load-text').textContent = `Something went wrong: ${e.message}`;
});
