# POV

A two-player forced-perspective puzzle game written in plain WebGL2 / GLSL (no third-party libraries).
Each room hides 2 objects. Every object is split into 3 pieces floating at different depths, so from
almost every angle they look like unrelated shapes. From one hidden viewpoint they line up into the object
(a heart, a rocket, a key…). Find the viewpoint, snap the pieces together, and the object drops and flies to the
room's shelf. Find both objects to open the door to the next room.

| Level | Rooms | Objects | Parts per object | Decoys per object | Snap tolerance | Pieces drift |
|---|---|---|---|---|---|---|
| 1 | 1 | 2 | 3 | 0 | 0.035 | no |
| 2 | 2 | 4 | 3 | 2 | 0.030 | slowly |
| 3 | 3 | 6 | 3 | 3 | 0.025 | faster, farther |

CSC 561, Program 5 (final project), NCSU.

## Running

**Just open `index.html`** in Chrome, Edge, Firefox or Safari. No server, no install, no build step: all textures are
generated in code and all sounds are synthesized, so there are no asset files to load.

URL options:

| Option | Effect |
|---|---|
| `?level=2` | start on level 2 |
| `?debug=1` | debug keys: **T** teleports to the next unsolved viewpoint, **N** skips to the next room / level (not online) |

### Game modes

| Mode | How |
|---|---|
| 1 Player | one full-screen view |
| 2 Players, one computer | split screen, shared keyboard (player 1 also has the mouse) |
| 2 Players, **two computers** | online, each player has a full-screen view; no server (see below) |

### Two computers without a server

Browsers can talk to each other directly (WebRTC). Normally a "signaling server" introduces them. Here:

1. **Host:** menu → *2 Players · two computers* → **Get a 6-digit code** → tell your friend the number.
2. **Friend:** same menu → *I'm joining* → type the 6 digits → **Join**.
3. Both screens say *Connected!* → host presses **Start game**.

How the 6 digits work: a WebRTC handshake is ~650 characters, so it can't fit in 6 digits. The handshake is parked for a few seconds
on free public MQTT brokers (HiveMQ, EMQX and Mosquitto, all at once: the host publishes to every one it can reach and the friend listens on every one it can reach, so the two only need one in common) under a topic named after the code, using the small built-in
client in `js/relay.js` (no library). It is removed as soon as the two browsers connect, and the game itself never goes through it.
The code is only guessable for the seconds the host is waiting; anyone who guessed it first would be the one to join.

**No outside service at all:** if the short code doesn't work (e.g. a network blocks WebSockets to those brokers), open the
*"Short code not working?"* section on either screen and swap two long codes (~650 characters each) through any chat app:
host **Create invite code** → friend pastes it, **Create reply code** → host pastes the reply, **Connect**.

Both of you just need the game open: either each person opens their own copy of `index.html` (same version), or you
both open the same hosted link (see Deploying). Everything is peer-to-peer; the rooms are built from the same level
seeds on both computers, so only small messages are sent (pose ~15×/s, snaps, pickups, scrambles, door opens).

Notes and limits:
- The *public STUN* checkbox (on by default) lets the browsers discover their public address when you are on
  **different networks**. Only Google/Cloudflare STUN is contacted, and only for that address lookup, never game data. On the same
  Wi-Fi you can untick it for zero outside contact. After creating a code the screen tells you whether an internet route was found.
- There is no TURN relay (that would need a server). A small share of networks (strict campus Wi-Fi with client isolation,
  symmetric NATs) can't be connected directly. If *Connection failed* appears, try the other person as host, switch Wi-Fi/hotspot,
  or play on the same network.
- The host decides who snapped first if both players snap at the same moment.
- The online game can't pause (the other player is still playing). Closing one browser shows *Your friend disconnected* on the other.

### Deploying

The game is plain static files, so any static host works: **GitHub Pages** (repo → Settings → Pages → deploy from branch `main`, folder `/`),
Netlify Drop, Cloudflare Pages, or a shared folder/zip. All paths are relative, and WebRTC works from `https://` pages and from `file://`.
Nothing needs to run on a server.

