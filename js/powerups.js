// powerups.js — Component 5: power-ups. Glowing gems float in every room. Walk into
// one to pick it up (you can hold one at a time) and press your "use" key (E for
// player 1, ; for player 2). Each power-up has its own sound (audio.js) and visual effect:
//
// Gems are never respawned: once grabbed, a gem is gone from that room.
// Look straight at a gem (crosshair on it) to see what it is.
//
//   Silhouette hint  a dark ghost of the nearest hidden object appears where it will form,
//                    plus a big silhouette on your screen                          (8 s)
//   Slow drift       your drifting pieces slow to a crawl                          (10 s)
//   X-ray lens       walls and platforms turn see-through, decoys fade to ghosts,
//                    real pieces glow                                              (8 s)
//   Scramble         thrown at your rival as a projectile (gravity arc). If it lands
//                    near them, their pieces are knocked out of line, so they can't
//                    snap until the pieces settle back                             (8 s)
//   Focus refill     focus back to full, and cures "dazed"
//
// All effects are per player: each player has their own view of the pieces.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const { V3, M4 } = POV;
  const { clamp, mulberry32 } = POV.util;

  // ---- gem icons ---------------------------------------------------------------
  // Each power-up has its own icon, deliberately NOT any of the hidden-object shapes (shapes.js),
  // so a gem is never mistaken for a puzzle piece. Same 2D-outline format as shapes.js.
  const circ = (cx, cy, r, n = 28) => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * 6.2832) * r, cy + Math.sin((i / n) * 6.2832) * r]);
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const plus = (a, b) => [[-a, -b], [-b, -b], [-b, -a], [b, -a], [b, -b], [a, -b], [a, b], [b, b], [b, a], [-b, a], [-b, b], [-a, b]];
  // eye outline: almond between two parabolas
  const almond = () => {
    const top = [], bot = [];
    for (let i = 0; i <= 16; i++) { const x = -1 + (2 * i) / 16; top.push([x, 0.58 * (1 - x * x)]); bot.push([x, -0.58 * (1 - x * x)]); }
    return top.concat(bot.reverse().slice(1, -1));
  };
  // crescent: big circle minus an offset circle, opening to the right
  const crescent = (R, r, d, n = 22) => {
    const x0 = (R * R - r * r + d * d) / (2 * d), y0 = Math.sqrt(R * R - x0 * x0);
    const a = Math.atan2(y0, x0), b = Math.atan2(y0, x0 - d);
    const pts = [];
    for (let i = 0; i <= n; i++) { const t = a + ((6.2832 - 2 * a) * i) / n; pts.push([Math.cos(t) * R, Math.sin(t) * R]); }
    for (let i = 0; i <= n; i++) { const t = (6.2832 - b) - ((6.2832 - 2 * b) * i) / n; pts.push([d + Math.cos(t) * r, Math.sin(t) * r]); }
    return pts;
  };
  const GEMS = {
    eye: { parts: [
      { color: [0.95, 0.98, 1.0], layer: 0, prims: [almond()] },
      { color: [0.2, 0.75, 1.0], layer: 1, prims: [circ(0, 0, 0.4, 30)] },
      { color: [0.08, 0.1, 0.2], layer: 2, prims: [circ(0, 0, 0.18, 20)] },
    ] },
    hourglass: { parts: [
      { color: [1.0, 0.8, 0.3], layer: 0, prims: [[[-0.55, 0.85], [0.55, 0.85], [0, 0.02]]] },
      { color: [1.0, 0.65, 0.2], layer: 0, prims: [[[0, -0.02], [0.55, -0.85], [-0.55, -0.85]]] },
      { color: [0.35, 0.95, 0.6], layer: 1, prims: [rect(-0.75, 0.85, 0.75, 1.02), rect(-0.75, -1.02, 0.75, -0.85)] },
    ] },
    crescent: { parts: [
      { color: [0.72, 0.5, 1.0], layer: 0, prims: [crescent(1, 0.8, 0.45)] },
      { color: [0.9, 0.8, 1.0], layer: 1, prims: [crescent(0.82, 0.66, 0.34)] },
      { color: [1.0, 1.0, 1.0], layer: 1, prims: [circ(0.55, 0.45, 0.1, 16), circ(0.7, -0.2, 0.07, 14)] },
    ] },
    bomb: { parts: [
      { color: [0.22, 0.22, 0.28], layer: 0, prims: [circ(0, -0.18, 0.74, 36)] },
      { color: [0.55, 0.55, 0.6], layer: 1, prims: [rect(-0.22, 0.46, 0.22, 0.72)] },
      { color: [1.0, 0.45, 0.2], layer: 2, prims: [[[0.12, 0.7], [0.3, 0.9], [0.4, 0.82], [0.22, 0.62]], circ(0.47, 0.98, 0.17, 12)] },
    ] },
    cross: { parts: [
      { color: [1.0, 0.8, 0.25], layer: 0, prims: [plus(0.9, 0.3)] },
      { color: [1.0, 0.95, 0.7], layer: 1, prims: [plus(0.62, 0.12)] },
      { color: [1.0, 1.0, 1.0], layer: 2, prims: [circ(0, 0, 0.1, 14)] },
    ] },
  };

  const TYPES = {
    silhouette: { name: 'Hint Eye', glyph: '👁', color: [0.35, 0.8, 1.0], dur: 8, shape: 'eye', desc: 'Shows a ghost of the nearest hidden object (8 s)' },
    slow: { name: 'Hourglass', glyph: '⏳', color: [0.4, 1.0, 0.65], dur: 10, shape: 'hourglass', desc: 'Drifting pieces slow to a crawl (10 s)' },
    xray: { name: 'X-Ray Moon', glyph: '🌙', color: [0.75, 0.45, 1.0], dur: 8, shape: 'crescent', desc: 'Walls turn see-through, decoys fade, real pieces glow (8 s)' },
    scramble: { name: 'Scramble Bomb', glyph: '💣', color: [1.0, 0.35, 0.35], dur: 8, shape: 'bomb', desc: 'Throw it at your rival to knock their pieces out of line' },
    focus: { name: 'Focus Plus', glyph: '➕', color: [1.0, 0.85, 0.3], dur: 0, shape: 'cross', desc: 'Refills your focus (lives) and cures dazed' },
  };
  const ORDER = ['silhouette', 'slow', 'xray', 'scramble', 'focus'];

  const PICKUPS_PER_ROOM = 4;
  const VANISH = 0.45;     // seconds of shrink-and-rise animation; a taken gem never comes back in that room
  const THROW_SPEED = 15;
  const GRAVITY = -9.8;
  const HIT_RADIUS = 1.3;  // projectile passes this close to a player: explodes
  const BLAST_RADIUS = 3.2;

  const newFx = () => ({ silhouette: 0, silTarget: -1, slow: 0, xray: 0, beacon: 0, beaconTarget: -1, scrambled: 0, goldPulse: 0 });

  const Powerups = {
    TYPES, ORDER,
    pickups: [],
    projectiles: [],
    held: [null, null],
    fx: [newFx(), newFx()],

    reset() {
      this.held = [null, null];
      this.fx = [newFx(), newFx()];
      this.pickups = [];
      this.projectiles = [];
    },

    // Which power-ups make sense here: slow drift needs drifting pieces, scramble needs a rival.
    available(game) {
      const gen = { ...(game.level.gen || {}), ...(game.roomDef.gen || {}) };
      return ORDER.filter((k) => (k !== 'slow' || gen.drift > 0) && (k !== 'scramble' || game.players.length > 1));
    },

    // Same on both computers, so a gem is the same type everywhere without any messages.
    pickType(game, spot, count) {
      const rng = mulberry32((game.level.seed || 1) * 7919 + game.roomIndex * 131 + spot * 17 + count * 101 + 3);
      const avail = this.available(game);
      return avail[Math.floor(rng() * avail.length)];
    },

    buildRoom(game) {
      const room = game.room;
      const rng = mulberry32((game.level.seed || 1) * 977 + game.roomIndex * 101 + 5);
      const spawn = game.roomDef.spawn.pos;
      const out = [];
      for (let tries = 0; out.length < PICKUPS_PER_ROOM && tries < 400; tries++) {
        const x = (rng() * 2 - 1) * (room.halfW - 1.5);
        const z = (rng() * 2 - 1) * (room.halfD - 1.5);
        if (Math.hypot(x - spawn[0], z - spawn[2]) < 3) continue;
        if (z < -room.halfD + 2.5) continue; // keep the door / shelf wall clear
        if (out.some((o) => Math.hypot(o.pos[0] - x, o.pos[2] - z) < 4)) continue;
        if (room.surfaces.some((s) => s.kind === 'ramp' && room.inside(s, x, z))) continue;
        const y = room.topAt(x, z);
        // flat footing only (not on a platform edge)
        if ([[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].some(([dx, dz]) => Math.abs(room.topAt(x + dx, z + dz) - y) > 0.01)) continue;
        out.push({ id: out.length, pos: [x, y + 1.0, z], ground: y, type: null, count: 0, taken: false, vanish: 0, phase: rng() * 6.28 });
      }
      out.forEach((pk) => { pk.type = this.pickType(game, pk.id, 0); });
      this.pickups = out;
      this.projectiles = [];
      this.fx = [newFx(), newFx()];
    },

    driftRate(pi) {
      return this.fx[pi].slow > 0 ? 0.15 : 1;
    },

    // ---- per frame -------------------------------------------------------------

    update(dt, game) {
      const P = POV.Particles;
      // effect timers
      this.fx.forEach((fx, pi) => {
        for (const k of ['silhouette', 'slow', 'xray', 'beacon', 'scrambled', 'goldPulse']) if (fx[k] > 0) fx[k] = Math.max(0, fx[k] - dt);
        const p = game.players[pi];
        if (p && fx.slow > 0 && Math.random() < dt * 8) {
          // frosty motes drifting around the player's pieces
          const pz = game.puzzles.find((q) => q.state === POV.Puzzle.STATE.SCATTERED);
          if (pz) P.burst({ pos: pz.parts[(Math.random() * pz.parts.length) | 0].scatterV[pi][0], n: 2, color: [0.6, 1, 0.9], speed: [0.05, 0.3], life: [0.8, 1.5], size: [0.04, 0.08], gravity: 0.15, drag: 0.4, spread: 0.4 });
        }
        if (p && fx.goldPulse > 0) {
          P.burst({ pos: [p.pos[0], p.pos[1] + 0.2, p.pos[2]], n: 3, color: [1, 0.85, 0.3], speed: [0.3, 1.2], up: 1.4, life: [0.6, 1.1], size: [0.05, 0.1], gravity: 0, drag: 0.8, spread: 0.45 });
        }
      });

      // gems: respawn timers, sparkle, pickup
      for (const pk of this.pickups) {
        if (pk.taken) { pk.vanish = Math.max(0, pk.vanish - dt); continue; }
        const T = TYPES[pk.type];
        if (Math.random() < dt * 6) {
          P.burst({ pos: pk.pos, n: 1, color: T.color, speed: [0.1, 0.4], up: 0.5, life: [0.8, 1.3], size: [0.04, 0.08], gravity: 0, drag: 0.5, spread: 0.35 });
        }
        game.players.forEach((p, pi) => {
          if (!p.local) return;
          const d = Math.hypot(p.pos[0] - pk.pos[0], p.pos[2] - pk.pos[2]);
          if (d > 0.9 || Math.abs(p.pos[1] - pk.ground) > 1.0) return;
          if (this.held[pi]) {
            if (!pk.nagged || game.time - pk.nagged > 3) {
              pk.nagged = game.time;
              POV.HUD.playerMessage(pi, `Already holding ${TYPES[this.held[pi]].name}: press ${p.controls.use[0].replace('Key', '').replace('Semicolon', ';')} to use it`);
            }
            return;
          }
          this.take(pk, pi, game);
        });
      }

      this.projectiles = this.projectiles.filter((pr) => this.stepProjectile(pr, dt, game));
    },

    take(pk, pi, game, fromNet) {
      pk.taken = true;
      pk.vanish = VANISH;
      this.held[pi] = pk.type;
      const p = game.players[pi];
      POV.Particles.ring([pk.pos[0], pk.pos[1], pk.pos[2]], TYPES[pk.type].color, 30);
      POV.events.emit('powerupPickup', { player: p, type: pk.type });
      if (!fromNet) {
        POV.HUD.playerMessage(pi, `${TYPES[pk.type].name}: ${TYPES[pk.type].desc}`);
        if (game.mode === 'online') POV.Net.send({ t: 'pk', l: game.levelIndex, r: game.roomIndex, id: pk.id, p: pi, type: pk.type });
      }
    },

    // The gem the player's crosshair is pointing at (for the hover label), or null.
    aimed(p, game) {
      const o = [p.pos[0], p.pos[1] + 1.6, p.pos[2]];
      const d = p.forward();
      let best = null, bt = Infinity;
      for (const pk of this.pickups) {
        if (pk.taken) continue;
        const v = [pk.pos[0] - o[0], pk.pos[1] - o[1], pk.pos[2] - o[2]];
        const t = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
        if (t < 0.4 || t > 16 || t >= bt) continue;
        const px = v[0] - d[0] * t, py = v[1] - d[1] * t, pz = v[2] - d[2] * t;
        if (Math.hypot(px, py, pz) < 0.35 + t * 0.045) { best = pk; bt = t; } // a bit more forgiving when far away
      }
      return best;
    },

    // ---- using a power-up ---------------------------------------------------------

    use(pi, game) {
      const type = this.held[pi];
      const p = game.players[pi];
      if (!type) { POV.HUD.playerMessage(pi, 'No power-up. Walk into a glowing gem to pick one up.'); return; }
      const T = TYPES[type];
      const fx = this.fx[pi];
      const feet = [p.pos[0], p.pos[1] + 0.2, p.pos[2]];
      const nearest = () => {
        let best = null, bd = Infinity;
        for (const pz of game.puzzles) {
          if (pz.state !== POV.Puzzle.STATE.SCATTERED) continue;
          const d = V3.distance(pz.target, p.pos);
          if (d < bd) { bd = d; best = pz; }
        }
        return best;
      };
      switch (type) {
        case 'silhouette': {
          const pz = nearest();
          if (!pz) { POV.HUD.playerMessage(pi, 'Nothing left to find in this room.'); return; }
          fx.silhouette = T.dur;
          fx.silTarget = pz.index;
          fx.silKey = pz.shapeKey;
          POV.Particles.ring(feet, T.color, 36);
          break;
        }
        case 'slow':
          fx.slow = T.dur;
          POV.Particles.ring(feet, T.color, 36);
          break;
        case 'xray':
          fx.xray = T.dur;
          POV.Particles.ring(feet, T.color, 36);
          break;
        case 'scramble':
          this.launch(pi, game);
          break;
        case 'focus':
          POV.Scoring.refillFocus(pi);
          fx.goldPulse = 1.4;
          POV.Particles.sparkle([p.pos[0], p.pos[1] + 1.0, p.pos[2]], 80);
          break;
      }
      this.held[pi] = null;
      POV.events.emit('powerupUse', { player: p, type });
      POV.HUD.playerMessage(pi, `${T.name}!`);
    },

    // ---- scramble projectile (gravity) --------------------------------------------

    launch(pi, game) {
      const p = game.players[pi];
      const f = p.forward();
      const dir = V3.normalize([f[0], f[1] + 0.12, f[2]]);
      const start = V3.add([p.pos[0], p.pos[1] + 1.5, p.pos[2]], V3.scale(dir, 0.6));
      const vel = V3.scale(dir, THROW_SPEED);
      this.projectiles.push({ pos: start, vel, owner: pi, spin: 0, remote: false });
      if (game.mode === 'online') POV.Net.send({ t: 'throw', l: game.levelIndex, r: game.roomIndex, pos: start, vel, owner: pi });
    },

    stepProjectile(pr, dt, game) {
      const room = game.room;
      pr.vel[1] += GRAVITY * dt;
      pr.pos = V3.add(pr.pos, V3.scale(pr.vel, dt));
      pr.spin += dt * 12;
      POV.Particles.burst({ pos: pr.pos, n: 2, color: [1, 0.4, 0.3], speed: [0, 0.4], life: [0.3, 0.6], size: [0.06, 0.12], gravity: 0, drag: 1 });
      let hit = false;
      if (!pr.remote) {
        for (const q of game.players) {
          if (q.id === pr.owner) continue;
          if (V3.distance([q.pos[0], q.pos[1] + 1.0, q.pos[2]], pr.pos) < HIT_RADIUS) hit = true;
        }
      }
      const floor = room.topAt(pr.pos[0], pr.pos[2]);
      const impact = room.isSolid(pr.pos) || pr.pos[1] <= floor + 0.05 || !room.inBounds(pr.pos, 0.02);
      if (!hit && !impact) return true;
      const at = room.clampToRoom(pr.pos, 0.05);
      at[1] = Math.max(at[1], floor + 0.1);
      this.explode(at, pr, game);
      return false;
    },

    explode(at, pr, game) {
      const P = POV.Particles;
      P.burst({ pos: at, n: 120, color: [[1, 0.35, 0.3], [1, 0.7, 0.3], [1, 1, 1]], speed: [2, 8], life: [0.5, 1.1], size: [0.08, 0.2], gravity: -4, drag: 1.2, bounce: true });
      P.ring(at, [1, 0.4, 0.35], 48);
      POV.events.emit('explode', { pos: at });
      if (pr.remote) return;
      const seed = (Math.random() * 1e9) | 0;
      for (const q of game.players) {
        if (q.id === pr.owner) continue;
        if (V3.distance([q.pos[0], q.pos[1] + 1.0, q.pos[2]], at) > BLAST_RADIUS) continue;
        if (q.local) this.applyScramble(q.id, seed, game);
        else if (game.mode === 'online') POV.Net.send({ t: 'scr', l: game.levelIndex, r: game.roomIndex, v: q.id, seed, pos: at });
      }
    },

    // The victim's pieces get knocked out of line (per player, so only they see it).
    applyScramble(vi, seed, game) {
      const rng = mulberry32(seed);
      for (const pz of game.puzzles) pz.scramble(vi, rng, TYPES.scramble.dur);
      this.fx[vi].scrambled = TYPES.scramble.dur;
      const p = game.players[vi];
      p.shake = 1;
      POV.events.emit('scrambled', { player: p });
      POV.HUD.playerMessage(vi, 'SCRAMBLED! Your pieces are knocked out of line', 'bad');
    },

    // ---- drawing -----------------------------------------------------------------

    drawOpaque(r, time) {
      for (const pk of this.pickups) {
        if (pk.taken && pk.vanish <= 0) continue;
        const T = TYPES[pk.type];
        const shape = GEMS[T.shape];
        const k = pk.taken ? pk.vanish / VANISH : 1; // 1 -> 0 while collected
        const bob = Math.sin(time * 2.2 + pk.phase) * 0.12 + (1 - k) * 0.8;
        const m = M4.chain(M4.translation([pk.pos[0], pk.pos[1] + bob, pk.pos[2]]), M4.rotationY(time * 1.7 + pk.phase + (1 - k) * 8), M4.scaling(0.55 * Math.max(k, 0.001)));
        const em = 0.5 + 0.2 * Math.sin(time * 4 + pk.phase);
        shape.parts.forEach((part, i) => {
          r.draw(r.partMesh('gem_' + T.shape, shape, i), m, { color: part.color, emissive: V3.add(V3.scale(T.color, 0.18), V3.scale(part.color, em * 0.55)), spec: 0.6, shininess: 60 });
        });
      }
      for (const pr of this.projectiles) {
        const m = M4.chain(M4.translation(pr.pos), M4.rotationY(pr.spin), M4.rotationX(pr.spin * 0.7), M4.scaling(0.4));
        GEMS.bomb.parts.forEach((part, i) => {
          r.draw(r.partMesh('gem_bomb', GEMS.bomb, i), m, { color: part.color, emissive: V3.add([0.35, 0.08, 0.05], V3.scale(part.color, 0.3)), spec: 0.5 });
        });
      }
    },

    // light columns over the gems so they can be spotted across the room
    drawTransparent(r, time) {
      for (const pk of this.pickups) {
        if (pk.taken) continue;
        const T = TYPES[pk.type];
        r.draw(r.meshes.cube, M4.chain(M4.translation([pk.pos[0], pk.ground + 1.4, pk.pos[2]]), M4.scaling([0.14, 2.8, 0.14])), {
          color: T.color, emissive: V3.scale(T.color, 0.8), alpha: 0.12 + 0.05 * Math.sin(time * 3 + pk.phase), spec: 0,
        });
      }
    },

    // ---- network ---------------------------------------------------------------------

    bind() {
      const on = POV.events.on;
      const here = (m) => m.l === POV.game.levelIndex && m.r === POV.game.roomIndex;
      on('roomStart', () => Powerups.buildRoom(POV.game));
      on('net:pk', (m) => {
        const g = POV.game;
        if (!here(m)) return;
        const pk = Powerups.pickups[m.id];
        if (!pk || pk.taken) return;
        Powerups.take(pk, m.p, g, true);
      });
      on('net:throw', (m) => {
        if (!here(m)) return;
        Powerups.projectiles.push({ pos: m.pos.slice(), vel: m.vel.slice(), owner: m.owner, spin: 0, remote: true });
      });
      on('net:scr', (m) => {
        const g = POV.game;
        if (!here(m)) return;
        Powerups.projectiles = Powerups.projectiles.filter((pr) => !(pr.remote && pr.owner !== m.v));
        Powerups.explode(m.pos, { remote: true, owner: 1 - m.v }, g);
        Powerups.applyScramble(m.v, m.seed, g);
      });
    },
  };

  POV.Powerups = Powerups;
})();
