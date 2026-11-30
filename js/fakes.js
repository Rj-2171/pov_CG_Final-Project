// fakes.js — decoy CLUSTERS. A "block cluster" in this game is a group of 3 floating pieces.
// Real clusters line up into an object from one hidden viewpoint (puzzle.js). Fake clusters
// are made of the same kind of colorful pieces but never line up: they are there so a level
// has several clusters to look at (levels.js `gen.fakes` = fake clusters per room), and the
// real ones aren't obvious. Together real + fake clusters give every level at least 6.
//
// They are built from the level seed, so both computers in an online game get the same ones.
// X-ray lens turns them into faint ghosts, like the single decoy pieces.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const { V3, M4 } = POV;
  const { lerp } = POV.util;

  const Fakes = {
    // Returns an array of clusters: { center, pieces: [{ pos, size, k, color, spin, tilt, phase, rate }] }
    build(room, gen, rng, puzzles, roomDef) {
      const want = (gen && gen.fakes) || 0;
      const clusters = [];
      if (!want) return clusters;
      const kinds = POV.DECOY_SHAPE.parts.length;
      const shapeKeys = Object.keys(POV.SHAPES);
      const taken = [];
      for (const pz of puzzles) {
        for (const part of pz.parts) taken.push(part.scatterSamples[0]);
        for (const d of pz.decoys) taken.push(d.pos);
      }
      const spawn = roomDef.spawn.pos;
      const doorX = (roomDef.door && roomDef.door.x) || 0;
      const far = (p, list, min) => list.every((q) => V3.distance(p, q) > min);

      for (let tries = 0; clusters.length < want && tries < 600; tries++) {
        const x = (rng() * 2 - 1) * (room.halfW - 2);
        const z = (rng() * 2 - 1) * (room.halfD - 2);
        const ground = room.topAt(x, z);
        const y = ground + lerp(1.9, 4.6, rng());
        const c = [x, y, z];
        if (y > room.h - 1.2) continue;
        if (Math.hypot(x - spawn[0], z - spawn[2]) < 3) continue;
        if (Math.abs(x - doorX) < 2.5 && z < -room.halfD + 3) continue;
        if (!far(c, taken, 2.4) || !far(c, clusters.map((k) => k.center), 3.2)) continue;
        const pieces = [];
        for (let i = 0; i < 3; i++) {
          const a = rng() * Math.PI * 2, r = lerp(0.45, 1.2, rng());
          const pos = [x + Math.cos(a) * r, y + (rng() * 2 - 1) * 0.7, z + Math.sin(a) * r];
          const sh = POV.SHAPES[shapeKeys[Math.floor(rng() * shapeKeys.length)]];
          pieces.push({
            pos, size: lerp(0.65, 1.05, rng()), k: Math.floor(rng() * kinds),
            color: sh.parts[Math.floor(rng() * sh.parts.length)].color,
            spin: rng() * Math.PI * 2, tilt: (rng() - 0.5) * 1.2, phase: rng() * 6.28, rate: lerp(0.15, 0.5, rng()),
          });
        }
        if (!pieces.every((p) => room.inBounds(p.pos, 0.6) && !room.isSolid(p.pos))) continue;
        clusters.push({ center: c, pieces });
      }
      return clusters;
    },

    draw(r, clusters, time, xray) {
      for (const cl of clusters) {
        for (const d of cl.pieces) {
          const bob = Math.sin(time * 0.9 + d.phase) * 0.08;
          const m = M4.chain(
            M4.translation([d.pos[0], d.pos[1] + bob, d.pos[2]]),
            M4.rotationY(d.spin + time * d.rate), M4.rotationX(d.tilt), M4.scaling(d.size));
          r.draw(r.partMesh('__decoy', POV.DECOY_SHAPE, d.k), m, {
            color: xray ? [0.5, 0.5, 0.55] : d.color, alpha: xray ? 0.14 : 1, spec: 0.3,
          });
        }
      }
    },
  };

  POV.Fakes = Fakes;
})();
