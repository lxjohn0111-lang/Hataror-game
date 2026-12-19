// HUD helpers: money, rank, clock, objectives, dream bar, toasts, banners, subtitles, prompts.
import { formatMoney } from './util.js';
import { Input } from './input.js';

// control names in prompts follow the active input method
export const ctl = (t) => (Input.touch ? String(t).replace(/LMB/g, 'E') : t);
import { RANKS, COMET_STAGES } from './data.js';

const $ = (id) => document.getElementById(id);

export const UI = {
  init() {
    this.el = {
      money: $('money'), rankBadge: $('rank-badge'), rankName: $('rank-name'), xp: $('xp-fill'), clock: $('clock'),
      obj: $('objective'), objTitle: document.querySelector('#objective .obj-title'), objLines: document.querySelector('#objective .obj-lines'),
      dream: $('dream'), dreamPct: $('dream-pct'), dreamFill: $('dream-fill'), dreamMark: $('dream-next-mark'), dreamNext: $('dream-next'),
      prompt: $('prompt'), cross: $('crosshair'), sub: $('subtitle'), toasts: $('toasts'), banner: $('banner'), streak: $('streak'),
      chase: $('chase-hud'), chaseFill: $('chase-fill'), chaseDist: $('chase-dist'), fade: $('fade'),
    };
    this.shownMoney = null;
    this.subT = 0;
    // progress ring for hold actions
    const ring = document.createElement('div');
    ring.id = 'hold-ring';
    ring.innerHTML = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" class="bg"/><circle cx="20" cy="20" r="16" class="fg"/></svg>';
    $('hud').appendChild(ring);
    this.el.ring = ring;
    this.el.ringFg = ring.querySelector('.fg');
    // folder notification
    const fb = document.createElement('div');
    fb.id = 'folder-badge';
    fb.innerHTML = '<b>F</b> DOCUMENTS';
    $('hud').appendChild(fb);
    this.el.folderBadge = fb;
    // weight scanner light
    const sc = document.createElement('div');
    sc.id = 'scanner';
    $('hud').appendChild(sc);
    this.el.scanner = sc;
  },

  money(v, delta = 0) {
    const el = this.el.money;
    el.textContent = formatMoney(Math.round(v));
    if (delta) {
      el.classList.remove('bump', 'loss');
      void el.offsetWidth;
      el.classList.add(delta > 0 ? 'bump' : 'loss');
      clearTimeout(this._mt);
      this._mt = setTimeout(() => el.classList.remove('bump', 'loss'), 500);
    }
  },

  rank(xp, rankIdx) {
    const r = RANKS[rankIdx], n = RANKS[rankIdx + 1];
    this.el.rankName.textContent = r.name;
    this.el.rankBadge.innerHTML = '<i></i>'.repeat(Math.min(5, 1 + Math.floor(rankIdx / 2)));
    const pct = n ? (xp - r.xp) / (n.xp - r.xp) : 1;
    this.el.xp.style.width = `${Math.round(Math.min(1, pct) * 100)}%`;
  },

  clock(min, day) {
    const h = Math.floor(min / 60), m = Math.floor(min % 60);
    this.el.clock.textContent = `DAY ${day} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  },

  objectives(title, lines) {
    this.el.objTitle.textContent = title;
    this.el.objLines.innerHTML = lines.map((l) => `<div class="${l.done ? 'done' : ''}">${l.text}${l.progress ? ` <span class="op">${l.progress}</span>` : ''}</div>`).join('');
  },

  dream(stage, money) {
    const total = COMET_STAGES.length - 1;
    const pct = stage / total;
    this.el.dreamPct.textContent = `${Math.round(pct * 100)}%`;
    this.el.dreamFill.style.width = `${pct * 100}%`;
    const next = COMET_STAGES[stage + 1];
    if (next) {
      this.el.dreamMark.style.left = `${((stage + 1) / total) * 100}%`;
      const left = next.price - money;
      this.el.dreamNext.innerHTML = left <= 0
        ? `<span class="ready">NEXT: ${next.name} — affordable! Visit the carport</span>`
        : `Next: ${next.name} · ${formatMoney(next.price)} <span class="left">(${formatMoney(left)} to go)</span>`;
      this.el.dream.classList.toggle('close', left <= 0);
    } else {
      this.el.dreamMark.style.left = '100%';
      this.el.dreamNext.textContent = 'RESTORED! Take her for a drive';
      this.el.dream.classList.add('close');
    }
  },

  prompt(p) {
    const el = this.el.prompt;
    if (!p) { if (el.innerHTML) el.innerHTML = ''; this.el.cross.classList.remove('active'); return; }
    const key = p.key ? `<b>${ctl(p.key)}</b>` : '';
    const html = `${key}<span class="${p.warn ? 'warn' : ''}">${ctl(p.text)}</span>`;
    if (el.innerHTML !== html) el.innerHTML = html;
    this.el.cross.classList.toggle('active', !p.warn);
  },

  hold(k) {
    const r = this.el.ring;
    if (k <= 0) { r.style.opacity = 0; return; }
    r.style.opacity = 1;
    this.el.ringFg.style.strokeDashoffset = `${100.5 * (1 - k)}`;
  },

  say(who, text, dur = 3.2) {
    this.el.sub.innerHTML = who ? `<span class="who">${who}:</span>${text}` : text;
    this.el.sub.classList.add('show');
    this.subT = dur;
  },

  toast(text, cls = '') {
    const d = document.createElement('div');
    d.className = `toast ${cls}`;
    d.innerHTML = text;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.remove(), 3100);
    while (this.el.toasts.children.length > 5) this.el.toasts.firstChild.remove();
  },

  banner(main, sub = '', bad = false) {
    const b = this.el.banner;
    b.querySelector('.banner-main').textContent = main;
    b.querySelector('.banner-main').classList.toggle('bad', bad);
    b.querySelector('.banner-sub').textContent = sub;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  },

  streak(n) {
    const s = this.el.streak;
    if (n >= 2) { s.innerHTML = `<b>×${n}</b>STREAK`; s.classList.add('show'); } else s.classList.remove('show');
  },

  folderBadge(on) { this.el.folderBadge.classList.toggle('show', !!on); },

  scanner(state) {
    const s = this.el.scanner;
    if (!state) { s.className = ''; s.textContent = ''; return; }
    s.className = 'show ' + state;
    s.textContent = state === 'bad' ? 'SCALE: WEIGHT ANOMALY' : 'SCALE: WEIGHT OK';
  },

  chase(on, k = 1, text = '') {
    this.el.chase.classList.toggle('hidden', !on);
    if (on) { this.el.chaseFill.style.width = `${Math.round(k * 100)}%`; this.el.chaseDist.textContent = text; }
  },

  fade(on) { this.el.fade.classList.toggle('on', on); },

  update(dt) {
    if (this.subT > 0) {
      this.subT -= dt;
      if (this.subT <= 0) this.el.sub.classList.remove('show');
    }
  },
};
