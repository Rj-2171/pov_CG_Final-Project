# Vantage Point

A two-player forced-perspective puzzle game written in plain WebGL2 / GLSL (no third-party libraries).
Each room hides 2 objects. Every object is split into 3 pieces floating at different depths, so from
almost every angle they look like unrelated shapes. From one hidden viewpoint they line up into the object
(a heart, a rocket, a key…). Find the viewpoint, the pieces snap together, the object drops and flies to the
room's shelf. Find both objects to open the door to the next room.

| Level | Rooms | Objects | Parts per object | Decoys per object | Snap tolerance |
|---|---|---|---|---|---|
| 1 | 1 | 2 | 3 | 0 | 0.035 |
| 2 | 2 | 4 | 3 | 2 | 0.030 |
| 3 | 3 | 6 | 3 | 3 | 0.025 |

CSC 561, Program 5 (final project), NCSU.

## Running

Open `index.html` in Chrome or Firefox. No server or build step is needed, since all textures are
generated in code. (Running a local server such as `python3 -m http.server` also works.)

URL options:

| Option | Effect |
|---|---|
| `?level=2` | start on level 2 |
| `?debug=1` | debug keys: **T** teleports to the next unsolved viewpoint, **N** skips to the next room / level |

## Controls (player 1)

| Key | Action |
|---|---|
| Click | capture the mouse for looking (Esc releases it) |
| W A S D | walk |
| Arrow keys | turn left/right, look up/down |
| Shift | slow walk, for fine alignment |
| V | switch between first-person and third-person orbit view |
| Mouse wheel or + / - | third-person orbit distance |

## File layout

```
index.html          page + HUD markup, loads scripts in order
css/style.css       HUD styling
js/math.js          vec3 / mat4 (column-major), easing, seeded RNG
js/events.js        event bus (POV.events.on / emit)
js/gl.js            WebGL2 context, shader program, mesh (VAO) helpers
js/geometry.js      unit cube, plane, wedge (ramp); ear-clipping triangulation + extrusion of outlines
js/textures.js      procedural canvas textures (floor, wall, wood, block)
js/shaders.js       Blinn-Phong shader (directional + point light, texture, emissive, fog)
js/renderer.js      draws a view (viewport + camera); split screen = one view per player
js/shapes.js        20 objects (12 used in levels), each 3 parts of 2D outlines + SVG checklist icons
js/levels.js        3 levels → rooms (platforms, ramps, door, shelf, 2 puzzles each), tuning
js/room.js          room geometry + collision / height queries          [Component 1]
js/input.js         keyboard + pointer-lock mouse
js/player.js        movement, first/third-person cameras, avatar        [Component 1]
js/puzzle.js        forced-perspective construction                     [Component 2]
                    alignment, snap, drop, fly to shelf                 [Component 3]
js/hud.js           found count, per-room checklist with icons, "getting closer" meter, messages
js/main.js          game object (POV.game), level → room loading, door transitions, main loop
```

## Graphics techniques

**Component 1: scene, cameras, elevations**
- Blinn-Phong lighting with one directional light, one point light and ambient, plus distance fog.
- Procedural textures with triplanar UVs for the room, so textures tile at a real-world scale. Each room has its own wall tint.
- 6 rooms. The 5 rooms in Levels 2–3 have raised platforms (2.0–3.0 m) with ramps, and 6 of the 12 viewpoints are only reachable from a platform.
- A door on the north wall slides open once both objects are found; walking through it loads the next room.
- First-person camera, and a third-person orbit camera around an avatar. The orbit's pitch and distance are
  limited (maximum camera height about 3.1 m) so it can't be used to reach the raised viewpoints from the floor.

**Component 2: forced-perspective construction**
- Every object is defined as exactly 3 parts made of 2D outlines (heart: two lobes + the point; house: body, roof, door…).
  Some parts are cut from one outline with a straight-line polygon clip.
  The outlines are triangulated by ear clipping and extruded into thin 3D slabs. The same outlines become the HUD icons.
