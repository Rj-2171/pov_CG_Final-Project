// trophy.js — Extra credit: the Trophy Room.
//
// A small room that opens after the last level. Every object in the game has a framed
// spot on the walls: objects you collected stand there solid and colored (with a glow
// in the color of whoever found them); objects you missed (skipped with X) show only as a
// dark shadow outline. The room fills in one object at a time, in game order.
//
// The game records every find with Trophy.record() (main.js onCollected); that table
// survives room and level changes, and is reset when a new game starts or a level restarts.
// Walk through the door (or press Enter) to see the final results.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const { V3, M4 } = POV;
  const { clamp } = POV.util;

  const DEF = {
    name: 'Trophy Room',
    room: { w: 16, d: 13, h: 5.2 },
    spawn: { pos: [0, 0, 5], yaw: 0 },
    door: { x: 0 },
    shelf: null,
    platforms: [],
    ramps: [],
    puzzles: [],
    tint: [1.08, 1.03, 0.93],
  };
  const LEVEL_COLORS = [[0.55, 0.75, 1.0], [0.5, 0.9, 0.75], [0.85, 0.65, 1.0]];
  const GOLD = [1.0, 0.8, 0.3];
  const OBJ_SIZE = 1.15;    // meters, longest side of an object on its plinth
  const REVEAL_START = 0.9; // seconds after entering until the first object appears
  const REVEAL_STEP = 0.32;

  const key = (li, ri, pi) => `${li}:${ri}:${pi}`;
  const easeOutBack = (u) => { const c = 1.7; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };

  const Trophy = {
    found: {},     // 'level:room:puzzle' -> { by: playerIndex }
    layout: [],
    t: 0,
    tips: [],
    active: false,

    // ---- record keeping -----------------------------------------------------------

    reset() {
      this.found = {};
      this.leave();
    },
    record(li, ri, pi, by) {
      this.found[key(li, ri, pi)] = { by: by == null ? 0 : by };
    },
    clearLevel(li) {
      for (const k of Object.keys(this.found)) if (k.startsWith(li + ':')) delete this.found[k];
    },
    // Every object in the game, in order.
    allItems() {
      const items = [];
      POV.LEVELS.forEach((lv, li) => lv.rooms.forEach((rd, ri) => rd.puzzles.forEach((pd, pi) => {
        items.push({ li, ri, pi, shape: pd.shape, levelName: lv.name, roomName: rd.name });
      })));
      return items;
    },
    count() {
      return this.allItems().filter((it) => this.found[key(it.li, it.ri, it.pi)]).length;
    },
    // For screenshots/testing: pretend n objects (spread out) were collected.
    debugFill(n, game) {
      const items = this.allItems();
      items.forEach((it, i) => {
        if ((i * 5) % items.length < n) this.record(it.li, it.ri, it.pi, i % Math.max(1, game.players.length));
      });
    },

    // ---- entering / leaving -----------------------------------------------------------

    enter(game) {
      this.active = true;
      this.t = 0;
      game.roomDef = DEF;
      game.room = new POV.Room(DEF);
      game.room.openDoor();
      game.room.doorT = 1;
      game.renderer.setLighting(DEF.lighting);
      game.puzzles = [];
      game.fakes = [];
      game.collected = 0;
      POV.Powerups.reset();
      game.players.forEach((p, i) => {
        p.respawn(DEF.spawn, game.room);
        p.pos[0] += (i - (game.players.length - 1) / 2) * 1.6;
        if (p.net) p.net.pos = p.pos.slice();
      });

      // layout: first half of the objects on the left wall, the rest on the right
      const items = this.allItems();
      const half = Math.ceil(items.length / 2);
      const R = game.room;
      const cache = {};
      this.layout = items.map((it, i) => {
        const left = i < half;
        const idx = left ? i : i - half;
        const m = left ? half : items.length - half;
        const z0 = -R.halfD + 2.6, z1 = R.halfD - 1.9;
        const z = m === 1 ? 0 : z0 + ((z1 - z0) * idx) / (m - 1);
        const side = left ? -1 : 1;
        if (!cache[it.shape]) {
          const sh = POV.SHAPES[it.shape];
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const pd of sh.parts) {
            const b = POV.Geometry.partBounds(pd);
            minX = Math.min(minX, b.min[0]); minY = Math.min(minY, b.min[1]);
            maxX = Math.max(maxX, b.max[0]); maxY = Math.max(maxY, b.max[1]);
          }
          cache[it.shape] = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, sc: OBJ_SIZE / Math.max(maxX - minX, maxY - minY) };
        }
        const g = cache[it.shape];
        const f = this.found[key(it.li, it.ri, it.pi)];
        return {
          ...it, ...g, index: i, side, ang: -side * Math.PI / 2,
          have: !!f, by: f ? f.by : -1,
          pos: [side * (R.halfW - 1.5), 1.55, z],
          shown: 0, popped: false, t0: REVEAL_START + i * REVEAL_STEP,
        };
      });

      document.getElementById('hud').classList.add('trophy');
      const ui = document.getElementById('trophy-ui');
      ui.style.display = 'block';
      ui.classList.remove('done');
      this.tips = game.localPlayers.map((p) => {
        const v = POV.HUD.views[p.id];
        if (!v) return null;
        const el = document.createElement('div');
        el.className = 'gemtip trophytip';
        el.innerHTML = '<span class="gg">🏆</span><div><b class="gn"></b><span class="gd"></span></div>';
        v.root.appendChild(el);
        return { p, el, gn: el.querySelector('.gn'), gd: el.querySelector('.gd') };
      }).filter(Boolean);
      this.updateUI();
      POV.HUD.message('The Trophy Room', 3);
      POV.events.emit('trophyStart', { found: this.count(), total: items.length });
    },

    leave() {
      this.active = false;
      this.layout = [];
      for (const t of this.tips) if (t.el.parentNode) t.el.parentNode.removeChild(t.el);
      this.tips = [];
      const hud = document.getElementById('hud');
      if (hud) hud.classList.remove('trophy');
      const ui = document.getElementById('trophy-ui');
      if (ui) ui.style.display = 'none';
    },

    // The win screen replaces the hint; keep the room visible behind it.
    finish() {
      const ui = document.getElementById('trophy-ui');
      if (ui) ui.classList.add('done');
      for (const t of this.tips) t.el.classList.remove('show');
    },

    updateUI() {
      const n = this.layout.filter((it) => it.have).length;
      const total = this.layout.length;
      document.getElementById('trophy-count').textContent = `${n} / ${total} objects collected`;
      document.getElementById('trophy-fill').style.width = `${Math.round((100 * n) / Math.max(1, total))}%`;
    },

    // ---- per frame ------------------------------------------------------------------------

    // The object the player's crosshair is on (a sphere around each frame), or null.
    aimed(p) {
      const o = [p.pos[0], p.pos[1] + 1.6, p.pos[2]];
      const d = p.forward();
      let best = null, bt = Infinity;
      for (const it of this.layout) {
        if (it.shown < 0.5) continue;
        const v = [it.pos[0] - o[0], it.pos[1] - o[1], it.pos[2] - o[2]];
        const t = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
        if (t < 0.4 || t > 18 || t >= bt) continue;
        const px = v[0] - d[0] * t, py = v[1] - d[1] * t, pz = v[2] - d[2] * t;
        if (Math.hypot(px, py, pz) < 0.85) { best = it; bt = t; }
      }
      return best;
    },

    update(dt, game) {
      if (!this.active) return;
      this.t += dt;
      for (const it of this.layout) {
        it.shown = clamp((this.t - it.t0) / 0.55, 0, 1);
        if (!it.popped && it.shown > 0) {
          it.popped = true;
          const at = [it.pos[0] - it.side * 0.25, it.pos[1], it.pos[2]];
          if (it.have) {
            const c = game.players.length > 1 && game.players[it.by] ? game.players[it.by].color : GOLD;
            POV.Particles.burst({ pos: at, n: 46, color: [c, [1, 1, 1]], speed: [1, 4], life: [0.6, 1.2], size: [0.06, 0.13], gravity: -2, drag: 1.4 });
            POV.Particles.ring([it.pos[0] - it.side * 0.1, 0.95, it.pos[2]], c, 28);
          } else {
            POV.Particles.burst({ pos: at, n: 10, color: [0.3, 0.3, 0.36], speed: [0.2, 0.8], life: [0.5, 0.9], size: [0.05, 0.1], gravity: 0.2, drag: 1.5 });
          }
          POV.events.emit('trophyReveal', { have: it.have });
        }
      }
      // hover labels
      for (const t of this.tips) {
        const it = game.state === 'won' ? null : this.aimed(t.p);
        t.el.classList.toggle('show', !!it);
        if (!it) continue;
        const who = it.have && game.players.length > 1 && game.players[it.by] ? ` by ${game.players[it.by].name}` : '';
        const nm = POV.SHAPES[it.shape].name;
        if (t.last !== it.index) {
          t.last = it.index;
          t.gn.textContent = it.have ? nm : `Shadow: ${nm}`;
          t.gd.textContent = `${it.levelName} · ${it.roomName}. ` + (it.have ? `Collected${who}.` : 'Not collected: you skipped this one.');
          t.el.style.borderColor = it.have ? '#ffd24d' : '#777';
        }
      }
    },

    // ---- drawing -----------------------------------------------------------------------------

    draw(r, time, game) {
      if (!this.active) return;
      const T = M4.translation, S = M4.scaling;
      const R = game.room;
      const wood = { tex: r.tex.wood, triplanar: true, triScale: 0.5, spec: 0.2, shininess: 20 };
      for (const it of this.layout) {
        const [x, y, z] = it.pos;
        const lc = LEVEL_COLORS[it.li % LEVEL_COLORS.length];
        const side = it.side;
        const u = it.shown;
        // wall frame with a light backdrop, so both colors and shadows read well
        r.draw(r.meshes.cube, M4.chain(T([side * (R.halfW - 0.03), y, z]), S([0.07, 2.4, 1.7])), { color: [0.25, 0.2, 0.16], spec: 0.2 });
        r.draw(r.meshes.cube, M4.chain(T([side * (R.halfW - 0.07), y, z]), S([0.05, 2.2, 1.5])), { color: [0.95, 0.92, 0.84], spec: 0.05 });
        // plinth, glow ring (finder's color), marble top, level-colored band
        r.draw(r.meshes.cube, M4.chain(T([x, 0.45, z]), S([0.85, 0.9, 0.85])), { ...wood, color: [0.85, 0.75, 0.65] });
        r.draw(r.meshes.cube, M4.chain(T([x, 0.62, z]), S([0.9, 0.08, 0.9])), { color: lc, emissive: [lc[0] * 0.25, lc[1] * 0.25, lc[2] * 0.25], spec: 0.3 });
        const glow = it.have ? (game.players.length > 1 && game.players[it.by] ? game.players[it.by].color : GOLD) : [0.1, 0.1, 0.12];
        const gl = it.have ? 0.55 + 0.2 * Math.sin(time * 2.5 + it.index) : 0.0;
        r.draw(r.meshes.cube, M4.chain(T([x, 0.9, z]), S([1.0, 0.04, 1.0])), { color: glow, emissive: [glow[0] * gl * u, glow[1] * gl * u, glow[2] * gl * u], spec: 0.2 });
        r.draw(r.meshes.cube, M4.chain(T([x, 0.935, z]), S([0.92, 0.05, 0.92])), { color: [0.16, 0.16, 0.2], spec: 0.7, shininess: 80 });

        if (u <= 0) continue;
        const shape = POV.SHAPES[it.shape];
        const pop = easeOutBack(u);
        if (it.have) {
          const wob = 0.3 * Math.sin(time * 0.9 + it.index * 1.7);
          const m = M4.chain(T([x, y + 0.04 * Math.sin(time * 1.6 + it.index), z]), M4.rotationY(it.ang + wob), S(it.sc * pop), T([-it.cx, -it.cy, 0]));
          shape.parts.forEach((part, k) => {
            r.draw(r.partMesh(it.shape, shape, k), m, { color: part.color, emissive: V3.scale(part.color, 0.14), spec: 0.45, shininess: 48 });
          });
        } else {
          // flat dark shadow with a thin lighter edge showing its outline
          const base = M4.chain(T([x - side * 0.05, y, z]), M4.rotationY(it.ang));
          const rim = M4.chain(base, T([0, 0, -0.04]), S([it.sc * 1.09 * pop, it.sc * 1.09 * pop, it.sc * 0.2]), T([-it.cx, -it.cy, 0]));
          const dark = M4.chain(base, S([it.sc * pop, it.sc * pop, it.sc * 0.25]), T([-it.cx, -it.cy, 0]));
          shape.parts.forEach((part, k) => {
            r.draw(r.partMesh(it.shape, shape, k), rim, { color: [0.55, 0.57, 0.66], emissive: [0.2, 0.21, 0.26], spec: 0 });
          });
          shape.parts.forEach((part, k) => {
            r.draw(r.partMesh(it.shape, shape, k), dark, { color: [0.03, 0.03, 0.05], emissive: [0, 0, 0], spec: 0 });
          });
        }
      }
    },
  };

  POV.Trophy = Trophy;
})();