## Controls

| | Player 1 | Player 2 (split screen) |
|---|---|---|
| Move | W A S D | I J K L |
| Look | mouse (click to capture, Esc releases) or arrow keys | U / O turn, Y / H look up / down |
| **Snap** | **Space** or **left click** | **Enter** |
| Use power-up | E | ; |
| Hint beam | Q | ' |
| Slow walk | Shift | N |
| First / third person | V | B |
| Third-person zoom | wheel or + / − | [ / ] |
| Pause · mute | Esc or P · M | |
| Give up on a room | X, pressed twice (see Trophy Room) | |

On the level-complete card, **Enter** skips the countdown.
## File layout

```
index.html          page, HUD markup and screens, loads scripts in order
css/style.css       HUD, per-player overlays, screen effects, menus
js/math.js          vec3 / mat4 (column-major), easing, seeded RNG
js/events.js        event bus (POV.events.on / emit), full event list
js/gl.js            WebGL2 context, shader program, mesh (VAO) helpers
js/geometry.js      unit cube, plane, wedge (ramp); ear-clipping triangulation + extrusion of outlines
js/textures.js      procedural canvas textures (floor, wall, wood, block)
js/shaders.js       Blinn-Phong shader (directional + point light, texture, emissive, fog)
js/renderer.js      draws a view (viewport + camera); split screen = one view per player
js/shapes.js        20 objects (12 used in levels), each 3 parts of 2D outlines + SVG checklist icons
js/levels.js        3 levels -> rooms (platforms, ramps, door, shelf, 2 puzzles each), difficulty tuning
js/room.js          room geometry + collision / height queries          [Component 1]
js/input.js         keyboard + pointer-lock mouse
js/player.js        movement (accel/decel), cameras, avatar, remote players [Components 1, 6]
js/puzzle.js        forced-perspective construction                     [Component 2]
                    alignment, snap, drop, fly to shelf                 [Component 3]
                    per-player depths, drift, scramble                  [Components 5, 6]
js/audio.js         synthesized sound effects                           [Component 6]
js/particles.js     GPU particle system + effects                       [Component 6]
js/net.js           WebRTC peer-to-peer; 6-digit or long copy/paste codes [Component 5, online]
js/relay.js         tiny MQTT-over-WebSocket client for the 6-digit code handshake
js/scoring.js       score, focus (lives), hints, dazed                  [Component 4]
js/powerups.js      gems, 5 power-ups, scramble projectile              [Component 5]
js/fakes.js         fake (decoy) block clusters, so every level has 6+ clusters
js/trophy.js        the Trophy Room after the last level                [Extra credit]
js/hud.js           checklist, scoreboard, per-player bars and screen effects
js/screens.js       menu, online connect, pause, level complete, win    [Component 4]
js/main.js          game object (POV.game): modes, states, loop, online sync
```

## Graphics techniques (components 1–3)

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
- **Fake clusters** (`fakes.js`): groups of 3 colorful pieces that never line up (`gen.fakes` per room). Real clusters + fake
  clusters give every level at least 6 block clusters: Level 1 has 2 real + 4 fake, Level 2 has 4 real + 2 fake, Level 3 has 6 real + 3 fake.
  They come from the level seed, so both computers see the same ones, and the X-ray lens fades them like other decoys.

**Component 3: alignment, snap and collect**
- Every frame, each player's view-projection matrix projects 5 sample points per part (the center and 4
  corners), at both the scattered and the finished position. The mean NDC distance between the two,
  divided by the object's on-screen size, is the alignment error. It is zero only at E.
- A snap succeeds when the error is under the level's tolerance and the camera is within 0.7 m of E (a snap radius of about 0.4–0.7 m).
  The parts glow and pulse as the error falls, and the HUD's "getting closer" meter shows the same value.
