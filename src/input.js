// Keyboard / mouse input with pointer lock.
export const Input = {
  keys: new Set(),
  pressed: new Set(),
  mouseDX: 0,
  mouseDY: 0,
  buttons: new Set(),
  clicked: new Set(),
  wheel: 0,
  locked: false,
  fallback: false, // pointer lock refused (sandboxed frames): drag to look
  canvas: null,
  enabled: true,

  init(canvas) {
    this.canvas = canvas;
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked && !(this.fallback && e.buttons && e.target === canvas)) return;
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    });
    canvas.addEventListener('mousedown', (e) => {
      this.buttons.add(e.button);
      this.clicked.add(e.button);
    });
    window.addEventListener('mouseup', (e) => this.buttons.delete(e.button));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => { if (this.locked || this.fallback) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockerror', () => this.refused());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) this.fallback = false;
      window.dispatchEvent(new CustomEvent('lockchange', { detail: this.locked }));
    });
  },

  lock() {
    if (!this.locked && this.canvas.requestPointerLock) {
      try {
        const p = this.canvas.requestPointerLock({ unadjustedMovement: false });
        if (p && p.catch) p.catch(() => this.refused());
      } catch (e) { this.refused(); }
    } else if (!this.canvas.requestPointerLock) this.refused();
  },
  // true when the mouse can steer the view (pointer locked, or drag-to-look fallback)
  get look() { return this.locked || this.fallback; },
  refused() {
    if (this.locked || this.fallback) return;
    this.fallback = true;
    window.dispatchEvent(new CustomEvent('lockrefused'));
  },
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); },

  down(code) { return this.enabled && this.keys.has(code); },
  hit(code) { return this.enabled && this.pressed.has(code); },
  click(btn = 0) { return this.enabled && this.clicked.has(btn); },
  held(btn = 0) { return this.enabled && this.buttons.has(btn); },

  endFrame() {
    this.pressed.clear();
    this.clicked.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  },
};
