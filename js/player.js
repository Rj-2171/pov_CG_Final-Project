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
  const ACCEL = 14;  // m/s^2 speeding up to the target walk speed
  const DECEL = 18;  // m/s^2 slowing down when keys are released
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
      snap: ['Space'],        // (left mouse click also snaps)
      use: ['KeyE'],          // use the held power-up
      hint: ['KeyQ'],         // light beacon over the nearest hidden viewpoint (costs points)
    },
    // Second-player layout for split screen on one keyboard:
    p2: {
      forward: ['KeyI'], back: ['KeyK'], left: ['KeyJ'], right: ['KeyL'],
      turnLeft: ['KeyU'], turnRight: ['KeyO'],
      lookUp: ['KeyY'], lookDown: ['KeyH'],
      slow: ['KeyN'],
      toggleView: ['KeyB'],
      zoomIn: ['BracketRight'], zoomOut: ['BracketLeft'],
      snap: ['Enter'],
      use: ['Semicolon'],
      hint: ['Quote'],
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
      this.orbitTarget = 2.6;
      this.speedScale = 1; // hook for power-ups / physics
      this.local = opts.local !== false; // false = driven by the network (other computer)
      this.vel = [0, 0];       // horizontal velocity (x, z): walking accelerates and decelerates
      this.turnVel = 0;        // smoothed key-turn rates
      this.lookVel = 0;
      this.stun = 0;           // seconds of "dazed" left (set by scoring when focus runs out)
      this.shake = 0;          // camera shake amount, decays on its own
      this.act = { snap: false, use: false, hint: false };
      this.net = null;         // latest network pose for remote players
    }

    respawn(spawn, room) {
      this.pos = spawn.pos.slice();
      this.pos[1] = room.topAt(this.pos[0], this.pos[2]);
      this.yaw = spawn.yaw || 0;
      this.pitch = 0;
      this.vy = 0;
      this.vel = [0, 0];
      this.turnVel = this.lookVel = 0;
      if (this.net) this.net.pos = this.pos.slice();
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

      // One-shot actions for the game loop (snap / power-up / hint).
      this.act.snap = input.wasPressed(c.snap) || (this.useMouse && input.clicks > 0);
      this.act.use = input.wasPressed(c.use);
      this.act.hint = input.wasPressed(c.hint);

      // Looking: arrow keys ease in and out; the mouse is applied directly.
      let turn = 0, look = 0;
      if (input.down(c.turnRight)) turn += 1;
      if (input.down(c.turnLeft)) turn -= 1;
      if (input.down(c.lookUp)) look += 1;
      if (input.down(c.lookDown)) look -= 1;
      const kt = 1 - Math.exp(-dt * 9);
      this.turnVel += (turn * TURN - this.turnVel) * kt;
      this.lookVel += (look * TURN * 0.7 - this.lookVel) * kt;
      this.yaw += this.turnVel * dt;
      this.pitch += this.lookVel * dt;
      if (this.useMouse) {
        const [mdx, mdy] = input.consumeMouse();
        this.yaw += mdx * MOUSE_SENS;
        this.pitch -= mdy * MOUSE_SENS;
        if (input.wheel) this.orbitTarget += input.wheel * 0.25;
      }
      if (input.down(c.zoomIn)) this.orbitTarget -= 2 * dt;
      if (input.down(c.zoomOut)) this.orbitTarget += 2 * dt;
      this.orbitTarget = clamp(this.orbitTarget, 1.5, 3.0);
      this.orbitDist += (this.orbitTarget - this.orbitDist) * (1 - Math.exp(-dt * 8)); // smooth zoom
      const [pmin, pmax] = this.pitchLimits();
      this.pitch = clamp(this.pitch, pmin, pmax);

      // Walking: the target velocity comes from the keys, and the real velocity
      // accelerates toward it (and decelerates to a stop), so movement eases in and out.
      let mx = 0, mz = 0;
      if (input.down(c.forward)) mz += 1;
      if (input.down(c.back)) mz -= 1;
      if (input.down(c.right)) mx += 1;
      if (input.down(c.left)) mx -= 1;
      let wx = 0, wz = 0;
      if (mx || mz) {
        const len = Math.hypot(mx, mz);
        const speed = (input.down(c.slow) ? SLOW : WALK) * this.speedScale * (this.stun > 0 ? 0.4 : 1);
        const f = [Math.sin(this.yaw), -Math.cos(this.yaw)];
        const r = [Math.cos(this.yaw), Math.sin(this.yaw)];
        wx = ((f[0] * mz + r[0] * mx) / len) * speed;
        wz = ((f[1] * mz + r[1] * mx) / len) * speed;
      }
      const dvx = wx - this.vel[0], dvz = wz - this.vel[1];
      const dl = Math.hypot(dvx, dvz);
      if (dl > 1e-6) {
        const k = Math.min(1, ((mx || mz ? ACCEL : DECEL) * dt) / dl);
        this.vel[0] += dvx * k;
        this.vel[1] += dvz * k;
      }
      if (Math.hypot(this.vel[0], this.vel[1]) < 1e-3 && !(mx || mz)) this.vel = [0, 0];
      if (this.vel[0] || this.vel[1]) this.tryMove(this.vel[0] * dt, this.vel[1] * dt, room);

      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 1.6);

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

    // Pose to send to the other computer.
    poseForNet() {
      return { p: this.pos.map((v) => +v.toFixed(3)), y: +this.yaw.toFixed(3), pt: +this.pitch.toFixed(3), m: this.mode === 'first' ? 0 : 1 };
    }

    // A player on the other computer: glide toward the last pose we received.
    setNetPose(msg) {
      if (!this.net) this.net = { pos: msg.p.slice(), yaw: msg.y, pitch: msg.pt };
      this.net.pos = msg.p; this.net.yaw = msg.y; this.net.pitch = msg.pt;
      this.mode = msg.m ? 'third' : 'first';
    }

    updateRemote(dt) {
      if (!this.net) return;
      const k = 1 - Math.exp(-dt * 14);
      for (let i = 0; i < 3; i++) this.pos[i] += (this.net.pos[i] - this.pos[i]) * k;
      let dy = this.net.yaw - this.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * k;
      this.pitch += (this.net.pitch - this.pitch) * k;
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
      const viewProj = M4.multiply(proj, view);
      // Shake is only applied to what is drawn, never to the alignment test.
      let renderViewProj = viewProj;
      if (this.shake > 0.001) {
        const a = Math.min(1, this.shake) * 0.12;
        const dist = V3.distance(eye, target) || 1;
        const t2 = V3.add(target, [(Math.random() - 0.5) * a * dist, (Math.random() - 0.5) * a * dist, (Math.random() - 0.5) * a * dist]);
        renderViewProj = M4.multiply(proj, M4.lookAt(eye, t2, [0, 1, 0]));
      }
      return {
        eye, target, view, proj, viewProj, renderViewProj,
        forward: V3.normalize(V3.sub(target, eye)),
        mode: this.mode,
        playerIndex: this.id,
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
