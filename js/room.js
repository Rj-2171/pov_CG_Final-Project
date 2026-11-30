// room.js — the level geometry: floor, walls, ceiling, platforms (multiple
// elevations), ramps between them, and the collection shelf. Also answers
// collision / height queries for the player and for falling objects.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const { M4 } = POV;
  const V3s = (v, k) => [v[0] * k, v[1] * k, v[2] * k];

  class Room {
    constructor(level) {
      this.level = level;
      this.w = level.room.w;
      this.d = level.room.d;
      this.h = level.room.h;
      this.halfW = this.w / 2;
      this.halfD = this.d / 2;

      // Walkable surfaces. Each has a footprint and heightAt(x, z).
      this.surfaces = [];
      for (const p of level.platforms || []) {
        this.surfaces.push({
          kind: 'platform', def: p,
          minX: p.x - p.w / 2, maxX: p.x + p.w / 2,
          minZ: p.z - p.d / 2, maxZ: p.z + p.d / 2,
          heightAt: () => p.h,
        });
      }
      for (const r of level.ramps || []) {
        const minX = r.x - r.w / 2, maxX = r.x + r.w / 2;
        const minZ = r.z - r.d / 2, maxZ = r.z + r.d / 2;
        const t = {
          '-z': (x, z) => (maxZ - z) / r.d,
          '+z': (x, z) => (z - minZ) / r.d,
          '+x': (x) => (x - minX) / r.w,
          '-x': (x) => (maxX - x) / r.w,
        }[r.dir];
        this.surfaces.push({
          kind: 'ramp', def: r, minX, maxX, minZ, maxZ,
          heightAt: (x, z) => r.h * Math.max(0, Math.min(1, t(x, z))),
        });
      }

      const s = level.shelf;
      const nSlots = (level.puzzles || []).length || 1;
      const shelfZ = -this.halfD + 0.45;
      this.shelf = s
        ? {
            ...s,
            z: shelfZ,
            facing: [0, 0, 1],
            slots: nSlots,
            // y = top of the pedestal; objects are lifted so their bottom rests here
            slotPosition(i) {
              const step = s.length / nSlots;
              return [s.x - s.length / 2 + (i + 0.5) * step, s.y + 0.23, shelfZ + 0.1];
            },
            slotSize: Math.min(1.2, s.length / nSlots - 0.2),
          }
        : null;

      // Door on the north wall; opens when the room's objects are all found.
      this.door = { x: 0, w: 1.6, h: 2.6, ...(level.door || {}) };
      this.doorOpen = false;
      this.doorT = 0;
      this.tint = level.tint || [1, 1, 1];
    }

    openDoor() {
      this.doorOpen = true;
    }

    update(dt) {
      if (this.doorOpen) this.doorT = Math.min(1, this.doorT + dt / 1.2);
    }

    // True when a player standing at pos walks into the open doorway.
    atDoor(pos) {
      return (
        this.doorOpen && this.doorT > 0.6 &&
        Math.abs(pos[0] - this.door.x) < this.door.w / 2 &&
        pos[2] < -this.halfD + 0.7 && pos[1] < 0.3
      );
    }

    inside(s, x, z) {
      return x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ;
    }

    // Highest surface height at (x, z), ignoring where you came from.
    topAt(x, z) {
      let h = 0;
      for (const s of this.surfaces) if (this.inside(s, x, z)) h = Math.max(h, s.heightAt(x, z));
      return h;
    }

    // Highest surface at (x, z) that is not above y (for falling objects).
    surfaceBelow(x, z, y) {
      let h = 0;
      for (const s of this.surfaces) {
        if (!this.inside(s, x, z)) continue;
        const hs = s.heightAt(x, z);
        if (hs <= y + 1e-3) h = Math.max(h, hs);
      }
      return h;
    }

    // Support for feet at height y, allowing a step-up of `step`.
    support(x, z, y, step) {
      let h = 0, blocked = false;
      for (const s of this.surfaces) {
        if (!this.inside(s, x, z)) continue;
        const hs = s.heightAt(x, z);
        if (hs <= y + step) h = Math.max(h, hs);
        else blocked = true;
      }
      return { h, blocked };
    }

    samples(x, z, r) {
      return [[x, z], [x + r, z], [x - r, z], [x, z + r], [x, z - r]];
    }

    canStand(x, z, y, r, step) {
      if (Math.abs(x) > this.halfW - r || Math.abs(z) > this.halfD - r) return false;
      for (const [sx, sz] of this.samples(x, z, r)) if (this.support(sx, sz, y, step).blocked) return false;
      return true;
    }

    groundUnder(x, z, y, r, step) {
      let g = 0;
      for (const [sx, sz] of this.samples(x, z, r)) {
        const s = this.support(sx, sz, y, step);
        if (!s.blocked) g = Math.max(g, s.h);
      }
      return g;
    }

    isSolid(p) {
      for (const s of this.surfaces) if (this.inside(s, p[0], p[2]) && p[1] < s.heightAt(p[0], p[2])) return true;
      return false;
    }

    inBounds(p, margin) {
      return (
        Math.abs(p[0]) <= this.halfW - margin &&
        Math.abs(p[2]) <= this.halfD - margin &&
        p[1] >= margin && p[1] <= this.h - margin
      );
    }

    clampToRoom(p, margin) {
      return [
        Math.max(-this.halfW + margin, Math.min(this.halfW - margin, p[0])),
        Math.max(margin, Math.min(this.h - margin, p[1])),
        Math.max(-this.halfD + margin, Math.min(this.halfD - margin, p[2])),
      ];
    }

    // opts.fade < 1 makes walls, ceiling and platforms see-through (X-ray lens power-up).
    draw(r, opts = {}) {
      const A = opts.fade === undefined ? 1 : opts.fade;
      const { w, d, h } = this;
      const T = M4.translation, S = M4.scaling;
      const tex = r.tex;
      const floorOpts = { tex: tex.floor, triplanar: true, triScale: 0.5, spec: 0.15, shininess: 24 };
      const tint = this.tint;
      const wallOpts = { tex: tex.wall, triplanar: true, triScale: 0.25, spec: 0.05, shininess: 8, color: tint, alpha: A };
      const woodOpts = { tex: tex.wood, triplanar: true, triScale: 0.5, spec: 0.2, shininess: 20 };
      const solidOpts = { ...woodOpts, alpha: A };

      r.draw(r.meshes.plane, M4.chain(T([0, 0, 0]), S([w, 1, d])), floorOpts);
      r.draw(r.meshes.plane, M4.chain(T([0, h, 0]), M4.rotationX(Math.PI), S([w, 1, d])), {
        ...wallOpts, color: [0.92 * tint[0], 0.92 * tint[1], 0.95 * tint[2]],
      });
      r.draw(r.meshes.plane, M4.chain(T([0, h / 2, -d / 2]), M4.rotationX(Math.PI / 2), S([w, 1, h])), wallOpts);
      r.draw(r.meshes.plane, M4.chain(T([0, h / 2, d / 2]), M4.rotationX(-Math.PI / 2), S([w, 1, h])), wallOpts);
      r.draw(r.meshes.plane, M4.chain(T([w / 2, h / 2, 0]), M4.rotationZ(Math.PI / 2), S([h, 1, d])), {
        ...wallOpts, color: [0.95 * tint[0], 0.93 * tint[1], 0.9 * tint[2]],
      });
      r.draw(r.meshes.plane, M4.chain(T([-w / 2, h / 2, 0]), M4.rotationZ(-Math.PI / 2), S([h, 1, d])), {
        ...wallOpts, color: [0.95 * tint[0], 0.93 * tint[1], 0.9 * tint[2]],
      });

      // Baseboard trim so the walls read as walls.
      const trim = { color: [0.35, 0.32, 0.3], spec: 0.1 };
      r.draw(r.meshes.cube, M4.chain(T([0, 0.1, -d / 2 + 0.03]), S([w, 0.2, 0.06])), trim);
      r.draw(r.meshes.cube, M4.chain(T([0, 0.1, d / 2 - 0.03]), S([w, 0.2, 0.06])), trim);
      r.draw(r.meshes.cube, M4.chain(T([w / 2 - 0.03, 0.1, 0]), S([0.06, 0.2, d])), trim);
      r.draw(r.meshes.cube, M4.chain(T([-w / 2 + 0.03, 0.1, 0]), S([0.06, 0.2, d])), trim);

      for (const p of this.level.platforms || []) {
        r.draw(r.meshes.cube, M4.chain(T([p.x, p.h / 2, p.z]), S([p.w, p.h, p.d])), solidOpts);
        // dark edge strip on top so elevations are easy to read
        r.draw(r.meshes.cube, M4.chain(T([p.x, p.h + 0.02, p.z]), S([p.w + 0.04, 0.04, p.d + 0.04])), {
          color: [0.3, 0.2, 0.12], spec: 0.1, alpha: A,
        });
      }

      const rot = { '-z': 0, '+z': Math.PI, '+x': -Math.PI / 2, '-x': Math.PI / 2 };
      for (const rp of this.level.ramps || []) {
        const alongX = rp.dir === '+x' || rp.dir === '-x';
        const sc = alongX ? [rp.d, rp.h, rp.w] : [rp.w, rp.h, rp.d];
        r.draw(r.meshes.wedge, M4.chain(T([rp.x, 0, rp.z]), M4.rotationY(rot[rp.dir]), S(sc)), solidOpts);
      }

      // Door: frame + panel that slides up, glowing doorway behind it.
      {
        const dr = this.door, zw = -d / 2;
        const frame = { color: [0.25, 0.22, 0.2], spec: 0.2 };
        r.draw(r.meshes.cube, M4.chain(T([dr.x - dr.w / 2 - 0.1, dr.h / 2, zw + 0.08]), S([0.2, dr.h, 0.16])), frame);
        r.draw(r.meshes.cube, M4.chain(T([dr.x + dr.w / 2 + 0.1, dr.h / 2, zw + 0.08]), S([0.2, dr.h, 0.16])), frame);
        r.draw(r.meshes.cube, M4.chain(T([dr.x, dr.h + 0.1, zw + 0.08]), S([dr.w + 0.4, 0.2, 0.16])), frame);
        const e = this.doorT;
        r.draw(r.meshes.cube, M4.chain(T([dr.x, dr.h / 2, zw + 0.015]), S([dr.w, dr.h, 0.02])), {
          color: [1, 1, 1], emissive: [0.9 * e, 0.95 * e, 1.0 * e], spec: 0,
        });
        if (e < 1) {
          const lift = e * dr.h;
          const hgt = dr.h - lift;
          r.draw(r.meshes.cube, M4.chain(T([dr.x, lift + hgt / 2, zw + 0.06]), S([dr.w, hgt, 0.08])), {
            ...woodOpts, color: [0.7, 0.55, 0.45],
          });
        }
        const lamp = this.doorOpen ? [0.2, 1.0, 0.4] : [1.0, 0.25, 0.2];
        r.draw(r.meshes.cube, M4.chain(T([dr.x, dr.h + 0.45, zw + 0.1]), S([0.3, 0.18, 0.12])), {
          color: lamp, emissive: V3s(lamp, 0.8), spec: 0.5,
        });
      }

      if (this.shelf) {
        const s = this.shelf;
        const shelfOpts = { ...woodOpts, color: [0.8, 0.7, 0.6] };
        r.draw(r.meshes.cube, M4.chain(T([s.x, s.y, s.z]), S([s.length, 0.15, 0.9])), shelfOpts);
        for (let i = 0; i < s.slots; i++) {
          const sp = s.slotPosition(i);
          r.draw(r.meshes.cube, M4.chain(T([sp[0], s.y + 0.15, sp[2]]), S([0.6, 0.15, 0.6])), {
            color: [0.25, 0.25, 0.28], spec: 0.5, shininess: 64,
          });
        }
        for (const bx of [s.x - s.length / 2 + 0.3, s.x + s.length / 2 - 0.3]) {
          r.draw(r.meshes.cube, M4.chain(T([bx, s.y - 0.45, s.z]), S([0.12, 0.8, 0.8])), shelfOpts);
        }
      }
    }
  }

  POV.Room = Room;
})();
