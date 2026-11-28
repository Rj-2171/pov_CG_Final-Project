// levels.js — 3 levels: Level 1 has 2 rooms, Levels 2 and 3 have 4 rooms each.
// Every room hides 2 objects. Coordinates are meters, y is up; a room spans
// x in [-w/2, w/2], z in [-d/2, d/2]. The door is always on the north wall
// (z = -d/2); the player enters from the south.
//
// platforms: solid boxes from the floor up to height h (walkable tops)
// ramps:     wedges rising from 0 to h toward `dir` ('+x' | '-x' | '+z' | '-z')
// puzzles:   eye = [x, z] where the player must stand (eye height comes from
//            the surface there), target = [x, y, z] where the object forms.
// gen:       difficulty tuning, merged over DEFAULT_GEN in puzzle.js
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  function room(def) {
    return {
      room: { w: 18, d: 18, h: 8 },
      spawn: { pos: [0, 0, 7], yaw: 0 },
      door: { x: 0 },
      shelf: { x: 5, y: 2.0, length: 3 },
      platforms: [],
      ramps: [],
      tint: [1, 1, 1],
      ...def,
    };
  }

  POV.LEVELS = [
    {
      name: 'Level 1',
      seed: 101,
      gen: { decoys: 0, tolerance: 0.035 },
      rooms: [
        room({
          name: 'Warm-up',
          door: { x: 0 }, shelf: { x: -5, y: 2.0, length: 3 },
          puzzles: [
            { shape: 'heart', eye: [-3, 4], target: [-5, 2.6, -3] },
            { shape: 'star', eye: [4, 3], target: [5, 2.8, -4] },
          ],
        }),
        room({
          name: 'The Balcony',
          tint: [0.95, 0.98, 1.05],
          door: { x: 2 }, shelf: { x: 6, y: 2.0, length: 3 },
          platforms: [{ x: -6, z: -5.5, w: 5, d: 6, h: 2.0 }],
          ramps: [{ x: -6, z: -0.5, w: 2.5, d: 4, h: 2.0, dir: '-z' }],
          puzzles: [
            { shape: 'arrow', eye: [6, 4], target: [4, 2.8, -4] },
            { shape: 'house', eye: [-6, -6], target: [1, 3.6, -5] }, // from the platform
          ],
        }),
      ],
    },
    {
      name: 'Level 2',
      seed: 202,
      gen: { decoys: 2, tolerance: 0.03 },
      rooms: [
        room({
          name: 'Aquarium',
          tint: [0.92, 1.0, 1.05],
          door: { x: 2 }, shelf: { x: -5, y: 2.0, length: 3 },
          puzzles: [
            { shape: 'fish', eye: [-5, 5], target: [-1, 2.5, -3] },
            { shape: 'tree', eye: [5, -1], target: [-1, 3.0, 4] },
          ],
        }),
        room({
          name: 'Night Room',
          tint: [0.9, 0.92, 1.05],
          door: { x: -2 }, shelf: { x: -6, y: 2.0, length: 3 },
          platforms: [{ x: 5.5, z: -4, w: 6, d: 7, h: 2.4 }],
          ramps: [{ x: 5.5, z: 1.5, w: 2.5, d: 4, h: 2.4, dir: '-z' }],
          puzzles: [
            { shape: 'key', eye: [6, -5], target: [-2, 3.8, -4] }, // from the platform
            { shape: 'moon', eye: [-4, 5], target: [-6, 3.0, -1] },
          ],
        }),
        room({
          name: 'Launch Pad',
          tint: [1.05, 1.0, 0.95],
          door: { x: 5 }, shelf: { x: -5, y: 2.0, length: 3 },
          puzzles: [
            { shape: 'bolt', eye: [-5, -3], target: [2, 3.0, -6] },
            { shape: 'rocket', eye: [4, 5], target: [-3, 3.2, 6.5] },
          ],
        }),
        room({
          name: 'Music Hall',
          tint: [1.05, 0.97, 1.0],
          door: { x: 3 }, shelf: { x: 6.5, y: 2.0, length: 3 },
          platforms: [{ x: -5.5, z: -6, w: 6, d: 5, h: 2.6 }],
          ramps: [{ x: -5.5, z: -1.25, w: 2.5, d: 4.5, h: 2.6, dir: '-z' }],
          puzzles: [
            { shape: 'note', eye: [-6, -7], target: [2, 4.2, -3] }, // from the platform
            { shape: 'smiley', eye: [3, 5], target: [-3, 2.8, 3] },
          ],
        }),
      ],
    },
    {
      name: 'Level 3',
      seed: 303,
      gen: { decoys: 3, tolerance: 0.025 },
      rooms: [
        room({
          name: 'Harbor',
          tint: [0.95, 1.0, 1.05],
          door: { x: 4 }, shelf: { x: 7, y: 2.0, length: 3 },
          puzzles: [
            { shape: 'cg', eye: [-5, 3], target: [2, 3.0, -3] },
            { shape: 'boat', eye: [6, 5], target: [-2, 3.0, 6] },
          ],
        }),
        room({
          name: 'Twin Towers',
          tint: [1.0, 0.97, 0.93],
          door: { x: 0 }, shelf: { x: -2.5, y: 2.0, length: 3 },
          platforms: [
            { x: -6, z: -3, w: 5, d: 6, h: 2.2 },
            { x: 6, z: -5, w: 5, d: 6, h: 3.0 },
          ],
          ramps: [
            { x: -6, z: 2, w: 2.5, d: 4, h: 2.2, dir: '-z' },
            { x: 6, z: 0.5, w: 2.5, d: 5, h: 3.0, dir: '-z' },
          ],
          puzzles: [
            { shape: 'icecream', eye: [-6, -4], target: [0, 4.0, 2] }, // from the west platform
            { shape: 'umbrella', eye: [6, -6], target: [-1, 5.0, -6] }, // from the east platform
          ],
        }),
        room({
          name: 'Workshop',
          tint: [1.05, 1.02, 0.95],
          door: { x: 0 }, shelf: { x: 5.5, y: 2.0, length: 3 },
          puzzles: [
            { shape: 'bulb', eye: [-5, 5], target: [4, 3.2, 4] },
            { shape: 'diamond', eye: [5, -2], target: [-4, 3.0, -5] },
          ],
        }),
        room({
          name: 'Garden Stage',
          tint: [0.95, 1.05, 0.95],
          door: { x: -7 }, shelf: { x: 0, y: 3.8, length: 3 },
          platforms: [{ x: 0, z: -6.5, w: 8, d: 4, h: 2.8 }],
          ramps: [{ x: 6, z: -6.5, w: 4, d: 2.5, h: 2.8, dir: '-x' }],
          puzzles: [
            { shape: 'apple', eye: [0, -5.5], target: [5, 3.8, 1] }, // from the stage
            { shape: 'mushroom', eye: [-7, 2], target: [1, 2.8, 6] },
          ],
        }),
      ],
    },
  ];
})();
