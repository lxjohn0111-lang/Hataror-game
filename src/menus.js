// Supply shop, Golden Comet restoration, end-of-shift report and pause/settings menu.
import { G } from './core.js';
import { Input } from './input.js';
import { UI, ctl } from './ui.js';
import { Audio } from './audio.js';
import { SDK } from './sdk.js';
import { UPGRADES, COMET_STAGES, RANKS, rankFor } from './data.js';
import { formatMoney } from './util.js';
import { fmtLongDate, dateOfDay } from './docs.js';
import { ICONS } from './icons.js';

const TOOL_KEY = { uv: 3, crowbar: 4, knife: 5 };
const ITEM_ICON = { uv: 'uv', crowbar: 'crowbar', knife: 'knife', drill: 'drill', gloves: 'gloves' };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Menus {
  constructor(game) {
    this.game = game;
    this.open = null; // 'shop' | 'report' | 'pause'
    this.returnTo = null;
    this.shopTab = 'tools';
    this.adUsedDay = -1;
    for (const id of ['shop', 'report', 'pause']) $(id).addEventListener('mousedown', (e) => e.stopPropagation());
  }

  anyOpen() { return !!this.open; }

  show(id) {
    for (const m of ['shop', 'report', 'pause']) $(m).classList.toggle('hidden', m !== id);
    this.open = id;
    Input.unlock();
    G.paused = id !== null && (id === 'pause' || id === 'shop' || id === 'report');
    this.game.tools.hidden = true;
    SDK.gameplayStop();
  }

  closeAll(relock = false) {
    for (const m of ['shop', 'report', 'pause']) $(m).classList.add('hidden');
    this.open = null;
    G.paused = false;
    this.game.tools.hidden = false;
    if (this.game.running) SDK.gameplayStart();
    if (relock) setTimeout(() => Input.lock(), 20);
  }

  // ------------------------------------------------------------------ shop
  // focus: an item id to highlight (a locked tool the player just tried to pick); buying it equips
  // it and goes straight back to work
  openShop(tab = this.shopTab, from = null, focus = null) {
    if (this.game.driving) return;
    this.shopTab = tab;
    this.returnTo = from;
    this.focus = focus;
    Audio.sfx('open');
    this.show('shop');
    this.renderShop();
    if (focus) $('shop-body').querySelector(`[data-item="${focus}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  // the HUD shop button glows when there is something new the player can afford
  refreshShopBadge() {
    const g = this.game, s = g.save;
    const can = UPGRADES.some((u) => !g.tools.owned.has(u.id) && !s.upgrades.includes(u.id) && s.money >= u.price);
    $('shop-btn')?.classList.toggle('afford', can);
  }

  renderShop() {
    const g = this.game, s = g.save;
    const tab = this.shopTab;
    const tabs = [['tools', 'TOOLS'], ['post', 'BORDER POST'], ['comet', 'GOLDEN COMET']];
    let body = `<div class="shop-head"><h1>${tab === 'comet' ? 'GOLDEN COMET GARAGE' : 'SUPPLY CATALOGUE'}</h1><div class="shop-money">${formatMoney(s.money)}</div></div>`;
    body += `<div class="tabs">${tabs.map(([id, n]) => `<div class="tab ${id === tab ? 'active' : ''}" data-tab="${id}">${n}</div>`).join('')}</div>`;
    if (tab === 'comet') body += this.cometHTML();
    else {
      body += '<div class="items">';
      for (const u of UPGRADES.filter((x) => x.tab === tab)) {
        const owned = g.tools.owned.has(u.id) || s.upgrades.includes(u.id);
        const afford = s.money >= u.price;
        const req = u.id === 'drill' && !g.tools.owned.has('screwdriver') ? 'Needs a screwdriver' : '';
        const icon = ITEM_ICON[u.id] ? `<svg viewBox="0 0 32 32">${ICONS[ITEM_ICON[u.id]]}</svg>` : '';
        const key = TOOL_KEY[u.id] ? `<div class="slotkey">TOOL · KEY ${TOOL_KEY[u.id]}</div>` : '';
        body += `<div class="item ${owned ? 'owned' : ''} ${u.id === this.focus ? 'focus' : ''}" data-item="${u.id}"><div class="it-head">${icon}<div><div class="nm">${esc(u.name)}</div>${key}</div></div><div class="ds">${esc(ctl(u.desc))}</div>`;
        if (req) body += `<div class="req">${req}</div>`;
        body += owned ? '<button class="btn ghost" disabled>OWNED</button>' : `<button class="btn ${afford ? 'primary' : ''}" data-buy="${u.id}" ${afford ? '' : 'disabled'}>BUY · ${formatMoney(u.price)}</button>`;
        body += '</div>';
      }
      body += '</div>';
    }
    body += `<div class="report-actions"><button class="btn" data-act="close">${this.returnTo === 'report' ? '◂ BACK TO REPORT' : 'BACK TO WORK'}</button></div>`;
    const el = $('shop-body');
    el.innerHTML = body;
    el.querySelectorAll('[data-tab]').forEach((t) => t.addEventListener('click', () => { this.shopTab = t.dataset.tab; Audio.sfx('click'); this.renderShop(); }));
    el.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => this.buy(b.dataset.buy)));
    el.querySelectorAll('[data-comet]').forEach((b) => b.addEventListener('click', () => this.buyComet()));
    el.querySelectorAll('[data-drive]').forEach((b) => b.addEventListener('click', () => this.joyride()));
    el.querySelectorAll('[data-cometad]').forEach((b) => b.addEventListener('click', () => this.cometAd(b)));
    el.querySelector('[data-act=close]').addEventListener('click', () => this.closeShop());
  }

  cometHTML() {
    const s = this.game.save;
    const stage = s.comet;
    const total = COMET_STAGES.length - 1;
    let h = `<div class="promo"><div class="big">RESTORATION ${Math.round((stage / total) * 100)}%</div><div>Every Zolt you earn at the border brings the legendary 1959 Golden Comet closer to the road.</div></div>`;
    h += '<div class="comet-stages">';
    for (let i = 1; i <= total; i++) {
      const st = COMET_STAGES[i];
      h += `<div class="stage ${i <= stage ? 'done' : i === stage + 1 ? 'next' : ''}"><div>${i}. ${esc(st.name)}</div><div class="c">${i <= stage ? '✓' : formatMoney(st.price)}</div></div>`;
    }
    h += '</div>';
    const next = COMET_STAGES[stage + 1];
    h += '<div class="report-actions">';
    if (next) {
      const afford = s.money >= next.price;
      h += `<button class="btn ${afford ? 'primary' : ''}" data-comet="1" ${afford ? '' : 'disabled'}>${esc(next.name.toUpperCase())} · ${formatMoney(next.price)}<small>${esc(next.desc)}</small></button>`;
      if (!afford && SDK.sdk && this.adUsedDay !== s.day) {
        const bonus = Math.max(20, Math.round(next.price * 0.15 / 5) * 5);
        h += `<button class="btn" data-cometad="${bonus}">▶ WATCH AD · +${formatMoney(bonus)}<small>once per day</small></button>`;
      }
    } else {
      h += '<button class="btn primary" data-drive="1">DRIVE THE GOLDEN COMET ▸<small>W/S drive · A/D steer · E to park</small></button>';
    }
    h += '</div>';
    return h;
  }

  buy(id) {
    const g = this.game, s = g.save;
    const u = UPGRADES.find((x) => x.id === id);
    if (!u || s.money < u.price) return;
    g.spend(u.price);
    const tool = TOOL_KEY[id];
    if (tool) {
      // a new tool goes straight into your hand
      g.tools.owned.add(id);
      g.tools.setTool(id, true);
      UI.toast(`New tool: <b>${u.name}</b> — in your hand · key [${tool}]`, 'gold');
    } else {
      s.upgrades.push(id);
      g.applyUpgrades();
      if (id === 'dog') g.events.ensureDog();
      if (id === 'radio') Audio.radio(true, 1);
      UI.toast(`Installed: <b>${u.name}</b>`, 'gold');
    }
    Audio.sfx('cash');
    SDK.happytime();
    g.persist();
    this.refreshShopBadge();
    // bought what they came for: back to work
    if (tool && id === this.focus && this.returnTo !== 'report') { this.focus = null; this.closeAll(true); return; }
    this.renderShop();
  }

  buyComet() {
    const g = this.game, s = g.save;
    const next = COMET_STAGES[s.comet + 1];
    if (!next || s.money < next.price) return;
    g.spend(next.price);
    s.comet++;
    g.comet.setCometStage(s.comet);
    g.persist();
    Audio.sfx('levelup');
    SDK.happytime();
    UI.dream(s.comet, s.money);
    const done = s.comet >= COMET_STAGES.length - 1;
    this.closeAll(true);
    UI.banner(done ? 'GOLDEN COMET RESTORED!' : `COMET: ${next.name.toUpperCase()}`, done ? 'She shines like the sun. Go take her for a spin!' : `Restoration ${Math.round((s.comet / (COMET_STAGES.length - 1)) * 100)}% complete`);
    // walk the player to admire the car
    const c = g.comet.group.position;
    g.player.lookOverride = { target: c.clone().setY(0.8), t: 1.6 };
  }

  async cometAd(btn) {
    const bonus = +btn.dataset.cometad;
    btn.disabled = true;
    Audio.duck(true);
    const ok = await SDK.rewarded();
    Audio.duck(false);
    if (ok) {
      this.adUsedDay = this.game.save.day;
      this.game.addMoney(bonus, 'Garage sponsorship');
      this.game.persist();
    } else UI.toast('The ad could not be shown right now', 'bad');
    if (this.open === 'shop') this.renderShop();
  }

  closeShop() {
    Audio.sfx('click');
    if (this.returnTo === 'report') { this.returnTo = null; this.openReport(this.lastReport.ds, this.lastReport.day); return; }
    this.closeAll(true);
  }

  joyride() {
    this.closeAll(true);
    this.game.events.startJoyride();
  }

  // ------------------------------------------------------------------ report
  openReport(ds, day) {
    this.lastReport = { ds, day };
    const g = this.game, s = g.save;
    UI.fade(false);
    this.show('report');
    const rank = rankFor(s.xp);
    const row = (k, v, cls = '') => `<div>${k}</div><div class="v ${cls}">${v}</div>`;
    const money = (v) => (v < 0 ? `−${formatMoney(-v)}` : formatMoney(v));
    let h = `<h1>SHIFT REPORT · DAY ${day}</h1><div style="opacity:.7">${fmtLongDate(dateOfDay(day))} · Border Post 7, Pinevar Pass</div>`;
    h += '<div class="report-grid">';
    h += row('Vehicles processed', ds.processed);
    h += row('Correct decisions', `${ds.correct} / ${ds.processed}`, ds.correct === ds.processed && ds.processed ? 'pos' : '');
    h += row('Best streak', `×${ds.bestStreak}`);
    h += row('Contraband seized', `${ds.seized} (${formatMoney(ds.seizedValue)})`, ds.seized ? 'pos' : '');
    h += row('Hidden compartments found', ds.hiddenFound);
    h += row('Arrests', ds.arrests);
    if (ds.chases) h += row('Runaways caught', ds.chases, 'pos');
    h += row('Objective bonuses', formatMoney(ds.objBonus), ds.objBonus ? 'pos' : '');
    h += row(`Daily wage (${RANKS[rank].name})`, formatMoney(ds.wage || 0), 'pos');
    if (ds.fines) h += row('Fines & penalties', `−${formatMoney(ds.fines)}`, 'neg');
    if (ds.iaFine) h += row('Internal Affairs (bribes!)', `−${formatMoney(ds.iaFine)}`, 'neg');
    const net = ds.earned - ds.fines;
    h += `<div class="total">Net today</div><div class="v total">${money(net)}</div>`;
    h += '</div>';
    // objectives summary
    if (g.objectives) h += `<div style="font-size:14px;opacity:.85">${g.objectives.map((o) => `<span class="${o.done ? 'obj-done' : ''}" style="margin:0 8px">${o.done ? '✓' : '✗'} ${esc(o.text(o.target))}</span>`).join('')}</div>`;
    // the dream
    const next = COMET_STAGES[s.comet + 1];
    h += `<div class="promo"><div class="big">${formatMoney(s.money)}</div>`;
    h += next ? `<div>Golden Comet: <b>${esc(next.name)}</b> costs ${formatMoney(next.price)}${s.money >= next.price ? ' — <b style="color:var(--gold)">you can afford it!</b>' : ` — ${formatMoney(next.price - s.money)} to go`}</div>` : '<div>The Golden Comet is fully restored. Legend.</div>';
    h += '</div>';
    h += '<div class="report-actions">';
    if (SDK.sdk && ds.seizedValue > 0 && !ds.doubled) h += `<button class="btn" data-act="double">▶ DOUBLE SEIZURE BONUS<small>watch an ad · +${formatMoney(Math.min(250, ds.seizedValue))}</small></button>`;
    h += '<button class="btn" data-act="shop">SHOP & GARAGE</button>';
    h += `<button class="btn primary" data-act="next">START DAY ${s.day} ▸</button>`;
    h += '</div>';
    const el = $('report-body');
    el.innerHTML = h;
    el.querySelector('[data-act=shop]').addEventListener('click', () => this.openShop(next && s.money >= next.price ? 'comet' : 'tools', 'report'));
    el.querySelector('[data-act=next]').addEventListener('click', (e) => this.nextDay(e.currentTarget));
    el.querySelector('[data-act=double]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      Audio.duck(true);
      const ok = await SDK.rewarded();
      Audio.duck(false);
      if (ok) { ds.doubled = true; g.addMoney(Math.min(250, ds.seizedValue), 'Seizure bonus doubled!'); g.persist(); }
      else UI.toast('The ad could not be shown right now', 'bad');
      this.openReport(ds, day);
    });
  }

  async nextDay(btn) {
    btn.disabled = true;
    Audio.duck(true);
    await SDK.midgame();
    Audio.duck(false);
    this.closeAll(false);
    Input.lock();
    this.game.nextDay();
  }

  // ------------------------------------------------------------------ pause
  openPause() {
    if (this.open) return;
    this.show('pause');
    this.renderPause();
    Audio.duck(true);
  }

  renderPause() {
    const st = this.game.save.settings;
    const q = st.quality;
    let h = '<h1>PAUSED</h1><div style="opacity:.7;margin-bottom:10px">Border Post 7 is waiting, officer.</div>';
    h += `<div class="setting"><span>Sound volume</span><input type="range" min="0" max="1" step="0.05" value="${st.volume}" data-set="volume"></div>`;
    h += `<div class="setting"><span>Radio music</span><input type="range" min="0" max="1" step="0.05" value="${st.music}" data-set="music"></div>`;
    h += `<div class="setting"><span>Look sensitivity</span><input type="range" min="0.3" max="2.5" step="0.05" value="${st.sens}" data-set="sens"></div>`;
    h += `<div class="setting"><span>Graphics</span><div class="opts">${['low', 'medium', 'high'].map((x) => `<span class="opt ${x === q ? 'on' : ''}" data-q="${x}">${x.toUpperCase()}</span>`).join('')}</div></div>`;
    h += Input.touch
      ? '<div class="controls-list"><div><b>Left stick</b> walk · push far to run</div><div><b>Drag right side</b> look</div><div><b>E</b> interact · hold to use tool</div><div><b>F</b> open documents</div><div><b>Tap a tool</b> switch tool</div><div><b>SHOP</b> buy tools</div><div><b>II</b> pause</div><div>In the folder: tap a field, then the matching field to compare</div></div>'
      : '<div class="controls-list"><div><b>WASD</b> walk · <b>Shift</b> run</div><div><b>Mouse</b> look</div><div><b>E</b> interact / talk</div><div><b>F</b> open documents</div><div><b>1–5 / wheel</b> switch tool</div><div><b>B</b> shop</div><div><b>Hold LMB</b> use tool</div><div><b>Esc</b> pause</div><div>In the folder: click a field, then the matching field to compare</div></div>';
    h += '<div class="report-actions"><button class="btn primary" data-act="resume">RESUME</button><button class="btn ghost" data-act="reset">RESET PROGRESS</button></div>';
    const el = $('pause-body');
    el.innerHTML = h;
    el.querySelectorAll('[data-set]').forEach((r) => r.addEventListener('input', () => { st[r.dataset.set] = +r.value; this.applySettings(); }));
    el.querySelectorAll('[data-q]').forEach((o) => o.addEventListener('click', () => { st.quality = o.dataset.q; st.qualitySet = true; this.applySettings(); this.renderPause(); }));
    el.querySelector('[data-act=resume]').addEventListener('click', () => this.resume());
    const reset = el.querySelector('[data-act=reset]');
    reset.addEventListener('click', () => {
      if (reset.dataset.sure) { SDK.wipe(); location.reload(); return; }
      reset.dataset.sure = '1';
      reset.innerHTML = 'CLICK AGAIN TO ERASE EVERYTHING';
    });
  }

  applySettings() {
    const g = this.game, st = g.save.settings;
    Audio.setVolume(st.volume);
    Audio.musicVol = st.music;
    if (g.upgradeSet?.has('radio')) Audio.radio(true, 1);
    g.player.sensitivity = 0.0022 * st.sens;
    if (g.engine.quality !== st.quality) g.engine.setQuality(st.quality);
    g.persist();
  }

  resume() {
    Audio.duck(false);
    Audio.sfx('click');
    this.closeAll(true);
  }
}
