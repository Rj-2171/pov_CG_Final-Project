// audio.js — Component 6: sound effects, synthesized with the Web Audio API
// (no audio files, so the game still runs by just opening index.html).
//
// Distinct sounds for: getting close, snapping, bouncing / collecting, power-up
// pickup, each of the 5 power-up uses, being scrambled, a failed snap, losing
// focus, gaining focus, hint, finishing a level, winning.
// M mutes / unmutes. The AudioContext is created on the first click or key press
// (browsers require a user gesture before they let a page make sound).
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const lerp = POV.util.lerp;

  const Audio = {
    ctx: null,
    master: null,
    noiseBuf: null,
    muted: false,
    prox: [{ t: 0 }, { t: 0 }], // per-player "getting close" tick timers

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const n = this.ctx.sampleRate * 1.5;
      this.noiseBuf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    },

    toggleMute() {
      this.muted = !this.muted;
      if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
      if (POV.HUD) POV.HUD.message(this.muted ? 'Sound off (M)' : 'Sound on (M)', 1.2);
    },

    out(node, pan) {
      const c = this.ctx;
      if (pan && c.createStereoPanner) {
        const p = c.createStereoPanner();
        p.pan.value = pan;
        node.connect(p);
        p.connect(this.master);
      } else {
        node.connect(this.master);
      }
    },

    // One oscillator note with an attack/decay envelope and an optional pitch glide.
    tone({ f = 440, to = null, dur = 0.2, type = 'sine', vol = 0.2, delay = 0, pan = 0, attack = 0.005 }) {
      const c = this.ctx;
      if (!c || this.muted) return;
      const t0 = c.currentTime + delay;
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f, t0);
      if (to) o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      this.out(g, pan);
      o.start(t0);
      o.stop(t0 + dur + 0.05);
    },

    // Filtered noise burst (whooshes, booms, sparkle).
    noise({ dur = 0.3, vol = 0.2, from = 1000, to = null, q = 1, type = 'bandpass', delay = 0, pan = 0 }) {
      const c = this.ctx;
      if (!c || this.muted) return;
      const t0 = c.currentTime + delay;
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      const fl = c.createBiquadFilter();
      fl.type = type;
      fl.Q.value = q;
      fl.frequency.setValueAtTime(from, t0);
      if (to) fl.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(fl);
      fl.connect(g);
      this.out(g, pan);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
    },

    arp(freqs, o = {}) {
      freqs.forEach((f, i) => this.tone({ f, dur: o.dur || 0.28, type: o.type || 'triangle', vol: o.vol || 0.16, delay: i * (o.step || 0.08) }));
    },

    // "Getting close": a ping whose rate and pitch rise as the alignment improves.
    proximity(pi, glow, dt) {
      const s = this.prox[pi] || (this.prox[pi] = { t: 0 });
      if (!this.ctx || glow < 0.05) { s.t = 0; return; }
      s.t -= dt;
      if (s.t > 0) return;
      const g = Math.min(1, glow);
      this.tone({ f: lerp(330, 1300, g), dur: 0.08, type: 'sine', vol: 0.05 + 0.13 * g, pan: pi === 0 ? -0.35 : 0.35 });
      if (g > 0.85) this.tone({ f: lerp(330, 1300, g) * 1.5, dur: 0.08, type: 'sine', vol: 0.06, pan: pi === 0 ? -0.35 : 0.35 });
      s.t = lerp(0.8, 0.09, g * g);
    },

    sounds: {
      ui() { Audio.tone({ f: 600, to: 900, dur: 0.08, type: 'triangle', vol: 0.12 }); },
      whiff() { Audio.tone({ f: 220, to: 160, dur: 0.1, type: 'sine', vol: 0.06 }); },
      snap() {
        [880, 1175, 1568].forEach((f, i) => Audio.tone({ f, dur: 0.4, type: 'triangle', vol: 0.17, delay: i * 0.06 }));
        Audio.noise({ dur: 0.35, vol: 0.07, from: 7000, to: 3000, q: 0.7 });
      },
      merged() { Audio.tone({ f: 180, to: 700, dur: 0.35, type: 'sine', vol: 0.14 }); },
      bounce(speed = 3) {
        const v = Math.min(0.4, 0.08 + speed * 0.04);
        Audio.tone({ f: 130, to: 45, dur: 0.2, type: 'sine', vol: v });
        Audio.noise({ dur: 0.1, vol: v * 0.5, from: 500, to: 150, type: 'lowpass' });
      },
      collect() { Audio.arp([523, 659, 784, 1047], { step: 0.09, dur: 0.35, vol: 0.15 }); },
      pickup() {
        Audio.tone({ f: 520, to: 1040, dur: 0.12, type: 'square', vol: 0.08 });
        Audio.tone({ f: 780, to: 1560, dur: 0.15, type: 'square', vol: 0.07, delay: 0.08 });
      },
      // one sound per power-up
      use_silhouette() {
        Audio.tone({ f: 700, to: 1400, dur: 0.6, type: 'sine', vol: 0.15 });
        Audio.tone({ f: 1050, dur: 0.5, type: 'sine', vol: 0.08, delay: 0.15 });
      },
      use_slow() {
        Audio.tone({ f: 520, to: 90, dur: 0.9, type: 'sawtooth', vol: 0.08 });
        Audio.noise({ dur: 0.9, vol: 0.12, from: 2500, to: 200, type: 'lowpass' });
      },
      use_xray() {
        Audio.tone({ f: 180, dur: 1.0, type: 'square', vol: 0.05 });
        Audio.tone({ f: 188, dur: 1.0, type: 'square', vol: 0.05 });
        Audio.tone({ f: 90, to: 900, dur: 0.7, type: 'sine', vol: 0.12 });
      },
      use_scramble() { Audio.noise({ dur: 0.4, vol: 0.28, from: 400, to: 3500, q: 2 }); },
      use_focus() { Audio.arp([440, 554, 659, 880], { step: 0.07, dur: 0.5, type: 'sine', vol: 0.15 }); },
      explode() {
        Audio.noise({ dur: 0.7, vol: 0.4, from: 1800, to: 90, type: 'lowpass' });
        Audio.tone({ f: 90, to: 30, dur: 0.5, type: 'sine', vol: 0.3 });
      },
      scrambled() {
        for (let i = 0; i < 9; i++) {
          Audio.tone({ f: 200 + Math.random() * 1000, dur: 0.06, type: 'square', vol: 0.09, delay: i * 0.05 });
        }
        Audio.noise({ dur: 0.5, vol: 0.2, from: 3000, to: 300, q: 3 });
      },
      fail() {
        Audio.tone({ f: 165, to: 110, dur: 0.32, type: 'square', vol: 0.14 });
        Audio.tone({ f: 155, to: 100, dur: 0.32, type: 'square', vol: 0.14 });
      },
      focusLost() {
        Audio.tone({ f: 330, to: 70, dur: 0.9, type: 'sawtooth', vol: 0.16 });
        Audio.tone({ f: 60, dur: 0.6, type: 'sine', vol: 0.3 });
      },
      focusGain() {
        Audio.tone({ f: 523, to: 1046, dur: 0.3, type: 'triangle', vol: 0.15 });
        Audio.tone({ f: 784, to: 1568, dur: 0.35, type: 'triangle', vol: 0.12, delay: 0.1 });
      },
      hint() {
        Audio.tone({ f: 1200, dur: 0.14, type: 'sine', vol: 0.12 });
        Audio.tone({ f: 900, dur: 0.2, type: 'sine', vol: 0.1, delay: 0.16 });
      },
      level() { Audio.arp([523, 659, 784, 1047, 784, 1047, 1319], { step: 0.11, dur: 0.4, type: 'square', vol: 0.09 }); },
      win() {
        Audio.arp([523, 659, 784, 1047, 1319, 1568, 2093], { step: 0.12, dur: 0.6, type: 'triangle', vol: 0.15 });
        [523, 784, 1047].forEach((f) => Audio.tone({ f, dur: 1.4, type: 'sine', vol: 0.1, delay: 0.9 }));
      },
    },

    play(name, arg) {
      if (!this.ctx || this.muted) return;
      const fn = this.sounds[name];
      if (fn) fn(arg);
    },

    // Wire the sounds to game events.
    bind() {
      const on = POV.events.on;
      const loc = (p) => !p || p.local !== false;
      on('snap', () => Audio.play('snap'));
      on('merged', () => Audio.play('merged'));
      on('bounce', ({ speed }) => Audio.play('bounce', speed));
      on('collected', () => Audio.play('collect'));
      on('powerupPickup', ({ player }) => { if (loc(player)) Audio.play('pickup'); });
      on('powerupUse', ({ player, type }) => { if (loc(player)) Audio.play('use_' + type); });
      on('explode', () => Audio.play('explode'));
      on('scrambled', ({ player }) => { if (loc(player)) Audio.play('scrambled'); });
      on('snapFailed', ({ player }) => { if (loc(player)) Audio.play('fail'); });
      on('snapMissed', ({ player }) => { if (loc(player)) Audio.play('whiff'); });
      on('focusLost', ({ player }) => { if (loc(player)) Audio.play('focusLost'); });
      on('focusGained', ({ player }) => { if (loc(player)) Audio.play('focusGain'); });
      on('hint', ({ player }) => { if (loc(player)) Audio.play('hint'); });
      on('levelComplete', () => Audio.play('level'));
      on('gameWon', () => Audio.play('win'));
      on('trophyStart', () => Audio.play('level'));
      on('trophyReveal', ({ have }) => Audio.play(have ? 'collect' : 'whiff'));
      const wake = () => Audio.init();
      window.addEventListener('pointerdown', wake);
      window.addEventListener('keydown', wake);
    },
  };

  POV.Audio = Audio;
})();
