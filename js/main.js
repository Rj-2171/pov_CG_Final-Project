// main.js — game setup and loop. Everything is reachable from window.POV.game
// so other modules (scoring, power-ups, sounds, split screen) can hook in.
//
// Game states:  'menu' -> 'playing' <-> 'paused' -> 'won' -> 'menu'
//               (after the last level the game stays 'playing' inside the Trophy Room, game.trophy = true,
//                until someone walks out of its door: then 'won')
// Game modes:   'single'  one player
//               'local2'  two players, split screen, one keyboard
//               'online'  two computers: each shows its own full-screen view and sends its
//                         pose and events to the other (see net.js). The two copies of the
//                         game build identical rooms from the same level seeds.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const { V3 } = POV;
  const { clamp } = POV.util;

  const params = new URLSearchParams(window.location.search);
  const DEBUG = params.has('debug');
  const COLORS = [[0.2, 0.55, 1.0], [1.0, 0.55, 0.2]];
  const NET_RATE = 1 / 15; // pose updates per second to the other computer

  const game = {
    canvas: null,
    gl: null,
    renderer: null,
    state: 'menu',
    mode: 'single',
    localSlot: 0,       // online: which player (0 or 1) is on this computer
    levelIndex: 0,
    roomIndex: 0,
    roomDef: null,
    levelCollected: 0,
    levelTotal: 0,
    level: null,
    room: null,
    puzzles: [],
    fakes: [],          // decoy clusters in the current room (fakes.js)
    players: [],
    collected: 0,
    nextSlot: 0,
    time: 0,            // seconds since page load (animation clock)
    levelTime: 0,       // seconds spent in the current level
    totalTime: 0,
    lastT: 0,
    debug: DEBUG,
    hadLock: false,
    nextTimer: null,    // { t, level }: next level starts when t reaches 0
    winTimer: 0,
    netTimer: 0,
    trophy: false,      // true while in the Trophy Room (extra credit, trophy.js)
    skipArmed: 0,       // seconds left to confirm "give up on this room" (X pressed once)

    init() {
      this.canvas = document.getElementById('gl');
      try {
        this.gl = POV.GL.init(this.canvas);
        this.renderer = new POV.Renderer(this.gl);
        POV.Particles.init(this.gl);
      } catch (e) {
        POV.Screens.showError(e.message);
        throw e;
      }
      POV.Input.init(this.canvas);
      POV.HUD.init();
      POV.Audio.bind();
      POV.Particles.bind();
      POV.Scoring.bind();
      POV.Powerups.bind();
      this.bindEvents();
      POV.Screens.init(this);

      // Behind the menu: a slowly turning view of level 1 (or ?level=N).
      this.setupPlayers('single', 0);
      POV.Scoring.reset(1);
      POV.Powerups.reset();
      const start = parseInt(params.get('level') || '1', 10) - 1;
      this.loadLevel(clamp(start, 0, POV.LEVELS.length - 1));
      // ?trophy=N jumps straight into the Trophy Room with N objects collected (for screenshots/demos)
      if (params.has('trophy')) {
        this.start({ mode: params.get('mode') === 'local2' ? 'local2' : 'single', level: 0 });
        POV.Trophy.debugFill(parseInt(params.get('trophy'), 10) || 0, this);
        this.enterTrophyRoom();
      }
      requestAnimationFrame((t) => this.loop(t));
    },

    // ---- players / modes ------------------------------------------------------------

    addPlayer(opts) {
      const p = new POV.Player({ id: this.players.length, ...opts });
      this.players.push(p);
      if (this.room) p.respawn(this.roomDef.spawn, this.room);
      return p;
    },

    setupPlayers(mode, slot) {
      this.players = [];
      const C = POV.CONTROLS;
      if (mode === 'local2') {
        this.addPlayer({ name: 'Player 1', color: COLORS[0], controls: C.p1, useMouse: true });
        this.addPlayer({ name: 'Player 2', color: COLORS[1], controls: C.p2, useMouse: false });
      } else if (mode === 'online') {
        for (let i = 0; i < 2; i++) {
          this.addPlayer({ name: `Player ${i + 1}`, color: COLORS[i], controls: C.p1, useMouse: i === slot, local: i === slot });
        }
      } else {
        this.addPlayer({ name: 'Player 1', color: COLORS[0], controls: C.p1, useMouse: true });
      }
    },

    get localPlayers() {
      return this.players.filter((p) => p.local);
    },

    // Begin a game from the menu. opts: { mode, level, slot }
    start({ mode, level = 0, slot = 0 }) {
      this.mode = mode;
      this.localSlot = slot;
      this.setupPlayers(mode, slot);
      POV.Scoring.reset(this.players.length);
      POV.Powerups.reset();
      POV.Particles.clear();
      this.trophy = false;
      this.skipArmed = 0;
      POV.Trophy.reset();
      this.totalTime = 0;
      this.nextTimer = null;
      this.winTimer = 0;
      POV.HUD.buildViews(this);
      POV.HUD.show(true);
      this.state = 'playing';
      this.loadLevel(level);
      POV.Screens.show(null);
      POV.Audio.init();
      this.requestLock();
    },

    requestLock() {
      try {
        const r = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
        if (r && r.catch) r.catch(() => {});
      } catch (e) { /* the lock hint tells the player to click the game */ }
    },

    releaseLock() {
      if (document.exitPointerLock) document.exitPointerLock();
    },

    pause() {
      if (this.state !== 'playing' || this.mode === 'online') return; // an online game can't stop for the other player
      this.state = 'paused';
      this.hadLock = false;
      this.releaseLock();
      document.getElementById('pause-restart').style.display = this.trophy ? 'none' : '';
      document.getElementById('pause-skip').style.display = this.trophy ? 'none' : '';
      POV.Screens.show('pause');
    },

    resume() {
      if (this.state !== 'paused') return;
      this.state = 'playing';
      POV.Screens.hide('pause');
      this.requestLock();
    },

    restartLevel() {
      POV.Scoring.restore();
      POV.Screens.hide();
      this.state = 'playing';
      this.nextTimer = null;
      this.loadLevel(this.levelIndex);
      this.requestLock();
    },

    quitToMenu() {
      POV.Net.close();
      this.releaseLock();
      this.state = 'menu';
      this.mode = 'single';
      this.nextTimer = null;
      this.winTimer = 0;
      this.trophy = false;
      this.skipArmed = 0;
      POV.Trophy.reset();
      this.setupPlayers('single', 0);
      POV.Scoring.reset(1);
      POV.Powerups.reset();
      POV.HUD.views = [];
      POV.HUD.board = null;
      POV.HUD.show(false);
      POV.Particles.clear();
      const sel = document.getElementById('menu-level');
      this.loadLevel(sel ? parseInt(sel.value, 10) || 0 : 0);
      POV.Screens.show('menu');
    },

    // ---- levels / rooms -----------------------------------------------------------------

    // A level is a sequence of rooms; each room hides 2 objects.
    loadLevel(index) {
      POV.Trophy.clearLevel(index); // a restarted level starts with no finds
      this.levelIndex = index;
      this.level = POV.LEVELS[index];
      this.levelCollected = 0;
      this.levelTime = 0;
      this.levelTotal = this.level.rooms.reduce((n, r) => n + r.puzzles.length, 0);
      POV.HUD.buildLevel(this);
      POV.events.emit('levelStart', { level: this.level, index });
      this.loadRoom(0);
      if (this.state !== 'menu') POV.HUD.message(`${this.level.name}: ${this.roomDef.name}`, 3);
    },

    loadRoom(index) {
      this.roomIndex = index;
      this.roomDef = this.level.rooms[index];
      this.room = new POV.Room(this.roomDef);
      this.renderer.setLighting(this.roomDef.lighting);
      const rng = POV.util.mulberry32((this.level.seed || 1) * 31 + index);
      const gen = { ...(this.level.gen || {}), ...(this.roomDef.gen || {}) };
      this.puzzles = this.roomDef.puzzles.map((d, i) => new POV.Puzzle(i, d, this.room, gen, rng));
      this.fakes = POV.Fakes.build(this.room, gen, POV.util.mulberry32((this.level.seed || 1) * 53 + index + 7), this.puzzles, this.roomDef);
      this.collected = 0; // in this room
      this.nextSlot = 0;
      this.players.forEach((p, i) => {
        p.respawn(this.roomDef.spawn, this.room);
        p.pos[0] += i * 1.5; // don't stack players on top of each other
        if (p.net) p.net.pos = p.pos.slice();
      });
      POV.HUD.setRoom(this);
      POV.events.emit('roomStart', { room: this.roomDef, index, level: this.level });
    },

    // Door opened and someone walked through (or the other computer told us).
    advanceRoom(fromNet) {
      if (this.roomIndex + 1 >= this.level.rooms.length) return;
      if (!fromNet && this.mode === 'online') POV.Net.send({ t: 'room', l: this.levelIndex, r: this.roomIndex + 1 });
      this.loadRoom(this.roomIndex + 1);
      POV.HUD.message(this.roomDef.name, 2.5);
    },

    reserveSlot() {
      return this.nextSlot++;
    },

    onCollected(puzzle) {
      this.collected++;
      this.levelCollected++;
      POV.Trophy.record(this.levelIndex, this.roomIndex, puzzle.index, puzzle.foundBy);
      POV.HUD.markCollected(this.roomIndex, puzzle.index);
      POV.HUD.updateCount(this);
      POV.events.emit('collected', {
        puzzle, player: this.players[puzzle.foundBy],
        count: this.levelCollected, total: this.levelTotal,
        roomIndex: this.roomIndex, levelIndex: this.levelIndex,
      });
      const who = this.players[puzzle.foundBy];
      const by = this.players.length > 1 && who ? ` (${who.name})` : '';
      if (!this.roomSettled()) {
        POV.HUD.message(`Found: ${puzzle.name}!${by}`);
        return;
      }
      this.finishRoom(`Found: ${puzzle.name}!${by}`);
    },

    // Every object in this room is either collected or given up on.
    roomSettled() {
      const S = POV.Puzzle.STATE;
      return this.puzzles.every((p) => p.state === S.COLLECTED || p.state === S.GONE);
    },

    // Room finished: open the door, or end the level / game.
    finishRoom(prefix) {
      POV.events.emit('roomComplete', { room: this.roomDef, index: this.roomIndex });
      if (this.roomIndex + 1 < this.level.rooms.length) {
        this.room.openDoor();
        POV.HUD.message(`${prefix} Room clear: the door is open.`, 3.5);
        return;
      }
      POV.events.emit('levelComplete', { level: this.level, index: this.levelIndex });
      const next = this.levelIndex + 1;
      if (next < POV.LEVELS.length) {
        this.nextTimer = { t: 7, level: next };
        POV.Screens.showLevelComplete(this, true, 7);
      } else {
        this.winTimer = 2.5;
        POV.HUD.message(`${prefix} That was the last one! The Trophy Room is opening\u2026`, 3);
      }
    },

    // "Give up on this room" (X twice, or the pause menu): the objects not yet found are forfeited.
    // They score nothing and show up as shadows in the Trophy Room. The door opens.
    requestSkip() {
      if (this.trophy || this.state !== 'playing') return;
      if (this.skipArmed > 0) { this.skipRoom(false); return; }
      if (!this.puzzles.some((p) => p.state === POV.Puzzle.STATE.SCATTERED)) return;
      this.skipArmed = 3;
      POV.HUD.message('Give up on this room? Press X again within 3 seconds. The objects you have not found become shadows in the Trophy Room.', 3);
    },

    skipRoom(fromNet) {
      if (this.trophy || this.state === 'menu' || this.state === 'won') return;
      const left = this.puzzles.filter((p) => p.state === POV.Puzzle.STATE.SCATTERED);
      if (!left.length) return;
      this.skipArmed = 0;
      if (!fromNet && this.mode === 'online') POV.Net.send({ t: 'skip', l: this.levelIndex, r: this.roomIndex });
      for (const p of left) {
        p.forfeit();
        POV.HUD.markMissed(this.roomIndex, p.index);
      }
      POV.events.emit('roomSkipped', { room: this.roomDef, index: this.roomIndex });
      if (this.roomSettled()) this.finishRoom('Skipped.');
      else POV.HUD.message('Skipped. The last snap is still finishing\u2026');
    },

    // ---- Trophy Room (extra credit) ----------------------------------------------------

    enterTrophyRoom() {
      this.trophy = true;
      this.nextTimer = null;
      this.winTimer = 0;
      this.skipArmed = 0;
      POV.Screens.hide();
      POV.Trophy.enter(this);
    },

    nextLevelNow() {
      if (!this.nextTimer) return;
      const next = this.nextTimer.level;
      this.nextTimer = null;
      POV.Screens.hide('level');
      this.loadLevel(next);
    },

    finishGame() {
      this.state = 'won';
      POV.Trophy.finish();
      this.releaseLock();
      POV.events.emit('gameWon', {});
      POV.Screens.showWin(this);
      if (this.mode === 'online') POV.Net.send({ t: 'st', ...this.statePacket() });
    },

    // ---- snapping (single point where offline and online differ) ---------------------

    // A player lined up a puzzle and pressed snap. Offline: merge now. Online: the host
    // decides who got there first, so both computers agree on the winner.
    requestSnap(puzzle, pi) {
      const net = POV.Net;
      if (this.mode !== 'online' || !net.open) { puzzle.startMerge(pi, this); return; }
      const msg = { l: this.levelIndex, r: this.roomIndex, k: puzzle.index, p: pi };
      if (net.role === 'host') {
        puzzle.startMerge(pi, this);
        net.send({ t: 'snap', ...msg });
      } else {
        if (puzzle.claimUntil > this.time) return;
        puzzle.claimUntil = this.time + 1; // wait for the host's answer
        net.send({ t: 'claim', ...msg });
      }
    },

    driftRate(pi) {
      return POV.Powerups.driftRate(pi);
    },

    // ---- network glue ---------------------------------------------------------------------

    puzzleFor(m) {
      return m.l === this.levelIndex && m.r === this.roomIndex ? this.puzzles[m.k] : null;
    },

    statePacket() {
      const me = this.players[this.localSlot];
      return {
        l: this.levelIndex, r: this.roomIndex, tr: this.trophy ? 1 : 0, ...me.poseForNet(),
        s: POV.Scoring.exportState(me.id), ho: POV.Powerups.held[me.id], w: this.state === 'won' ? 1 : 0,
      };
    },

    sendState(reliable) {
      if (this.mode !== 'online' || !POV.Net.open) return;
      POV.Net.send({ t: 'st', ...this.statePacket() }, !reliable);
    },

    bindEvents() {
      const on = POV.events.on;
      on('pointerLock', ({ locked }) => {
        if (locked) { this.hadLock = true; return; }
        if (this.hadLock) {
          this.hadLock = false;
          if (this.state === 'playing') this.pause();
        }
      });

      // messages from the other computer
      on('net:st', (m) => {
        if (this.mode !== 'online') return;
        const rp = this.players.find((p) => !p.local);
        if (!rp) return;
        const sameRoom = this.trophy ? !!m.tr : !m.tr && m.l === this.levelIndex && m.r === this.roomIndex;
        if (sameRoom) rp.setNetPose(m);
        POV.Scoring.importState(rp.id, m.s);
        POV.Powerups.held[rp.id] = m.ho || null;
      });
      on('net:claim', (m) => {
        if (POV.Net.role !== 'host') return;
        const pz = this.puzzleFor(m);
        if (!pz || pz.state !== POV.Puzzle.STATE.SCATTERED) return; // someone else was first
        pz.startMerge(m.p, this);
        POV.Net.send({ t: 'snap', l: m.l, r: m.r, k: m.k, p: m.p });
      });
      on('net:snap', (m) => {
        const pz = this.puzzleFor(m);
        if (pz && pz.state === POV.Puzzle.STATE.SCATTERED) pz.startMerge(m.p, this);
      });
      on('net:skip', (m) => {
        if (m.l === this.levelIndex && m.r === this.roomIndex) this.skipRoom(true);
      });
      on('net:room', (m) => {
        if (m.l === this.levelIndex && m.r === this.roomIndex + 1) this.advanceRoom(true);
      });
      on('netClosed', () => {
        if (this.state === 'playing' || this.state === 'paused') POV.HUD.message('Your friend disconnected. You can keep playing.', 5);
      });
      for (const e of ['scored', 'focusLost', 'focusGained', 'powerupPickup', 'powerupUse']) {
        on(e, () => this.sendState(true));
      }
    },

    // ---- per frame ---------------------------------------------------------------------------

    // One viewport per local player: full screen, or side-by-side split screen.
    viewports(w, h, n) {
      if (n <= 1) return [{ x: 0, y: 0, w, h }];
      const half = Math.floor(w / 2);
      return [
        { x: 0, y: 0, w: half - 2, h },
        { x: half + 2, y: 0, w: w - half - 2, h },
      ];
    },

    debugKeys() {
      const I = POV.Input;
      const me = this.localPlayers[0];
      if (I.wasPressed('KeyT') && me) {
        // Teleport to the next unsolved viewpoint.
        const p = this.puzzles.find((q) => q.state === POV.Puzzle.STATE.SCATTERED);
        if (p) me.placeAtEye(p.eye, p.target, this.room);
      }
      if (I.wasPressed('KeyN') && this.mode !== 'online') {
        if (this.roomIndex + 1 < this.level.rooms.length) this.loadRoom(this.roomIndex + 1);
        else if (this.levelIndex + 1 < POV.LEVELS.length) this.loadLevel(this.levelIndex + 1);
      }
    },

    loop(tMs) {
      const t = tMs / 1000;
      const dt = Math.min(0.05, this.lastT ? t - this.lastT : 0.016);
      this.lastT = t;
      this.time += dt;
      const I = POV.Input;

      if (I.wasPressed('KeyM')) POV.Audio.toggleMute();
      if (I.wasPressed('KeyP')) {
        if (this.state === 'paused') this.resume();
        else if (this.state === 'playing') this.pause();
      }

      // The level-complete card can be skipped with Enter (the mouse is captured while playing).
      if (this.nextTimer && I.wasPressed('Enter')) this.nextLevelNow();
      // Trophy Room: Enter leaves for the results screen. X (twice) gives up on the current room.
      if (this.trophy && this.state === 'playing' && I.wasPressed('Enter')) this.finishGame();
      if (I.wasPressed('KeyX')) this.requestSkip();
      if (this.skipArmed > 0) this.skipArmed = Math.max(0, this.skipArmed - dt);

      const st = this.state;
      // 'paused' freezes everything except in online games, where the world keeps going.
      const live = st === 'playing' || (st === 'paused' && this.mode === 'online');
      const sim = live || st === 'won'; // after the last object, effects keep playing

      if (st === 'menu') {
        const p = this.players[0];
        p.yaw += dt * 0.18;
        p.pos[1] = this.room.topAt(p.pos[0], p.pos[2]);
      }

      if (live) this.stepPlayers(dt);
      this.room.update(sim ? dt : 0);

      const { w, h } = this.renderer.resize(this.canvas);
      const locals = this.localPlayers;
      const vps = this.viewports(w, h, locals.length);
      const cams = locals.map((p, i) => p.camera(vps[i].w / vps[i].h, this.room));

      if (sim) this.stepWorld(dt, cams, locals, live);
      this.draw(w, h, vps, cams, locals);

      if (st !== 'menu') POV.HUD.update(sim ? dt : 0, this);
      POV.HUD.el.lock.style.display =
        live && !POV.Input.locked && locals.some((p) => p.useMouse) ? 'block' : 'none';
      POV.Input.endFrame();
      requestAnimationFrame((tt) => this.loop(tt));
    },

    stepPlayers(dt) {
      if (this.debug) this.debugKeys();
      for (const p of this.players) {
        if (p.local) p.update(dt, POV.Input, this.room);
        else p.updateRemote(dt);
      }
      if (this.localPlayers.some((p) => this.room.atDoor(p.pos))) {
        if (this.trophy) this.finishGame(); // out of the Trophy Room: results
        else this.advanceRoom(false);
      }
    },

    stepWorld(dt, cams, locals, live) {
      if (live && !this.trophy) {
        this.levelTime += dt;
        this.totalTime += dt;
      }
      for (const pz of this.puzzles) pz.update(dt, cams, this);

      if (live) {
        // what each local player asked for this frame
        for (const p of locals) {
          if (!this.trophy) {
            if (p.act.snap) POV.Scoring.trySnap(p.id, this);
            if (p.act.hint) POV.Scoring.useHint(p.id, this);
            if (p.act.use) POV.Powerups.use(p.id, this);
          }
          p.act.snap = p.act.hint = p.act.use = false;
        }
        POV.Scoring.update(dt, this);
        POV.Powerups.update(dt, this);
        POV.Trophy.update(dt, this);

        // "getting close" ping for each local player
        for (const p of locals) {
          let best = 0;
          for (const pz of this.puzzles) if (pz.state === POV.Puzzle.STATE.SCATTERED) best = Math.max(best, pz.glowV[p.id]);
          POV.Audio.proximity(p.id, best, dt);
        }

        if (this.mode === 'online') {
          this.netTimer += dt;
          if (this.netTimer >= NET_RATE) { this.netTimer = 0; this.sendState(false); }
        }
      }
      POV.Particles.update(dt);

      // level / game flow timers
      if (this.nextTimer) {
        this.nextTimer.t -= dt;
        POV.Screens.updateLevelCountdown(this.nextTimer.t);
        if (this.nextTimer.t <= 0) this.nextLevelNow();
      }
      if (this.winTimer > 0) {
        this.winTimer -= dt;
        if (this.winTimer <= 0) this.enterTrophyRoom();
      }
    },

    draw(w, h, vps, cams, locals) {
      const r = this.renderer;
      const PU = POV.Powerups;
      r.beginFrame(w, h);
      vps.forEach((vp, i) => {
        const me = locals[i];
        const fx = PU.fx[me.id];
        vp.clear = fx.xray > 0 ? [0.08, 0.05, 0.16] : null;
        r.beginView(vp, cams[i]);
        this.room.draw(r, { fade: fx.xray > 0 ? 0.18 : 1 });
        PU.drawOpaque(r, this.time);
        POV.Trophy.draw(r, this.time, this);
        for (const pz of this.puzzles) pz.drawOpaque(r, this.time, me.id, fx);
        for (const pl of this.players) {
          if (pl !== me || pl.mode === 'third') pl.draw(r);
        }
        PU.drawTransparent(r, this.time);
        for (const pz of this.puzzles) pz.drawTransparent(r, me.id, fx, this.time);
        POV.Fakes.draw(r, this.fakes, this.time, fx.xray > 0);
        POV.Particles.draw(r, cams[i], vp);
      });
    },
  };

  POV.game = game;
  window.addEventListener('load', () => game.init());
})();
