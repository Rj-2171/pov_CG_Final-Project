// scoring.js — Component 4: score, focus (lives), hints and stun.
//
// SCORE      Each object found is worth  (100 + time bonus - hint penalty) * level multiplier.
//            Time bonus: 150 points, minus 1.25 for every second since you last scored
//            (or since the room started). Each hint you used since your last find costs 40.
//            Never less than 30 points. Level multiplier: 1.0 / 1.25 / 1.5.
// FOCUS      A meter from 0 to 3 that acts as your lives. It drains slowly over time
//            (faster on later levels). A snap attempt that is close but wrong costs 1 focus.
//            Every 400 points gives +1 focus. At 0 you are "dazed": 5 s of slow movement
//            and no snapping, then focus comes back at 1.
// HINT       The hint key lights a beam over the nearest hidden viewpoint for 6 s.
//            It has a 12 s cooldown and counts against your next find.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const C = {
    FOCUS_MAX: 3,
    FAIL_COST: 1,
    FOCUS_EVERY: 400,       // extra focus every N points
    DRAIN: [0.015, 0.02, 0.025], // focus lost per second, per level
    BASE: 100,
    TIME_MAX: 150,
    TIME_RATE: 1.25,
    HINT_PENALTY: 40,
    MIN_POINTS: 30,
    LEVEL_BONUS: 0.25,
    STUN: 5,
    STUN_PENALTY: 25,
    HINT_CD: 12,
    HINT_TIME: 6,
    ATTEMPT_CD: 0.7,
  };

  const fresh = () => ({
    score: 0, found: 0, focus: C.FOCUS_MAX, hints: 0, hintsSince: 0, sinceScore: 0,
    hintCd: 0, attemptCd: 0, stun: 0, nextFocusAt: C.FOCUS_EVERY,
    lvScore: 0, lvFound: 0, lvHints: 0,
  });

  const Scoring = {
    C,
    stats: [],
    saved: null,

    reset(n) {
      this.stats = Array.from({ length: n }, fresh);
      this.saved = null;
    },

    isLocal(pi) {
      const p = POV.game.players[pi];
      return !!p && p.local;
    },

    // New level: remember where we started (for "restart level") and refill focus.
    levelStart() {
      this.stats.forEach((s) => {
        s.focus = C.FOCUS_MAX; s.stun = 0; s.attemptCd = 0; s.hintCd = 0; s.hintsSince = 0; s.sinceScore = 0;
        s.lvScore = s.score; s.lvFound = s.found; s.lvHints = s.hints;
      });
      this.saved = JSON.parse(JSON.stringify(this.stats));
    },

    restore() {
      if (this.saved) this.stats = JSON.parse(JSON.stringify(this.saved));
    },

    roomStart() {
      this.stats.forEach((s) => { s.sinceScore = 0; });
    },

    update(dt, game) {
      const hunting = game.puzzles.some((p) => p.state === POV.Puzzle.STATE.SCATTERED);
      this.stats.forEach((s, pi) => {
        if (!this.isLocal(pi)) return; // the other computer simulates its own player
        s.hintCd = Math.max(0, s.hintCd - dt);
        s.attemptCd = Math.max(0, s.attemptCd - dt);
        if (hunting) s.sinceScore += dt;
        if (s.stun > 0) {
          s.stun = Math.max(0, s.stun - dt);
        } else if (hunting) {
          s.focus -= (C.DRAIN[Math.min(game.levelIndex, C.DRAIN.length - 1)]) * dt;
          if (s.focus <= 0) this.loseFocus(pi);
        }
        game.players[pi].stun = s.stun;
      });
    },

    // ---- events from the game -----------------------------------------------

    awardSnap(pi, game) {
      const s = this.stats[pi];
      const timePts = Math.max(0, Math.round(C.TIME_MAX - C.TIME_RATE * s.sinceScore));
      const base = Math.max(C.MIN_POINTS, C.BASE + timePts - C.HINT_PENALTY * s.hintsSince);
      const pts = Math.round(base * (1 + C.LEVEL_BONUS * game.levelIndex));
      const info = { time: s.sinceScore, hints: s.hintsSince, timePts };
      s.score += pts;
      s.found++;
      s.hintsSince = 0;
      s.sinceScore = 0;
      POV.events.emit('scored', { player: game.players[pi], points: pts, total: s.score, ...info });
      while (s.score >= s.nextFocusAt) {
        s.nextFocusAt += C.FOCUS_EVERY;
        this.gainFocus(pi, 1, 'points');
      }
      return pts;
    },

    gainFocus(pi, amount, reason) {
      const s = this.stats[pi];
      s.focus = Math.min(C.FOCUS_MAX, s.focus + amount);
      POV.events.emit('focusGained', { player: POV.game.players[pi], reason, focus: s.focus });
    },

    refillFocus(pi) {
      const s = this.stats[pi];
      s.focus = C.FOCUS_MAX;
      s.stun = 0;
      POV.events.emit('focusGained', { player: POV.game.players[pi], reason: 'refill', focus: s.focus });
    },

    loseFocus(pi) {
      const s = this.stats[pi];
      s.stun = C.STUN;
      s.focus = 1;
      s.score = Math.max(0, s.score - C.STUN_PENALTY);
      const p = POV.game.players[pi];
      p.shake = 1;
      POV.events.emit('focusLost', { player: p });
    },

    failAttempt(pi, puzzle) {
      const s = this.stats[pi];
      s.attemptCd = C.ATTEMPT_CD;
      s.focus -= C.FAIL_COST;
      const p = POV.game.players[pi];
      p.shake = 0.6;
      POV.events.emit('snapFailed', { player: p, puzzle });
      if (s.focus <= 0) this.loseFocus(pi);
    },

    // The player pressed snap (key or mouse click).
    //   aligned  -> the pieces merge
    //   close    -> "failed snap attempt": costs focus
    //   far away -> nothing happens (clicking at random is free)
    trySnap(pi, game) {
      const s = this.stats[pi];
      const p = game.players[pi];
      if (s.stun > 0) { POV.HUD.playerMessage(pi, 'Dazed! You can\'t snap yet.'); return; }
      if (s.attemptCd > 0) return;
      let best = null, bestErr = Infinity, minErr = Infinity, nearest = null;
      for (const pz of game.puzzles) {
        if (pz.state !== POV.Puzzle.STATE.SCATTERED) continue;
        if (pz.claimUntil > game.time) continue;
        const e = pz.errV[pi];
        if (e < minErr) { minErr = e; nearest = pz; }
        if (e < pz.gen.tolerance && pz.guardV[pi] && e < bestErr) { best = pz; bestErr = e; }
      }
      if (best) {
        s.attemptCd = 0.3;
        game.requestSnap(best, pi);
      } else if (nearest && minErr < nearest.gen.glowRange) {
        this.failAttempt(pi, nearest);
        POV.HUD.playerMessage(pi, 'Not quite! −1 focus', 'bad');
      } else {
        s.attemptCd = 0.25;
        POV.events.emit('snapMissed', { player: p });
        POV.HUD.playerMessage(pi, 'Nothing lines up from here.');
      }
    },

    useHint(pi, game) {
      const s = this.stats[pi];
      const p = game.players[pi];
      if (s.hintCd > 0) { POV.HUD.playerMessage(pi, `Hint ready in ${Math.ceil(s.hintCd)} s`); return; }
      let best = null, bd = Infinity;
      for (const pz of game.puzzles) {
        if (pz.state !== POV.Puzzle.STATE.SCATTERED) continue;
        const d = POV.V3.distance(pz.eye, p.pos);
        if (d < bd) { bd = d; best = pz; }
      }
      if (!best) { POV.HUD.playerMessage(pi, 'Nothing left to find in this room.'); return; }
      s.hintCd = C.HINT_CD;
      s.hints++;
      s.hintsSince++;
      const fx = POV.Powerups.fx[pi];
      fx.beacon = C.HINT_TIME;
      fx.beaconTarget = best.index;
      POV.events.emit('hint', { player: p, puzzle: best });
      POV.HUD.playerMessage(pi, `Hint used: follow the light (−${C.HINT_PENALTY} on your next find)`);
    },

    // ---- network + summaries --------------------------------------------------

    exportState(pi) {
      const s = this.stats[pi];
      return { sc: s.score, fo: +s.focus.toFixed(2), fd: s.found, st: s.stun > 0 ? 1 : 0, hi: s.hints };
    },

    importState(pi, m) {
      const s = this.stats[pi];
      if (!s || !m) return;
      s.score = m.sc; s.focus = m.fo; s.found = m.fd; s.stun = m.st ? 1 : 0; s.hints = m.hi;
    },

    // Per-level summary rows for the "level complete" screen.
    levelSummary(game) {
      return game.players.map((p, i) => {
        const s = this.stats[i];
        return { name: p.name, color: p.color, found: s.found - s.lvFound, gained: s.score - s.lvScore, hints: s.hints - s.lvHints, total: s.score, foundTotal: s.found };
      });
    },

    // Winner for two players: most objects, then highest score.
    winner(game) {
      if (game.players.length < 2) return -1;
      const [a, b] = this.stats;
      if (a.found !== b.found) return a.found > b.found ? 0 : 1;
      if (a.score !== b.score) return a.score > b.score ? 0 : 1;
      return -1; // draw
    },

    bind() {
      const on = POV.events.on;
      on('levelStart', () => Scoring.levelStart());
      on('roomStart', () => Scoring.roomStart());
      on('snap', ({ player }) => {
        // Only the computer that owns the player scores for them (the other one sends it over).
        if (player && player.local) Scoring.awardSnap(player.id, POV.game);
      });
    },
  };

  POV.Scoring = Scoring;
})();