- Each puzzle has a hidden solution eye **E** and a target point. The finished object faces E and its size
  scales with distance, so every object fills about the same share of the screen.
- Each part is scaled by `s` about E: every point P goes to `E + s·(P − E)`. This is a homothety about E, so
  its perspective projection from E doesn't change. Parts alternate near / far / near: near (`s ∈ [0.45, 0.72]`) and
  far (`s ∈ [1.4, 2.1]`), so from anywhere else they look clearly separated. A sample is rejected if any
  corner of the part would end up inside a wall, the floor, the ceiling or a platform.
- In levels 2–3, decoy pieces float near the parts. They're placed so that, seen from E, they fall outside the object's outline.

**Component 3: alignment, snap and collect**
- Every frame, each player's view-projection matrix projects 5 sample points per part (the center and 4
  corners), at both the scattered and the finished position. The mean NDC distance between the two,
  divided by the object's on-screen size, is the alignment error. It is zero only at E.
- A snap happens when the error is under the level's tolerance, the camera is within 0.7 m of E, and the
  view stays aligned for 0.2 s. That gives a snap radius of about 0.4–0.7 m. The parts glow and pulse as the
  error falls, and the HUD's "getting closer" meter shows the same value.
- Snap sequence: the parts move along their view rays back to depth 1 and merge into the object while the
  decoys fade out. The object falls under gravity, bounces with restitution 0.45, then flies along an arc
  while scaling down and rotating to face the room. It lands on the room's shelf, and its HUD icon fills in with color.

## Hooks for Parts 4–6 (scoring, two players, power-ups, physics, effects, sound)

Everything is available on `window.POV`. Add your scripts in `index.html` **before** `main.js`.

```js
// Events
POV.events.on('snap',          ({ puzzle, player }) => {});    // viewpoint found
POV.events.on('merged',        ({ puzzle }) => {});
POV.events.on('bounce',        ({ puzzle, speed }) => {});     // landing sound
POV.events.on('collected',     ({ puzzle, player, count, total, roomIndex, levelIndex }) => {}); // scoring
POV.events.on('levelStart',    ({ level, index }) => {});
POV.events.on('roomStart',     ({ room, index, level }) => {});
POV.events.on('roomComplete',  ({ room, index }) => {});    // door opens (unless last room)
POV.events.on('levelComplete', ({ level, index }) => {});
POV.events.on('viewChanged',   ({ player, mode }) => {});

// State
POV.game.players          // Player objects (pos, yaw, pitch, mode, speedScale)
POV.game.puzzles          // puzzles in the CURRENT room: .state, .glow (0..1), .err, .name, .parts[].s
POV.game.addPlayer({ name: 'Player 2', color: [1, .4, .3], controls: POV.CONTROLS.p2, useMouse: false });
                          // the viewport layout switches to side-by-side split screen automatically
POV.game.loadLevel(i), POV.game.loadRoom(i)
POV.game.levelCollected, POV.game.levelTotal, POV.game.roomIndex
POV.HUD.message('text', seconds)
```

Notes for teammates:
- **Proximity sound:** read `puzzle.glow` every frame for any puzzle with `state === 'scattered'`.
- **"Scramble opponent" power-up:** for each part, `part.s = puzzle.pickDepth(part, Math.random, Math.random() < 0.5)`, then call `puzzle.refreshPart(part)`.
- **Drifting pieces:** change `part.s` a little each frame, then call `puzzle.refreshPart(part)`. The projection from E stays correct for any `s`.
- **Silhouette hint:** `POV.shapeIcon(key, true)` returns an SVG of the object that you can show bigger on screen.
- **Player acceleration:** `Player.update` sets the speed directly right now. Swap in a velocity with acceleration there; `speedScale` is already there for power-ups.
- **Difficulty / new rooms:** edit `POV.LEVELS` in `js/levels.js`. `gen.decoys`, `gen.tolerance`, `gen.eyeGuard` and `gen.glowRange` control difficulty per level, or per room.
