// On-screen touch controls for phones and tablets: a floating move stick on the left, drag to
// look on the right, and big buttons for interact (E), documents (F), brake and pause. Everything
// feeds the shared Input state, so the game code does not care where input came from.
import { Input } from './input.js';

const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const uaMobile = typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)));
const forced = new URLSearchParams(location.search).get('touch');

export const Touch = {
  // phones / tablets get lighter rendering and the touch layout
  mobile: forced ? forced !== '0' : coarse || uaMobile,
  enabled: false,
  el: null,
  stick: null, // { id, x0, y0 }
  lookId: null,
  lastX: 0,
  lastY: 0,
  R: 56,

  // handlers: onTap (any tap on the play area), onPause, isStarted()
  init(h) {
    this.h = h;
    const el = (this.el = document.createElement('div'));
    el.id = 'touch';
    el.className = 'hidden';
    el.innerHTML = `
      <div id="t-stick"><div id="t-knob"></div></div>
      <button class="tbtn" id="t-pause" aria-label="Pause"><i></i><i></i></button>
      <button class="tbtn big" id="t-act"><b>E</b><small>USE</small></button>
      <button class="tbtn" id="t-docs"><b>F</b><small>DOCS</small></button>
      <button class="tbtn" id="t-brake"><b>■</b><small>BRAKE</small></button>`;
    document.body.appendChild(el);
    this.base = el.querySelector('#t-stick');
    this.knob = el.querySelector('#t-knob');

    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', (e) => this.up(e));
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    const hold = (id, code, alsoPress) => {
      const b = el.querySelector(id);
      b.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        try { b.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
        b.classList.add('on');
        if (!this.h.isStarted()) { this.h.onTap(); return; }
        Input.vkeys.add(code);
        if (alsoPress) Input.pressed.add(code);
      });
      const rel = (e) => { e.stopPropagation(); b.classList.remove('on'); Input.vkeys.delete(code); };
      b.addEventListener('pointerup', rel);
      b.addEventListener('pointercancel', rel);
      b.addEventListener('lostpointercapture', rel);
    };
    hold('#t-act', 'KeyE', true);
    hold('#t-docs', 'KeyF', true);
    hold('#t-brake', 'Space', false);
    el.querySelector('#t-pause').addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.h.onPause();
    });

    // a touch anywhere switches to the touch layout (hybrid devices)
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !this.enabled) this.enable(); }, true);
    if (this.mobile) this.enable();
  },

  enable() {
    if (this.enabled) return;
    this.enabled = true;
    Input.touch = true;
    Input.unlock();
    Input.onUnlock = () => this.reset();
    document.body.classList.add('touch');
    this.el.classList.remove('hidden');
    this.h.onEnable?.();
  },

  // portrait phones: ask to rotate and hold the game
  get blocked() { return this.enabled && window.innerHeight > window.innerWidth * 1.05; },

  down(e) {
    e.preventDefault();
    if (!this.h.isStarted()) { this.h.onTap(); return; }
    try { this.el.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
    if (e.clientX < window.innerWidth * 0.42 && !this.stick) {
      this.stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
      this.base.classList.add('on');
      this.base.style.left = `${e.clientX}px`;
      this.base.style.top = `${e.clientY}px`;
      this.knob.style.transform = 'translate(-50%, -50%)';
    } else if (this.lookId === null) {
      this.lookId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  },

  move(e) {
    if (this.stick && e.pointerId === this.stick.id) {
      let dx = e.clientX - this.stick.x0, dy = e.clientY - this.stick.y0;
      const d = Math.hypot(dx, dy), R = this.R;
      // the base follows a thumb that slides past the edge
      if (d > R * 1.25) {
        const k = (d - R * 1.25) / d;
        this.stick.x0 += dx * k;
        this.stick.y0 += dy * k;
        this.base.style.left = `${this.stick.x0}px`;
        this.base.style.top = `${this.stick.y0}px`;
        dx = e.clientX - this.stick.x0;
        dy = e.clientY - this.stick.y0;
      }
      const l = Math.min(1, Math.hypot(dx, dy) / R);
      const a = Math.atan2(dy, dx);
      const dead = 0.12;
      const m = l < dead ? 0 : (l - dead) / (1 - dead);
      Input.axis.x = Math.cos(a) * m;
      Input.axis.y = -Math.sin(a) * m;
      if (m > 0.92) Input.vkeys.add('ShiftLeft'); else Input.vkeys.delete('ShiftLeft');
      this.knob.style.transform = `translate(calc(-50% + ${Math.cos(a) * l * R}px), calc(-50% + ${Math.sin(a) * l * R}px))`;
    } else if (e.pointerId === this.lookId) {
      // ~0.0048 rad per CSS pixel at default sensitivity
      Input.mouseDX += (e.clientX - this.lastX) * 2.2;
      Input.mouseDY += (e.clientY - this.lastY) * 2.2;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  },

  up(e) {
    if (this.stick && e.pointerId === this.stick.id) {
      this.stick = null;
      Input.axis.x = Input.axis.y = 0;
      Input.vkeys.delete('ShiftLeft');
      this.base.classList.remove('on');
      this.base.style.left = this.base.style.top = '';
      this.knob.style.transform = 'translate(-50%, -50%)';
    }
    if (e.pointerId === this.lookId) this.lookId = null;
  },

  // drop held controls (menus opening, pause)
  reset() {
    if (!this.enabled) return;
    this.stick = null;
    this.lookId = null;
    Input.axis.x = Input.axis.y = 0;
    Input.vkeys.clear();
    this.base.classList.remove('on');
    this.base.style.left = this.base.style.top = '';
    for (const b of this.el.querySelectorAll('.tbtn.on')) b.classList.remove('on');
  },
};

// Fit HUD and folder to small screens: --uiz scales the HUD and menus, --fz the document folder.
export function fitUI() {
  const w = window.innerWidth, h = window.innerHeight;
  const uiz = Math.min(1, Math.max(0.6, Math.min(h / 620, w / 1050)));
  const fz = Math.min(1, Math.max(0.55, Math.min(h / 560, w / 1100)));
  const r = document.documentElement.style;
  r.setProperty('--uiz', uiz.toFixed(3));
  r.setProperty('--fz', fz.toFixed(3));
}