- Snap sequence: the parts move along their view rays back to depth 1 and merge into the object while the
  decoys fade out. The object falls under gravity, bounces with restitution 0.45, then flies along an arc
  while scaling down and rotating to face the room. It lands on the room's shelf, and its HUD icon fills in with color.

## Components 4–6 (levels, two players + power-ups, physics / effects / sound)

### Component 4: levels, scoring, lives (`scoring.js`, `screens.js`, `hud.js`, `levels.js`)
- **3 levels of increasing difficulty:** more pieces on screen (2 → 4 → 6 objects of 3 pieces each, i.e. 6 → 12 → 18 pieces), more decoys (0 → 2 → 3 per object), tighter
  tolerance (0.035 → 0.03 → 0.025), and **drifting pieces** from level 2 (`gen.drift`, `gen.driftTime` in `levels.js`).
- **Manual snap.** Pieces no longer snap by themselves: press **Snap** when the view lines up.
  Aligned → merge. Close but wrong → a *failed attempt*, **−1 focus**. Far away → nothing happens (free).
- **Score** per object = (100 + time bonus − hint penalty) × level multiplier. Time bonus is 150 − 1.25 per second since your
  last find (or room start). Each hint used costs 40. Minimum 30. Multiplier 1.0 / 1.25 / 1.5.
