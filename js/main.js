// main.js — game setup and loop. Everything is reachable from window.POV.game
// so other modules (scoring, power-ups, sounds, split screen) can hook in.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const params = new URLSearchParams(window.location.search);
  const DEBUG = params.has('debug');

  const game = {
    canvas: null,
    gl: null,
    renderer: null,
    levelIndex: 0,
    roomIndex: 0,
    roomDef: null,
    levelCollected: 0,
    levelTotal: 0,
    level: null,
    room: null,
    puzzles: [],
    players: [],
    collected: 0,
    nextSlot: 0,
    time: 0,
    lastT: 0,
    debug: DEBUG,

    init() {
      this.canvas = document.getElementById('gl');
      try {
        this.gl = POV.GL.init(this.canvas);
        this.renderer = new POV.Renderer(this.gl);
      } catch (e) {
        document.getElementById('prompt').innerHTML = `<div class="card"><h2>Error</h2><p>${e.message}</p></div>`;
        throw e;
      }
      POV.Input.init(this.canvas);
      POV.HUD.init();
      this.addPlayer({ name: 'Player 1', color: [0.2, 0.55, 1.0], controls: POV.CONTROLS.p1, useMouse: true });
      const start = parseInt(params.get('level') || '1', 10) - 1;
      this.loadLevel(Math.max(0, Math.min(POV.LEVELS.length - 1, start)));
      requestAnimationFrame((t) => this.loop(t));
    },

    // Part 5 can call POV.game.addPlayer({...controls: POV.CONTROLS.p2, useMouse:false})
    addPlayer(opts) {
      const p = new POV.Player({ id: this.players.length, ...opts });
      this.players.push(p);
      if (this.room) p.respawn(this.roomDef.spawn, this.room);
      return p;
    },

    // A level is a sequence of rooms; each room hides 2 objects.
    loadLevel(index) {
      this.levelIndex = index;
      this.level = POV.LEVELS[index];
      this.levelCollected = 0;
      this.levelTotal = this.level.rooms.reduce((n, r) => n + r.puzzles.length, 0);
      POV.HUD.buildLevel(this);
      POV.events.emit('levelStart', { level: this.level, index });
      this.loadRoom(0);
      POV.HUD.message(`${this.level.name}: ${this.roomDef.name}`, 3);
    },

    loadRoom(index) {
      this.roomIndex = index;
      this.roomDef = this.level.rooms[index];
      this.room = new POV.Room(this.roomDef);
      this.renderer.setLighting(this.roomDef.lighting);
      const rng = POV.util.mulberry32((this.level.seed || 1) * 31 + index);
      const gen = { ...(this.level.gen || {}), ...(this.roomDef.gen || {}) };
      this.puzzles = this.roomDef.puzzles.map((d, i) => new POV.Puzzle(i, d, this.room, gen, rng));
      this.collected = 0; // in this room
      this.nextSlot = 0;
      this.players.forEach((p, i) => {
        p.respawn(this.roomDef.spawn, this.room);
        p.pos[0] += i * 1.5; // don't stack players on top of each other
      });
      POV.HUD.setRoom(this);
      POV.events.emit('roomStart', { room: this.roomDef, index, level: this.level });
    },

    reserveSlot() {
      return this.nextSlot++;
    },

    onCollected(puzzle) {
      this.collected++;
      this.levelCollected++;
      POV.HUD.markCollected(this.roomIndex, puzzle.index);
      POV.HUD.updateCount(this);
      POV.events.emit('collected', {
        puzzle, player: this.players[puzzle.foundBy],
        count: this.levelCollected, total: this.levelTotal,
        roomIndex: this.roomIndex, levelIndex: this.levelIndex,
      });
      if (this.collected < this.puzzles.length) {
        POV.HUD.message(`Found: ${puzzle.name}!`);
        return;
      }
      POV.events.emit('roomComplete', { room: this.roomDef, index: this.roomIndex });
      if (this.roomIndex + 1 < this.level.rooms.length) {
        this.room.openDoor();
        POV.HUD.message(`Found: ${puzzle.name}! Room clear: the door is open.`, 3.5);
        return;
      }
      POV.events.emit('levelComplete', { level: this.level, index: this.levelIndex });
      const next = this.levelIndex + 1;
      if (next < POV.LEVELS.length) {
        POV.HUD.message(`${this.level.name} complete! Next level in 4 s…`, 4);
        setTimeout(() => this.loadLevel(next), 4000);
      } else {
        POV.HUD.message('All objects found. You win!', 6);
      }
    },

    // One viewport per player: full screen, or side-by-side split screen.
    viewports(w, h) {
      const n = this.players.length;
      if (n <= 1) return [{ x: 0, y: 0, w, h }];
      const half = Math.floor(w / 2);
      return [
        { x: 0, y: 0, w: half - 2, h },
        { x: half + 2, y: 0, w: w - half - 2, h },
      ];
    },

    debugKeys() {
      const I = POV.Input;
      if (I.wasPressed('KeyT')) {
        // Teleport player 1 to the next unsolved viewpoint.
        const p = this.puzzles.find((q) => q.state === POV.Puzzle.STATE.SCATTERED);
        if (p) this.players[0].placeAtEye(p.eye, p.target, this.room);
      }
      if (I.wasPressed('KeyN')) {
        if (this.roomIndex + 1 < this.level.rooms.length) this.loadRoom(this.roomIndex + 1);
        else if (this.levelIndex + 1 < POV.LEVELS.length) this.loadLevel(this.levelIndex + 1);
      }
    },

    loop(tMs) {
      const t = tMs / 1000;
      const dt = Math.min(0.05, this.lastT ? t - this.lastT : 0.016);
      this.lastT = t;
      this.time += dt;

      if (this.debug) this.debugKeys();
      for (const p of this.players) p.update(dt, POV.Input, this.room);
      this.room.update(dt);
      if (this.players.some((p) => this.room.atDoor(p.pos))) {
        this.loadRoom(this.roomIndex + 1);
        POV.HUD.message(this.roomDef.name, 2.5);
      }

      const { w, h } = this.renderer.resize(this.canvas);
      const vps = this.viewports(w, h);
      const cams = this.players.map((p, i) => p.camera(vps[i].w / vps[i].h, this.room));

      for (const pz of this.puzzles) pz.update(dt, cams, this);

      const r = this.renderer;
      r.beginFrame(w, h);
      vps.forEach((vp, i) => {
        r.beginView(vp, cams[i]);
        this.room.draw(r);
        for (const pz of this.puzzles) pz.drawOpaque(r, this.time);
        this.players.forEach((pl, j) => {
          if (j !== i || pl.mode === 'third') pl.draw(r);
        });
        for (const pz of this.puzzles) pz.drawTransparent(r);
      });

      POV.HUD.update(dt, this);
      POV.Input.endFrame();
      requestAnimationFrame((tt) => this.loop(tt));
    },
  };

  POV.game = game;
  window.addEventListener('load', () => game.init());
})();
