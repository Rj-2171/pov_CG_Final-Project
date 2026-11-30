// puzzle.js — Component 2 (forced-perspective construction) and
// Component 3 (alignment detection, snap, drop, collect).
//
// HOW THE TRICK WORKS
// An object is made of 3 flat parts (shapes.js). In its finished form it
// stands at `target`, facing a hidden solution eye E. For each part we pick a
// depth factor s and apply a uniform scale by s centered on E:
//     every point P of the part  ->  E + s (P - E)
// A scale centered on the eye doesn't change anything's perspective
// projection from that eye, so from E the parts line up into the object.
// Parts get clearly different s values (some pulled toward the eye, some
// pushed away), so from anywhere else they look like unrelated floating pieces.
//
// HOW ALIGNMENT IS DETECTED
// Each frame, for each player camera, sample points on every part (center +
// 4 corners) are projected twice: at their scattered position and at their
// finished position. The mean screen-space (NDC) distance between the two,
// divided by the object's on-screen size, is the error. It's zero only at E.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const { V3, M4 } = POV;
  const { clamp, lerp, easeInOut } = POV.util;

  const DEFAULT_GEN = {
    size: 0.95,              // meters per shape unit for an object 6 m from its eye
    nearDepth: [0.45, 0.72], // depth factors for parts pulled toward the eye
    farDepth: [1.4, 2.1],    // depth factors for parts pushed away
    minEyeDist: 2.2,         // no part closer than this to the eye
    decoys: 0,               // extra junk pieces (harder levels)
    tolerance: 0.03,         // max normalized screen error to count as aligned
    glowRange: 0.4,          // error at which parts start to glow (the "getting closer" guide)
    eyeGuard: 0.7,           // camera must be within this many meters of the eye
    holdTime: 0.2,           // seconds the view must stay aligned before snapping (autoSnap only)
    autoSnap: false,         // false: the player must press the snap key / click (a miss costs focus)
    drift: 0,                // 0 = still. Otherwise how far (fraction of the allowed depth range) a piece drifts per leg
    driftTime: [4, 7],       // seconds per drift leg (each leg eases in and out)
    mergeTime: 0.9,
    flyTime: 1.4,
  };

  const STATE = {
    SCATTERED: 'scattered',
    MERGING: 'merging',
    FALLING: 'falling',
    FLYING: 'flying',
    COLLECTED: 'collected',
    GONE: 'gone',           // given up on ("skip room"): vanishes, shows as a shadow in the Trophy Room
  };

  function project(viewProj, p) {
    const v = M4.transformPoint4(viewProj, p);
    if (v[3] < 0.05) return null;
    return [v[0] / v[3], v[1] / v[3]];
  }

  class Puzzle {
    constructor(index, def, room, gen, rng) {
      this.index = index;
      this.def = def;
      this.room = room;
      this.gen = { ...DEFAULT_GEN, ...(gen || {}) };
      this.shapeKey = def.shape;
      this.shape = POV.SHAPES[def.shape];
      if (!this.shape) throw new Error('Unknown shape: ' + def.shape);
      this.name = this.shape.name;

      // --- solution camera ---------------------------------------------
      const ex = def.eye[0], ez = def.eye[1];
      this.eye = [ex, room.topAt(ex, ez) + POV.EYE_HEIGHT, ez];
      this.target = def.target.slice();
      const fwd = V3.normalize(V3.sub(this.target, this.eye));
      const right = V3.normalize(V3.cross(fwd, [0, 1, 0]));
      const up = V3.cross(right, fwd);
      this.fwd = fwd; this.right = right; this.up = up; this.back = V3.scale(fwd, -1);
      this.D = V3.distance(this.eye, this.target);
      this.scale = (this.gen.size * this.D) / 6;
      this.basis = M4.fromBasis(right, up, this.back);

      // --- overall bounds (shape units) -----------------------------------
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const pd of this.shape.parts) {
        const b = POV.Geometry.partBounds(pd);
        minX = Math.min(minX, b.min[0]); minY = Math.min(minY, b.min[1]);
        maxX = Math.max(maxX, b.max[0]); maxY = Math.max(maxY, b.max[1]);
      }
      this.bounds = { minX, minY, maxX, maxY };
      this.extent = Math.max(maxX - minX, maxY - minY) * this.scale;

      // --- parts: alternate near / far so they clearly separate ----------
      const startNear = rng() < 0.5;
      this.parts = this.shape.parts.map((pd, k) => {
        const b = POV.Geometry.partBounds(pd);
        const corners = [];
        for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) corners.push([x, y, z]);
        const c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]];
        const samples = [c, [b.min[0], b.min[1], b.max[2]], [b.max[0], b.min[1], b.max[2]],
          [b.min[0], b.max[1], b.max[2]], [b.max[0], b.max[1], b.max[2]]];
        const part = { k, color: pd.color, corners, samples };
        part.s = this.pickDepth(part, rng, (k % 2 === 0) === startNear);
        // Every player sees the pieces at their own depth/offset (index = player id):
        // drifting and the scramble power-up only affect the player they target.
        part.sv = [part.s, part.s];
        part.off = [[0, 0, 0], [0, 0, 0]];
        part.offBase = [[0, 0, 0], [0, 0, 0]];
        part.drift = [null, null];
        this.refreshPart(part);
        return part;
      });
      this.parts.forEach((part) => { part.range = [this.validRange(part, part.s), this.validRange(part, part.s)]; });
      this.scr = [null, null]; // active scramble per player: { t, dur }
      this.minOffsetY = Math.min(...this.parts.flatMap((p) => p.corners.map((c) => this.localOffset(c)[1])));

      this.decoys = this.makeDecoys(rng);

      // --- runtime state -------------------------------------------------
      this.state = STATE.SCATTERED;
      this.t = 0;
      this.glow = 0;
      this.err = Infinity;
      this.closestPlayer = -1;
      this.errV = [Infinity, Infinity];   // per-player alignment error / glow / guard
      this.glowV = [0, 0];
      this.guardV = [false, false];
      this.claimUntil = 0;                // online guest: waiting for the host to confirm a snap
      this.alignHold = 0;
      this.foundBy = null;
      this.slot = -1;
      this.group = { pos: this.target.slice(), vy: 0, spin: 0, scale: 1 };
    }

    // Shape-unit point -> world offset from the object's origin (scale 1).
    localOffset(p) {
      return V3.scale(
        V3.add(V3.add(V3.scale(this.right, p[0]), V3.scale(this.up, p[1])), V3.scale(this.back, p[2])),
        this.scale
      );
    }

    // Origin of a part that has been scaled by s about the eye.
    originAt(s) {
      return V3.add(this.eye, V3.scale(V3.sub(this.target, this.eye), s));
    }

    toWorld(p, s) {
      return V3.add(this.originAt(s), V3.scale(this.localOffset(p), s));
    }

    // Recompute cached world samples. Pass the player index `pi` after changing
    // part.sv[pi] / part.off[pi] (drift, scramble). With no `pi`, every player's view
    // is reset to the construction depth part.s.
    refreshPart(part, pi) {
      if (!part.refSamples) part.refSamples = part.samples.map((p) => this.toWorld(p, 1));
      if (!part.scatterV) part.scatterV = [null, null];
      const list = pi === undefined ? [0, 1] : [pi];
      for (const i of list) {
        if (pi === undefined) { part.sv[i] = part.s; part.off[i] = [0, 0, 0]; }
        part.scatterV[i] = part.samples.map((p) => V3.add(this.toWorld(p, part.sv[i]), part.off[i]));
      }
      part.scatterSamples = part.scatterV[0];
    }

    // ---------------------------------------------------------------------
    // Component 2: construction
    // ---------------------------------------------------------------------

    validPoint(p) {
      const room = this.room;
      return room.inBounds(p, 0.15) && p[1] > room.topAt(p[0], p[2]) + 0.12 && !room.isSolid(p);
    }

    pickDepth(part, rng, near) {
      const g = this.gen;
      const center = this.toWorld(part.samples[0], 1);
      const minS = g.minEyeDist / V3.distance(center, this.eye);
      for (let tries = 0; tries < 120; tries++) {
        const useNear = tries < 80 ? near : rng() < 0.5;
        const range = useNear ? g.nearDepth : g.farDepth;
        const s = Math.max(minS, lerp(range[0], range[1], rng()));
        if (part.corners.every((c) => this.validPoint(this.toWorld(c, s)))) return s;
      }
      return 1;
    }

    // Contiguous range of depth factors around s0 where the whole part stays inside the room.
    // Drifting stays inside it, so a drifting piece never goes through a wall or platform.
    validRange(part, s0) {
      const g = this.gen;
      const center = this.toWorld(part.samples[0], 1);
      const minS = Math.max(0.3, g.minEyeDist / V3.distance(center, this.eye));
      const ok = (s) => s >= minS && part.corners.every((c) => this.validPoint(this.toWorld(c, s)));
      const step = 0.03;
      let lo = s0, hi = s0;
      while (lo - step >= minS && ok(lo - step)) lo -= step;
      while (hi + step <= 2.6 && ok(hi + step)) hi += step;
      return [lo, hi];
    }

    // Decoys float near the parts but, seen from the eye, land outside the
    // object's outline, so they never spoil the solution view.
    makeDecoys(rng) {
      const out = [];
      const { minX, minY, maxX, maxY } = this.bounds;
      const kinds = POV.DECOY_SHAPE.parts.length;
      let tries = 0;
      while (out.length < this.gen.decoys && tries++ < 500) {
        const base = this.parts[Math.floor(rng() * this.parts.length)].scatterSamples[0];
        const p = V3.add(base, [(rng() * 2 - 1) * 2.2, (rng() * 2 - 1) * 1.4, (rng() * 2 - 1) * 2.2]);
        const size = this.scale * lerp(0.5, 1.0, rng());
        if (!this.validPoint(p) || !this.validPoint(V3.add(p, [0, -size / 2, 0])) || !this.validPoint(V3.add(p, [0, size / 2, 0]))) continue;
        const q = V3.sub(p, this.eye);
        const depth = V3.dot(q, this.fwd);
        if (depth < this.gen.minEyeDist) continue;
        const onPlane = V3.sub(V3.add(this.eye, V3.scale(q, this.D / depth)), this.target);
        const u = V3.dot(onPlane, this.right) / this.scale;
        const v = V3.dot(onPlane, this.up) / this.scale;
        const m = 0.25 + (size / this.scale) * (this.D / depth) * 0.6;
        if (u > minX - m && u < maxX + m && v > minY - m && v < maxY + m) continue;
        const pc = this.shape.parts[Math.floor(rng() * this.shape.parts.length)].color;
        out.push({
          k: Math.floor(rng() * kinds), pos: p, size,
          spin: rng() * Math.PI * 2, tilt: (rng() - 0.5) * 1.2,
          color: rng() < 0.6 ? pc : [0.6 + rng() * 0.3, 0.6 + rng() * 0.3, 0.65 + rng() * 0.3],
        });
      }
      return out;
    }

    // ---------------------------------------------------------------------
    // Component 3: alignment + snap + collect
    // ---------------------------------------------------------------------

    measure(cam) {
      const pi = cam.playerIndex || 0;
      let sum = 0, n = 0;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const part of this.parts) {
        for (let i = 0; i < part.samples.length; i++) {
          const a = project(cam.viewProj, part.scatterV[pi][i]);
          const b = project(cam.viewProj, part.refSamples[i]);
          if (!a || !b) return Infinity;
          sum += Math.hypot(a[0] - b[0], a[1] - b[1]);
          n++;
          minX = Math.min(minX, b[0]); maxX = Math.max(maxX, b[0]);
          minY = Math.min(minY, b[1]); maxY = Math.max(maxY, b[1]);
        }
      }
      const size = Math.hypot(maxX - minX, maxY - minY);
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      if (size < 0.05 || Math.abs(cx) > 0.9 || Math.abs(cy) > 0.9) return Infinity;
      return sum / n / size;
    }

    glowFromError(err) {
      const g = this.gen;
      return clamp((g.glowRange - err) / (g.glowRange - g.tolerance), 0, 1);
    }

    isActive() {
      return this.state !== STATE.COLLECTED && this.state !== STATE.GONE;
    }

    update(dt, cams, game) {
      const g = this.gen;
      switch (this.state) {
        case STATE.SCATTERED: {
          this.updateDrift(dt, game);
          let best = Infinity, who = -1, guardOk = false;
          cams.forEach((cam) => {
            const pi = cam.playerIndex || 0;
            const e = this.measure(cam);
            const guard = V3.distance(cam.eye, this.eye) <= g.eyeGuard;
            this.errV[pi] = e;
            this.guardV[pi] = guard;
            this.glowV[pi] = this.glowFromError(e) * (guard ? 1 : 0.7);
            if (e < best) { best = e; who = pi; guardOk = guard; }
          });
          this.err = best;
          this.closestPlayer = who;
          this.glow = this.glowFromError(best) * (guardOk ? 1 : 0.7);
          if (g.autoSnap) {
            if (best < g.tolerance && guardOk) {
              this.alignHold += dt;
              if (this.alignHold >= g.holdTime) game.requestSnap(this, who);
            } else {
              this.alignHold = 0;
            }
          }
          break;
        }
        case STATE.MERGING: {
          this.t += dt / g.mergeTime;
          if (this.t >= 1) {
            this.t = 0;
            this.state = STATE.FALLING;
            this.group = { pos: this.target.slice(), vy: 0, spin: 0, scale: 1, rest: 0 };
            this.floorY = this.room.surfaceBelow(this.target[0], this.target[2], this.target[1] + this.minOffsetY);
            POV.events.emit('merged', { puzzle: this });
          }
          break;
        }
        case STATE.FALLING: {
          const gr = this.group;
          gr.vy += -9.8 * 1.3 * dt;
          gr.pos[1] += gr.vy * dt;
          if (gr.pos[1] + this.minOffsetY <= this.floorY) {
            gr.pos[1] = this.floorY - this.minOffsetY;
            if (Math.abs(gr.vy) > 1.2) {
              POV.events.emit('bounce', { puzzle: this, speed: Math.abs(gr.vy) });
              gr.vy = -gr.vy * 0.45;
            } else {
              gr.vy = 0;
              gr.rest += dt;
              if (gr.rest > 0.45) this.startFly(game);
            }
          }
          break;
        }
        case STATE.FLYING: {
          this.t = Math.min(1, this.t + dt / g.flyTime);
          const e = easeInOut(this.t);
          const gr = this.group;
          gr.pos = V3.lerp(this.flyFrom, this.flyTo, e);
          gr.pos[1] += Math.sin(Math.PI * e) * 2.0;
          gr.scale = lerp(1, this.slotScale, e);
          gr.spin = this.spinTo * e;
          if (this.t >= 1) {
            this.state = STATE.COLLECTED;
            game.onCollected(this);
          }
          break;
        }
        case STATE.COLLECTED: {
          this.group.spin = this.spinTo + Math.sin(game.time * 1.2 + this.index) * 0.35;
          break;
        }
      }
    }

    // ---------------------------------------------------------------------
    // Drifting pieces + scramble (per player)
    // ---------------------------------------------------------------------

    // A drift leg: ease from the current depth to a new one. easeInOut means the piece
    // speeds up, then slows down smoothly before the next leg.
    newLeg(part, pi, s) {
      const g = this.gen;
      const [lo, hi] = part.range[pi];
      const span = hi - lo;
      const dur = lerp(g.driftTime[0], g.driftTime[1], Math.random());
      if (span < 0.1) return { from: s, to: s, t: 0, dur };
      const step = g.drift * span * lerp(0.5, 1, Math.random());
      let to = s + (Math.random() < 0.5 ? -step : step);
      if (to < lo || to > hi) to = s - (to - s);
      return { from: s, to: clamp(to, lo, hi), t: 0, dur };
    }

    updateDrift(dt, game) {
      for (let pi = 0; pi < 2; pi++) {
        const rate = game.driftRate ? game.driftRate(pi) : 1;
        // Scramble offsets ease back to zero: f goes 1 -> 0 over the scramble time.
        let f = 0, scrambling = false, settled = false;
        const scr = this.scr[pi];
        if (scr) {
          scr.t -= dt;
          if (scr.t <= 0) { this.scr[pi] = null; settled = true; }
          else { f = easeInOut(clamp(scr.t / scr.dur, 0, 1)); scrambling = true; }
        }
        for (const part of this.parts) {
          let changed = false;
          if (scrambling || settled) {
            part.off[pi] = V3.scale(part.offBase[pi], f);
            if (settled) part.offBase[pi] = [0, 0, 0];
            changed = true;
          }
          if (this.gen.drift > 0) {
            let d = part.drift[pi];
            if (!d) d = part.drift[pi] = this.newLeg(part, pi, part.sv[pi]);
            d.t += (dt * rate) / d.dur;
            if (d.t >= 1) {
              part.sv[pi] = d.to;
              part.drift[pi] = this.newLeg(part, pi, d.to);
            } else {
              part.sv[pi] = lerp(d.from, d.to, easeInOut(d.t));
            }
            changed = true;
          }
          if (changed) this.refreshPart(part, pi);
        }
      }
    }

    // Scramble power-up: knock every piece sideways out of line (and reshuffle the
    // depths a little) for player `pi`. The offsets ease back to zero over `dur`
    // seconds; until then the view can't line up, so a snap attempt fails.
    scramble(pi, rng, dur = 8) {
      if (this.state !== STATE.SCATTERED) return;
      for (const part of this.parts) {
        const base = part.sv[pi];
        let dir;
        {
          const z = rng() * 2 - 1, a = rng() * Math.PI * 2, r = Math.sqrt(1 - z * z);
          dir = [r * Math.cos(a), z * 0.6, r * Math.sin(a)];
        }
        let mag = lerp(1.4, 2.6, rng());
        let off = [0, 0, 0];
        for (let t = 0; t < 16; t++) {
          const o = V3.scale(dir, mag * (1 - t * 0.055));
          if (part.corners.every((c) => this.validPoint(V3.add(this.toWorld(c, base), o)))) { off = o; break; }
        }
        part.offBase[pi] = off;
        part.drift[pi] = null; // restart drifting from wherever it ends up
      }
      this.scr[pi] = { t: dur, dur };
      for (const part of this.parts) { part.off[pi] = part.offBase[pi].slice(); this.refreshPart(part, pi); }
    }

    isScrambled(pi) {
      return !!this.scr[pi];
    }

    startMerge(playerIndex, game) {
      this.state = STATE.MERGING;
      this.t = 0;
      this.glow = 1;
      this.foundBy = playerIndex;
      POV.events.emit('snap', { puzzle: this, player: game.players[playerIndex] });
    }

    // Player gave up on this object: its pieces pop away and it never counts as found.
    forfeit() {
      if (this.state !== STATE.SCATTERED) return;
      this.state = STATE.GONE;
      for (const part of this.parts) {
        POV.Particles.burst({ pos: this.originAt(part.sv[0]), n: 14, color: [0.55, 0.55, 0.6], speed: [0.3, 1.6], life: [0.5, 1.0], size: [0.05, 0.12], gravity: -1, drag: 1.2, spread: 0.5 });
      }
    }

    startFly(game) {
      this.state = STATE.FLYING;
      this.t = 0;
      this.slot = game.reserveSlot();
      const shelf = this.room.shelf;
      this.flyFrom = this.group.pos.slice();
      this.flyTo = shelf ? shelf.slotPosition(this.slot) : this.flyFrom.slice();
      this.slotScale = shelf ? shelf.slotSize / this.extent : 1;
      this.flyTo[1] -= this.minOffsetY * this.slotScale;
      const n = V3.normalize([this.back[0], 0, this.back[2]]);
      const f = shelf ? shelf.facing : n;
      let a = Math.atan2(f[0], f[2]) - Math.atan2(n[0], n[2]);
      while (a > Math.PI) a -= 2 * Math.PI;
      while (a < -Math.PI) a += 2 * Math.PI;
      this.spinTo = a;
    }

    // ---------------------------------------------------------------------
    // Rendering
    // ---------------------------------------------------------------------

    partModelAt(s, off) {
      const o = this.originAt(s);
      return M4.chain(M4.translation(off ? V3.add(o, off) : o), this.basis, M4.scaling(this.scale * s));
    }

    // vi = index of the player whose view is being drawn; fx = that player's active
    // power-up effects (slow drift tint, X-ray lens), see powerups.js.
    drawOpaque(r, time, vi = 0, fx = {}) {
      const st = this.state;
      if (st === STATE.SCATTERED || st === STATE.MERGING) {
        const e = st === STATE.MERGING ? easeInOut(this.t) : 0;
        const pulse = 0.35 + 0.25 * Math.sin(time * 7);
        const chill = fx.slow > 0 ? 0.5 + 0.5 * Math.sin(time * 3) : 0;
        for (const part of this.parts) {
          const s = lerp(part.sv[vi], 1, e);
          const off = V3.scale(part.off[vi], 1 - e);
          let glow = st === STATE.MERGING ? 0.8 * (1 - e) + 0.1 : this.glowV[vi] * pulse;
          let emissive = V3.scale(part.color, glow);
          if (st === STATE.SCATTERED) {
            if (fx.xray > 0) emissive = V3.add(emissive, V3.scale(part.color, 0.55 + 0.2 * Math.sin(time * 5)));
            if (chill) emissive = V3.add(emissive, [0.04 + 0.05 * chill, 0.14 + 0.1 * chill, 0.2 + 0.1 * chill]);
            if (this.scr[vi]) emissive = V3.add(emissive, [0.35 * Math.abs(Math.sin(time * 19 + part.k)), 0.02, 0.05]);
          }
          r.draw(r.partMesh(this.shapeKey, this.shape, part.k), this.partModelAt(s, off), {
            color: part.color, emissive, spec: 0.35, shininess: 40,
          });
        }
        return;
      }
      if (st === STATE.GONE) return;
      const gr = this.group;
      const m = M4.chain(M4.translation(gr.pos), M4.rotationY(gr.spin), M4.scaling(gr.scale), this.basis, M4.scaling(this.scale));
      const em = st === STATE.COLLECTED ? 0.06 : 0.12;
      for (const part of this.parts) {
        r.draw(r.partMesh(this.shapeKey, this.shape, part.k), m, {
          color: part.color, emissive: V3.scale(part.color, em), spec: 0.45, shininess: 48,
        });
      }
    }

    drawTransparent(r, vi = 0, fx = {}, time = 0) {
      if (this.state !== STATE.SCATTERED && this.state !== STATE.MERGING) return;
      const e = this.state === STATE.MERGING ? easeInOut(this.t) : 0;
      const scattered = this.state === STATE.SCATTERED;
      for (const d of this.decoys) {
        const m = M4.chain(M4.translation(d.pos), M4.rotationY(d.spin), M4.rotationX(d.tilt), M4.scaling(d.size * (1 - 0.6 * e)));
        // X-ray lens: junk pieces turn into faint grey ghosts so the real ones stand out.
        const xr = scattered && fx.xray > 0;
        r.draw(r.partMesh('__decoy', POV.DECOY_SHAPE, d.k), m, {
          color: xr ? [0.5, 0.5, 0.55] : d.color, alpha: xr ? 0.14 : 1 - e, spec: 0.3,
        });
      }
      if (!scattered) return;
      // Silhouette hint: a dark ghost of the finished object where it will form.
      if (fx.silhouette > 0 && fx.silTarget === this.index) {
        const a = 0.32 + 0.12 * Math.sin(time * 4);
        for (const part of this.parts) {
          r.draw(r.partMesh(this.shapeKey, this.shape, part.k), this.partModelAt(1), {
            color: [0.05, 0.08, 0.2], emissive: [0.0, 0.12, 0.3], alpha: a, spec: 0,
          });
        }
      }
      // Hint beacon: a column of light standing on the spot that solves this puzzle.
      if (fx.beacon > 0 && fx.beaconTarget === this.index) {
        const gy = this.eye[1] - POV.EYE_HEIGHT;
        const a = 0.22 + 0.1 * Math.sin(time * 5);
        r.draw(r.meshes.cube, M4.chain(M4.translation([this.eye[0], gy + 3, this.eye[2]]), M4.scaling([0.3, 6, 0.3])), {
          color: [1, 0.85, 0.4], emissive: [0.9, 0.7, 0.2], alpha: a, spec: 0,
        });
        r.draw(r.meshes.cube, M4.chain(M4.translation([this.eye[0], gy + 0.03, this.eye[2]]), M4.scaling([1.3 + 0.15 * Math.sin(time * 4), 0.04, 1.3 + 0.15 * Math.sin(time * 4)])), {
          color: [1, 0.85, 0.4], emissive: [0.9, 0.7, 0.2], alpha: 0.45, spec: 0,
        });
      }
    }
  }

  Puzzle.STATE = STATE;
  Puzzle.DEFAULT_GEN = DEFAULT_GEN;
  POV.Puzzle = Puzzle;
})();