- **Focus meter = lives** (3 pips). It drains slowly over time (0.015 / 0.02 / 0.025 per second by level), a failed snap costs 1,
  and **+1 focus every 400 points**. At 0 you are **dazed** for 5 s (40% speed, can't snap, −25 points), then restart with 1 focus.
- **Hints:** **Q** lights a beam over the nearest hidden viewpoint for 6 s (12 s cooldown) and costs points on your next find.
- **Screens/HUD:** start menu (mode + starting level + controls), pause (Esc / P: resume, restart level, quit), level-complete summary,
  win screen (winner = most objects, then score), collection checklist, scoreboard with both players' score / objects / focus,
  per-player bar (score, focus, held power-up, active effects, "getting closer" meter, snap prompt).

### Component 5: two players and power-ups (`powerups.js`, `main.js`, `puzzle.js`)
- **Split screen:** each player has their own camera, projection, viewport and HUD. Each player also sees **their own copy of the
  pieces' depths** (`part.sv[player]`), so drifting and scrambling only affect the player they target. Both compete for the same objects.
- **5 power-ups.** Glowing gems float in each room (4 per room, respawn after 18 s); walk into one to hold it (one at a time),
  press *use*:

  | Power-up | Effect (visual) | Sound |
  |---|---|---|
  | Silhouette hint | dark ghost of the nearest object where it will form + big silhouette panel, 8 s | rising shimmer |
  | Slow drift | your drifting pieces crawl (×0.15), frosty tint + motes, 10 s | descending whoosh |
  | X-ray lens | walls/platforms see-through on a dark backdrop, decoys fade, real pieces glow, purple lens, 8 s | sci-fi hum |
  | Scramble | **thrown** (gravity arc) at your rival; if it lands within 3.2 m their pieces are knocked 1.4–2.6 m out of line and ease back over 8 s, so they can't snap meanwhile | whoosh + boom (victim: glitch) |
  | Focus refill | focus to full, cures dazed, golden sparkles | rising arpeggio |

  *Scramble* only appears in two-player games, and *Slow drift* only on levels where pieces drift.

### Component 6: physics, effects, sound (`player.js`, `particles.js`, `audio.js`, `powerups.js`, `puzzle.js`)
- **Smooth camera/movement:** walking has acceleration (14 m/s²) and deceleration (18 m/s²); arrow-key turning, look and third-person
  zoom ease in and out; screen shake (focus loss, scramble) is applied to what is drawn but never to the alignment test.
- **Drifting pieces** move with ease-in/ease-out legs, so they speed up and slow down (`Puzzle.updateDrift`). Each piece's allowed depth
  range is precomputed so a drifting piece never leaves the room. The solution stays solvable: from the hidden eye every depth projects the same.
- **Gravity:** the merged object falls and bounces (existing), and the scramble projectile follows a gravity arc (−9.8 m/s²) and explodes on walls, floor, platforms or near a player.
- **Particles** (GPU point sprites, additive, 3000 max): burst on snap, bigger flash on merge, dust on bounces, shelf sparkle,
  power-up rings, scramble explosion, X-ray / slow motes, level-complete confetti.
- **Sounds** (Web Audio, synthesized): getting close (pings that speed up and rise in pitch as alignment improves, panned per player),
  snap, merge, bounce, collect, power-up pickup, one distinct sound per power-up, explosion, being scrambled, failed snap, losing focus,
  gaining focus, hint, finishing a level, winning. **M** mutes.

## Extra credit: the Trophy Room (`trophy.js`)

After the last object of the last level, a small room opens. All 12 objects in the game have a framed spot on its walls
(Levels 1–2 on the left, Level 3 on the right, each plinth has a band in its level's color):

- objects you **collected** stand there solid and colored, in the color of the player who found them (gold in single player), slowly swaying;
- objects you **missed** show only as a **dark shadow outline**;
- the room fills in one object at a time (pop-in with sparkles and a sound), with a progress bar for how many you collected;
- look straight at a frame to see its name, level and room, and who found it.

Walk through the door (or press **Enter**) to get the results screen (it also shows the trophy count). The Trophy Room works in all modes; online,
each player can walk around and see the other.

Because the door only opens when a room is finished, a room can be **given up on** to leave objects unfound: press **X twice** (within 3 s) or use
*Give up on this room* in the pause menu. The unfound objects vanish, score nothing, and become shadows in the Trophy Room. Online, either player's skip applies to both.

For screenshots or a demo video: open `index.html?trophy=7` to go straight into the Trophy Room with 7 objects collected (any number 0–12; add `&mode=local2` for two players).

## How online play stays in sync

- Both computers build the same rooms from the level seeds (`mulberry32`), so nothing about the level is sent. Gems are the same type
  everywhere for the same reason.
- ~15×/s each computer sends its player's pose, score, focus and held item (unreliable channel); events go on a reliable channel:
  `claim` / `snap` (the host arbitrates who snapped first), `room` (door), `pk` (gem taken), `throw` / `scr` (scramble).
- Each computer simulates its own player; the other player is an avatar that glides toward the last received pose. Alignment, focus,
  drift and scrambles of *your* view are computed locally, so the connection's latency never affects your own aiming.

## Hooks (`window.POV`)

```js
POV.events.on('snap',          ({ puzzle, player }) => {});    // viewpoint found
POV.events.on('collected',     ({ puzzle, player, count, total, roomIndex, levelIndex }) => {});
// ...full list in js/events.js

POV.game.players          // Player objects (pos, yaw, pitch, mode, local, stun)
POV.game.puzzles          // puzzles in the CURRENT room: .state, .glowV[player], .errV[player], .name
POV.game.start({ mode: 'single' | 'local2' | 'online', level, slot })
POV.game.loadLevel(i), POV.game.loadRoom(i)
POV.Scoring.stats[playerIndex]        // score, found, focus, hints, stun
POV.Powerups.held[playerIndex], POV.Powerups.fx[playerIndex]
POV.HUD.message('text', seconds), POV.HUD.playerMessage(playerIndex, 'text')
POV.Particles.burst({ pos, n, color, speed, life, size, gravity })
POV.Audio.play('snap')
```

Per-player piece state (Component 5/6): `part.sv[p]` is player `p`'s depth factor, `part.off[p]` their scramble offset; after changing
them call `puzzle.refreshPart(part, p)`. `part.s` is the construction depth (both players start from it).

Tuning: edit `POV.LEVELS` in `js/levels.js` (`gen.decoys`, `gen.fakes`, `gen.tolerance`, `gen.drift`, `gen.driftTime`, `gen.eyeGuard`, `gen.glowRange`)
and the constants at the top of `js/scoring.js` and `js/powerups.js`.
