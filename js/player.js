// player.js — a player: position on the floors/platforms, look direction,
// and two camera modes. 'first' = first-person; 'third' = orbit camera behind
// a small avatar. The orbit is limited (distance + pitch) so it can't be used
// to "fly" up to a viewpoint that requires climbing onto a platform.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const { V3, M4 } = POV;
  const { clamp } = POV.util;

  const EYE_HEIGHT = 1.6;
  const PIVOT_HEIGHT = 1.5; // orbit pivot (avatar head) for third person
  const STEP = 0.5;
  const RADIUS = 0.25;
  const GRAVITY = -18;
  const WALK = 4.0;
  const SLOW = 1.0;
  const TURN = 1.9; // rad/s for arrow-key turning
  const MOUSE_SENS = 0.0025;
  const FOV = (60 * Math.PI) / 180;

  POV.EYE_HEIGHT = EYE_HEIGHT;

  POV.CONTROLS = {
    p1: {
      forward: ['KeyW'], back: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
      turnLeft: ['ArrowLeft'], turnRight: ['ArrowRight'],
      lookUp: ['ArrowUp'], lookDown: ['ArrowDown'],
      slow: ['ShiftLeft', 'ShiftRight'],
      toggleView: ['KeyV'],
      zoomIn: ['Equal'], zoomOut: ['Minus'],
    },
    // Example second-player layout for split screen (Part 5):
    p2: {
      forward: ['KeyI'], back: ['KeyK'], left: ['KeyJ'], right: ['KeyL'],
      turnLeft: ['KeyU'], turnRight: ['KeyO'],
      lookUp: ['KeyY'], lookDown: ['KeyH'],
      slow: ['KeyN'],
      toggleView: ['KeyB'],
      zoomIn: ['BracketRight'], zoomOut: ['BracketLeft'],
    },
  };

  class Player {
    constructor(opts) {
      this.id = opts.id;
      this.name = opts.name || `Player ${opts.id + 1}`;
      this.color = opts.color || [0.2, 0.6, 1.0];
      this.controls = opts.controls || POV.CONTROLS.p1;
      this.useMouse = opts.useMouse !== false;
      this.pos = [0, 0, 0];
      this.yaw = 0;
      this.pitch = 0;
      this.vy = 0;
      this.mode = 'first';
      this.orbitDist = 2.6;
      this.speedScale = 1; // hook for power-ups / physics (Part 5/6)
    }

    respawn(spawn, room) {
      this.pos = spawn.pos.slice();
      this.pos[1] = room.topAt(this.pos[0], this.pos[2]);
      this.yaw = spawn.yaw || 0;
      this.pitch = 0;
      this.vy = 0;
    }

    // Teleport so the eye sits exactly at `eye` looking at `target` (debug).
    placeAtEye(eye, target, room) {
      this.mode = 'first';
      this.pos = [eye[0], room.topAt(eye[0], eye[2]), eye[2]];
      const f = V3.normalize(V3.sub(target, eye));
      this.yaw = Math.atan2(f[0], -f[2]);
      this.pitch = Math.asin(clamp(f[1], -1, 1));
      this.vy = 0;
    }

    pitchLimits() {
      return this.mode === 'first' ? [-1.45, 1.45] : [-0.55, 0.35];
    }

    forward() {
      const cp = Math.cos(this.pitch);
      return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    }

    update(dt, input, room) {
      const c = this.controls;

      if (input.wasPressed(c.toggleView)) {
        this.mode = this.mode === 'first' ? 'third' : 'first';
        POV.events.emit('viewChanged', { player: this, mode: this.mode });
      }

      // Looking: arrow keys always, mouse for players that own it.
      let turn = 0, look = 0;
      if (input.down(c.turnRight)) turn += 1;
      if (input.down(c.turnLeft)) turn -= 1;
      if (input.down(c.lookUp)) look += 1;
      if (input.down(c.lookDown)) look -= 1;
      this.yaw += turn * TURN * dt;
      this.pitch += look * TURN * 0.7 * dt;
      if (this.useMouse) {
        const [mdx, mdy] = input.consumeMouse();
        this.yaw += mdx * MOUSE_SENS;
        this.pitch -= mdy * MOUSE_SENS;
        if (input.wheel) this.orbitDist += input.wheel * 0.25;
      }
      if (input.down(c.zoomIn)) this.orbitDist -= 2 * dt;
      if (input.down(c.zoomOut)) this.orbitDist += 2 * dt;
      this.orbitDist = clamp(this.orbitDist, 1.5, 3.0);
      const [pmin, pmax] = this.pitchLimits();
      this.pitch = clamp(this.pitch, pmin, pmax);

      // Walking on the horizontal plane, relative to yaw.
      let mx = 0, mz = 0;
      if (input.down(c.forward)) mz += 1;
      if (input.down(c.back)) mz -= 1;
      if (input.down(c.right)) mx += 1;
      if (input.down(c.left)) mx -= 1;
      if (mx || mz) {
        const len = Math.hypot(mx, mz);
        const speed = (input.down(c.slow) ? SLOW : WALK) * this.speedScale;
        const f = [Math.sin(this.yaw), -Math.cos(this.yaw)];
        const r = [Math.cos(this.yaw), Math.sin(this.yaw)];
        const dx = ((f[0] * mz + r[0] * mx) / len) * speed * dt;
        const dz = ((f[1] * mz + r[1] * mx) / len) * speed * dt;
        this.tryMove(dx, dz, room);
      }

      // Vertical: stick to the ground when walking, fall with gravity off edges.
      const ground = room.groundUnder(this.pos[0], this.pos[2], this.pos[1], RADIUS, STEP);
      const above = this.pos[1] - ground;
      if (above > 1e-3 && (this.vy !== 0 || above > STEP)) {
        this.vy += GRAVITY * dt;
        this.pos[1] += this.vy * dt;
        if (this.pos[1] <= ground) {
          this.pos[1] = ground;
          this.vy = 0;
        }
      } else {
        this.pos[1] = ground;
        this.vy = 0;
      }
    }

    tryMove(dx, dz, room) {
      const [x, y, z] = this.pos;
      if (room.canStand(x + dx, z + dz, y, RADIUS, STEP)) {
        this.pos[0] += dx; this.pos[2] += dz;
      } else if (room.canStand(x + dx, z, y, RADIUS, STEP)) {
        this.pos[0] += dx;
      } else if (room.canStand(x, z + dz, y, RADIUS, STEP)) {
        this.pos[2] += dz;
      }
    }

    // Camera for rendering AND for alignment checks.
    camera(aspect, room) {
      const fwd = this.forward();
      let eye, target;
      if (this.mode === 'first') {
        eye = [this.pos[0], this.pos[1] + EYE_HEIGHT, this.pos[2]];
        target = V3.add(eye, fwd);
      } else {
        const pivot = [this.pos[0], this.pos[1] + PIVOT_HEIGHT, this.pos[2]];
        eye = room.clampToRoom(V3.sub(pivot, V3.scale(fwd, this.orbitDist)), 0.25);
        const floor = room.topAt(eye[0], eye[2]);
        if (eye[1] < floor + 0.25) eye[1] = floor + 0.25;
        target = pivot;
      }
      const view = M4.lookAt(eye, target, [0, 1, 0]);
      const proj = M4.perspective(FOV, aspect, 0.05, 120);
      return {
        eye, target, view, proj,
        viewProj: M4.multiply(proj, view),
        forward: V3.normalize(V3.sub(target, eye)),
        mode: this.mode,
      };
    }

    // Small avatar: body, head and a visor so you can see which way it faces.
    draw(r) {
      const base = M4.chain(M4.translation(this.pos), M4.rotationY(-this.yaw));
      const body = { color: this.color, spec: 0.3 };
      r.draw(r.meshes.cube, M4.chain(base, M4.translation([0, 0.62, 0]), M4.scaling([0.55, 1.1, 0.32])), body);
      r.draw(r.meshes.cube, M4.chain(base, M4.translation([0, 1.42, 0]), M4.scaling(0.38)), {
        color: [0.95, 0.85, 0.75], spec: 0.2,
      });
      r.draw(r.meshes.cube, M4.chain(base, M4.translation([0, 1.45, -0.19]), M4.scaling([0.3, 0.1, 0.04])), {
        color: [0.1, 0.1, 0.12], spec: 0.8, shininess: 80,
      });
    }
  }

  POV.Player = Player;
})();
