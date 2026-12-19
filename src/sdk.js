// CrazyGames SDK v3 wrapper. Everything degrades gracefully when the SDK is unavailable (local dev, adblock).
const SAVE_KEY = 'hataror_save_v1';

export const SDK = {
  sdk: null,
  ready: false,
  env: 'local',
  playing: false,
  adPlaying: false,
  lastMidgame: 0,
  onMute: null,
  onPauseForAd: null,

  async init() {
    try {
      const cg = window.CrazyGames && window.CrazyGames.SDK;
      if (!cg) return false;
      await cg.init();
      this.sdk = cg;
      this.ready = true;
      this.env = cg.environment || 'crazygames';
      try {
        cg.game.addSettingsChangeListener?.((s) => { if (this.onMute) this.onMute(!!s.muteAudio); });
      } catch (e) { /* ignore */ }
      return true;
    } catch (e) {
      console.warn('CrazyGames SDK unavailable:', e?.message || e);
      return false;
    }
  },

  get muteAudio() {
    try { return !!this.sdk?.game?.settings?.muteAudio; } catch (e) { return false; }
  },

  isMobile() {
    try { return this.sdk?.user?.systemInfo?.device?.type === 'mobile'; } catch (e) { return false; }
  },

  loadingStart() { try { this.sdk?.game.loadingStart(); } catch (e) { /* ignore */ } },
  loadingStop() { try { this.sdk?.game.loadingStop(); } catch (e) { /* ignore */ } },

  gameplayStart() {
    if (this.playing || this.adPlaying) return;
    this.playing = true;
    try { this.sdk?.game.gameplayStart(); } catch (e) { /* ignore */ }
  },
  gameplayStop() {
    if (!this.playing) return;
    this.playing = false;
    try { this.sdk?.game.gameplayStop(); } catch (e) { /* ignore */ }
  },
  happytime() { try { this.sdk?.game.happytime(); } catch (e) { /* ignore */ } },

  // Midgame ad between days. Resolves when the game may continue.
  midgame() {
    return new Promise((resolve) => {
      if (!this.sdk || Date.now() - this.lastMidgame < 180000) return resolve(false);
      let done = false;
      const finish = (shown) => {
        if (done) return;
        done = true;
        this.adPlaying = false;
        this.onPauseForAd?.(false);
        resolve(shown);
      };
      try {
        this.sdk.ad.requestAd('midgame', {
          adStarted: () => { this.adPlaying = true; this.lastMidgame = Date.now(); this.onPauseForAd?.(true); },
          adFinished: () => finish(true),
          adError: () => finish(false),
        });
        setTimeout(() => { if (!this.adPlaying) finish(false); }, 6000);
      } catch (e) { finish(false); }
    });
  },

  // Rewarded ad. Resolves true only if the reward should be granted.
  rewarded() {
    return new Promise((resolve) => {
      if (!this.sdk) return resolve(false);
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        this.adPlaying = false;
        this.onPauseForAd?.(false);
        resolve(ok);
      };
      try {
        this.sdk.ad.requestAd('rewarded', {
          adStarted: () => { this.adPlaying = true; this.onPauseForAd?.(true); },
          adFinished: () => finish(true),
          adError: () => finish(false),
        });
      } catch (e) { finish(false); }
    });
  },

  async hasAdblock() {
    try { return !!(await this.sdk?.ad.hasAdblock()); } catch (e) { return false; }
  },

  // ---------------------------------------------------------------- saves
  load() {
    let raw = null;
    try { raw = this.sdk?.data?.getItem(SAVE_KEY); } catch (e) { raw = null; }
    if (!raw) { try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { raw = null; } }
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  },
  save(obj) {
    const raw = JSON.stringify(obj);
    try { this.sdk?.data?.setItem(SAVE_KEY, raw); } catch (e) { /* ignore */ }
    if (!this.sdk) { try { localStorage.setItem(SAVE_KEY, raw); } catch (e) { /* ignore */ } }
  },
  wipe() {
    try { this.sdk?.data?.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  },
};
