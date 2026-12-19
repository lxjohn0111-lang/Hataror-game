// Fully procedural WebAudio: ambience, engines, footsteps, gibberish voices, SFX and an 80s synth radio.
export const Audio = {
  ctx: null,
  muted: false,
  volume: 0.8,
  musicVol: 0.5,
  started: false,

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain(); this.sfxBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = 0.55; this.ambBus.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0; this.musicBus.connect(this.master);
    // noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.6 + b * 3; }
    this.noise = buf;
    this.startAmbience();
  },

  resume() {
    this.init();
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  },

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
  },
  setVolume(v) {
    this.volume = v;
    if (this.master && !this.muted) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  },
  // pause (ads): fade master without forgetting mute state
  duck(on) {
    if (!this.master) return;
    this.master.gain.setTargetAtTime(on || this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  },

  // --------------------------------------------------------------- helpers
  env(g, t, a, peak, dcy, sus = 0) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sus), t + a + dcy);
  },
  osc(type, f, t, dur, peak = 0.2, bus) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    const g = c.createGain();
    this.env(g, t, 0.005, peak, dur);
    o.connect(g).connect(bus || this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  },
  noiseBurst(t, dur, peak, freq = 1200, q = 0.8, type = 'bandpass', bus) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    this.env(g, t, 0.004, peak, dur);
    s.connect(f).connect(g).connect(bus || this.sfxBus);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
    return { s, f, g };
  },

  // --------------------------------------------------------------- ambience
  startAmbience() {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
    const g = c.createGain(); g.gain.value = 0.16;
    s.connect(f).connect(g).connect(this.ambBus);
    s.start();
    this.wind = { f, g };
    // leaves rustle
    const s2 = c.createBufferSource();
    s2.buffer = this.noise; s2.loop = true;
    const f2 = c.createBiquadFilter(); f2.type = 'highpass'; f2.frequency.value = 3000;
    const g2 = c.createGain(); g2.gain.value = 0.012;
    s2.connect(f2).connect(g2).connect(this.ambBus);
    s2.start();
    this.rustle = g2;
    this.birdT = 1;
  },
  tickAmbience(dt, evening = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const w = 0.12 + Math.sin(t * 0.13) * 0.05 + Math.sin(t * 0.37) * 0.03;
    this.wind.g.gain.setTargetAtTime(w, t, 0.5);
    this.wind.f.frequency.setTargetAtTime(300 + Math.sin(t * 0.2) * 120, t, 0.5);
    this.rustle.gain.setTargetAtTime(0.006 + Math.max(0, Math.sin(t * 0.21)) * 0.012, t, 0.5);
    this.birdT -= dt;
    if (this.birdT <= 0) {
      this.birdT = 1.5 + Math.random() * 5;
      if (evening > 0.6 && Math.random() < 0.5) this.cricket(); else this.bird();
    }
  },
  bird() {
    const c = this.ctx, t = c.currentTime;
    const base = 2200 + Math.random() * 2200;
    const n = 2 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      const o = c.createOscillator(); o.type = 'sine';
      const st = t + i * (0.09 + Math.random() * 0.06);
      o.frequency.setValueAtTime(base, st);
      o.frequency.exponentialRampToValueAtTime(base * (0.7 + Math.random() * 0.7), st + 0.07);
      const g = c.createGain(); this.env(g, st, 0.01, 0.025, 0.08);
      const p = c.createStereoPanner(); p.pan.value = Math.random() * 2 - 1;
      o.connect(g).connect(p).connect(this.ambBus);
      o.start(st); o.stop(st + 0.12);
    }
  },
  cricket() {
    const c = this.ctx, t = c.currentTime;
    for (let i = 0; i < 6; i++) this.osc('square', 4300, t + i * 0.05, 0.02, 0.008, this.ambBus);
  },

  // --------------------------------------------------------------- sfx
  sfx(name, opt = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const c = this.ctx, t = c.currentTime;
    switch (name) {
      case 'step': this.noiseBurst(t, 0.07, opt.run ? 0.09 : 0.06, 700 + Math.random() * 400, 1.2); break;
      case 'click': this.osc('triangle', 1400, t, 0.04, 0.08); break;
      case 'hover': this.osc('sine', 900, t, 0.03, 0.03); break;
      case 'stamp': this.osc('sine', 90, t, 0.18, 0.5); this.noiseBurst(t, 0.12, 0.35, 900, 0.7); this.noiseBurst(t + 0.02, 0.2, 0.12, 3000, 0.5); break;
      case 'paper': this.noiseBurst(t, 0.25, 0.08, 4000, 0.6, 'highpass'); break;
      case 'cash':
        this.osc('sine', 1318, t, 0.25, 0.14); this.osc('sine', 1760, t + 0.07, 0.35, 0.14); this.osc('triangle', 2637, t + 0.07, 0.25, 0.04);
        this.noiseBurst(t, 0.08, 0.05, 6000, 1, 'highpass'); break;
      case 'bad': this.osc('square', 220, t, 0.18, 0.08); this.osc('square', 165, t + 0.15, 0.3, 0.08); break;
      case 'good': this.osc('triangle', 660, t, 0.12, 0.1); this.osc('triangle', 990, t + 0.09, 0.2, 0.1); break;
      case 'found': [784, 988, 1175, 1568].forEach((f, i) => this.osc('triangle', f, t + i * 0.07, 0.25, 0.09)); break;
      case 'levelup': [523, 659, 784, 1046, 1318].forEach((f, i) => this.osc('square', f, t + i * 0.09, 0.3, 0.05)); [523, 784].forEach((f) => this.osc('triangle', f, t + 0.45, 0.8, 0.08)); break;
      case 'lid': { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(140, t); o.frequency.linearRampToValueAtTime(220, t + 0.25); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 6; const g = c.createGain(); this.env(g, t, 0.03, 0.05, 0.3); o.connect(f).connect(g).connect(this.sfxBus); o.start(t); o.stop(t + 0.4); this.noiseBurst(t + 0.22, 0.08, 0.12, 400, 1); break; }
      case 'screw': for (let i = 0; i < 4; i++) this.noiseBurst(t + i * 0.06, 0.025, 0.07, 3500, 3); break;
      case 'drill': { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(320, t); const g = c.createGain(); this.env(g, t, 0.02, 0.04, 0.25); o.connect(g).connect(this.sfxBus); o.start(t); o.stop(t + 0.3); break; }
      case 'pry': this.osc('sawtooth', 110, t, 0.2, 0.06); this.noiseBurst(t, 0.15, 0.1, 1800, 4); break;
      case 'pop': this.noiseBurst(t, 0.1, 0.3, 600, 1); this.osc('sine', 160, t, 0.12, 0.25); break;
      case 'cut': { const n = this.noiseBurst(t, 0.18, 0.12, 2500, 1.5); n.f.frequency.linearRampToValueAtTime(5000, t + 0.18); break; }
      case 'zip': { const n = this.noiseBurst(t, 0.3, 0.08, 3000, 2); n.f.frequency.linearRampToValueAtTime(6000, t + 0.3); break; }
      case 'barrier': { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(70, t); o.frequency.linearRampToValueAtTime(95, t + 1.0); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; const g = c.createGain(); this.env(g, t, 0.1, 0.05, 1.1); o.connect(f).connect(g).connect(this.sfxBus); o.start(t); o.stop(t + 1.3); this.osc('square', 1000, t, 0.05, 0.03); break; }
      case 'button': this.osc('sine', 880, t, 0.08, 0.12); this.osc('sine', 1320, t + 0.08, 0.12, 0.1); this.noiseBurst(t, 0.03, 0.1, 2000, 1); break;
      case 'honk': { for (const f of [392, 494]) { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f * (opt.pitch || 1); const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 1400; const g = c.createGain(); this.env(g, t, 0.01, 0.06, 0.35, 0.03); g.gain.setTargetAtTime(0.0001, t + 0.35, 0.03); o.connect(fl).connect(g).connect(this.sfxBus); o.start(t); o.stop(t + 0.5); } break; }
      case 'crash': this.noiseBurst(t, 0.6, 0.5, 500, 0.5); this.noiseBurst(t, 0.3, 0.3, 2500, 0.8); this.osc('sine', 60, t, 0.4, 0.5); break;
      case 'snap': this.noiseBurst(t, 0.08, 0.5, 1500, 1); this.osc('square', 300, t, 0.05, 0.1); break;
      case 'goat': { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(420, t); o.frequency.linearRampToValueAtTime(380, t + 0.6); const lfo = c.createOscillator(); lfo.frequency.value = 18; const lg = c.createGain(); lg.gain.value = 40; lfo.connect(lg).connect(o.frequency); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 2; const g = c.createGain(); this.env(g, t, 0.05, 0.12, 0.6); o.connect(f).connect(g).connect(this.sfxBus); o.start(t); lfo.start(t); o.stop(t + 0.7); lfo.stop(t + 0.7); break; }
      case 'cluck': for (let i = 0; i < 3; i++) { const o = c.createOscillator(); o.type = 'square'; const st = t + i * 0.12; o.frequency.setValueAtTime(700, st); o.frequency.exponentialRampToValueAtTime(400, st + 0.06); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; const g = c.createGain(); this.env(g, st, 0.005, 0.07, 0.07); o.connect(f).connect(g).connect(this.sfxBus); o.start(st); o.stop(st + 0.1); } break;
      case 'bark': for (let i = 0; i < 2; i++) { const st = t + i * 0.22; this.noiseBurst(st, 0.12, 0.25, 700, 2); const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(380, st); o.frequency.exponentialRampToValueAtTime(200, st + 0.12); const g = c.createGain(); this.env(g, st, 0.005, 0.1, 0.12); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1200; o.connect(f).connect(g).connect(this.sfxBus); o.start(st); o.stop(st + 0.15); } break;
      case 'squawk': { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.25); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2200; f.Q.value = 3; const g = c.createGain(); this.env(g, t, 0.01, 0.12, 0.28); o.connect(f).connect(g).connect(this.sfxBus); o.start(t); o.stop(t + 0.3); break; }
      case 'whoosh': { const n = this.noiseBurst(t, 0.35, 0.1, 600, 0.7); n.f.frequency.exponentialRampToValueAtTime(3000, t + 0.3); break; }
      case 'camera': this.noiseBurst(t, 0.05, 0.2, 4000, 1); this.osc('sine', 2400, t + 0.05, 0.3, 0.03); break;
      case 'open': this.osc('triangle', 520, t, 0.08, 0.06); this.osc('triangle', 780, t + 0.05, 0.1, 0.05); break;
      default: break;
    }
  },

  // --------------------------------------------------------------- voices
  voice(text, pitch = 1, mood = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return 0;
    const c = this.ctx;
    let t = c.currentTime + 0.02;
    const syl = Math.min(22, Math.max(3, Math.round(text.length / 4)));
    const base = 150 * pitch;
    const out = c.createGain(); out.gain.value = 0.22; out.connect(this.sfxBus);
    const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 5;
    const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 7;
    f1.connect(out); f2.connect(out);
    const o = c.createOscillator(); o.type = 'sawtooth';
    const g = c.createGain(); g.gain.value = 0;
    o.connect(g); g.connect(f1); g.connect(f2);
    const vowels = [[700, 1200], [400, 2000], [300, 2300], [500, 900], [350, 800], [600, 1700]];
    for (let i = 0; i < syl; i++) {
      const d = 0.07 + Math.random() * 0.08;
      const v = vowels[Math.floor(Math.random() * vowels.length)];
      const p = base * (1 + (Math.random() - 0.5) * 0.35 + mood * 0.15 + (i === syl - 1 && text.endsWith('?') ? 0.3 : 0));
      o.frequency.setTargetAtTime(p, t, 0.015);
      f1.frequency.setTargetAtTime(v[0] * (0.9 + pitch * 0.1), t, 0.01);
      f2.frequency.setTargetAtTime(v[1] * (0.9 + pitch * 0.1), t, 0.01);
      g.gain.setTargetAtTime(1, t, 0.008);
      g.gain.setTargetAtTime(0.0, t + d * 0.75, 0.012);
      t += d + (Math.random() < 0.15 ? 0.08 : 0.01);
    }
    o.start(c.currentTime);
    o.stop(t + 0.1);
    return t - c.currentTime;
  },

  // --------------------------------------------------------------- engines
  engine() {
    if (!this.ctx) return null;
    const c = this.ctx;
    const o1 = c.createOscillator(); o1.type = 'sawtooth';
    const o2 = c.createOscillator(); o2.type = 'square';
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400; f.Q.value = 2;
    const g = c.createGain(); g.gain.value = 0;
    const pan = c.createStereoPanner();
    o1.connect(f); o2.connect(f); f.connect(g).connect(pan).connect(this.sfxBus);
    o1.start(); o2.start();
    const base = 32 + Math.random() * 18;
    return {
      set: (speed, dist, panV = 0, boost = 1) => {
        const t = c.currentTime;
        const fr = base * (1 + Math.min(speed, 25) * 0.09);
        o1.frequency.setTargetAtTime(fr, t, 0.08);
        o2.frequency.setTargetAtTime(fr * 0.5, t, 0.08);
        f.frequency.setTargetAtTime(300 + speed * 40, t, 0.1);
        const vol = Math.min(0.22, (0.5 / Math.max(1, dist * 0.6)) * (0.35 + Math.min(1, speed / 10) * 0.5)) * boost;
        g.gain.setTargetAtTime(vol, t, 0.1);
        pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, panV)), t, 0.1);
      },
      stop: () => { const t = c.currentTime; g.gain.setTargetAtTime(0, t, 0.1); o1.stop(t + 0.5); o2.stop(t + 0.5); },
    };
  },

  siren(on) {
    if (!this.ctx) return;
    if (on && !this._siren) {
      const c = this.ctx;
      const o = c.createOscillator(); o.type = 'square';
      const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 1.6;
      const lg = c.createGain(); lg.gain.value = 140;
      lfo.connect(lg).connect(o.frequency);
      o.frequency.value = 760;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
      const g = c.createGain(); g.gain.value = 0.045;
      o.connect(f).connect(g).connect(this.sfxBus);
      o.start(); lfo.start();
      this._siren = { o, lfo, g };
    } else if (!on && this._siren) {
      const t = this.ctx.currentTime;
      this._siren.g.gain.setTargetAtTime(0, t, 0.1);
      this._siren.o.stop(t + 0.4); this._siren.lfo.stop(t + 0.4);
      this._siren = null;
    }
  },

  // --------------------------------------------------------------- radio
  radio(on, vol = 0.5) {
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(on ? vol * this.musicVol : 0, this.ctx.currentTime, 0.4);
    if (on && !this._radio) this.startRadio();
  },
  startRadio() {
    const c = this.ctx;
    const bpm = 112, beat = 60 / bpm;
    const prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    let next = c.currentTime + 0.1, step = 0;
    const tick = () => {
      while (next < c.currentTime + 0.3) {
        const bar = Math.floor(step / 8) % 4;
        const ch = prog[bar];
        const s = step % 8;
        // bass
        if (s % 2 === 0) this.osc('sawtooth', mtof(ch[0] - 24), next, beat * 0.45, 0.09, this.musicBus);
        // arp
        this.osc('square', mtof(ch[s % 3] + 12 + (s > 5 ? 12 : 0)), next, beat * 0.3, 0.025, this.musicBus);
        // pad on bar start
        if (s === 0) ch.forEach((m) => this.osc('triangle', mtof(m), next, beat * 7.5, 0.03, this.musicBus));
        // drums
        if (s % 4 === 0) { this.osc('sine', 70, next, 0.15, 0.25, this.musicBus); }
        if (s % 4 === 2) this.noiseBurst(next, 0.12, 0.08, 1800, 0.6, 'bandpass', this.musicBus);
        this.noiseBurst(next, 0.03, 0.02, 8000, 1, 'highpass', this.musicBus);
        next += beat / 2;
        step++;
      }
    };
    this._radio = setInterval(tick, 100);
  },
};
