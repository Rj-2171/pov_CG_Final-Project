// particles.js — Component 6: GPU point-sprite particle system.
// Particles have velocity, gravity and drag, and can bounce on the floor. They are
// drawn as additive soft discs (gl.POINTS) whose size shrinks with distance, once
// per view, so split screen works. Used for: the burst when pieces snap, the flash
// when they merge, dust on bounces, the shelf sparkle, power-up pickup and use
// effects, scramble explosions and level-complete confetti.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const MAX = 3000;
  const STRIDE = 8; // x y z r g b a size

  const VS = `#version 300 es
in vec3 aPos;
in vec4 aCol;
in float aSize;
uniform mat4 uViewProj;
uniform float uScale;
out vec4 vCol;
void main() {
  vec4 p = uViewProj * vec4(aPos, 1.0);
  gl_Position = p;
  vCol = aCol;
  gl_PointSize = clamp(aSize * uScale / max(p.w, 0.1), 1.0, 96.0);
}`;
  const FS = `#version 300 es
precision mediump float;
in vec4 vCol;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
  float a = smoothstep(1.0, 0.15, d);
  outColor = vec4(vCol.rgb * a, vCol.a * a);
}`;

  const rnd = (a, b) => a + (b - a) * Math.random();

  const Particles = {
    n: 0,
    room: null,
    // struct-of-arrays pool
    pos: new Float32Array(MAX * 3),
    vel: new Float32Array(MAX * 3),
    col: new Float32Array(MAX * 3),
    life: new Float32Array(MAX),
    max: new Float32Array(MAX),
    size: new Float32Array(MAX),
    grav: new Float32Array(MAX),
    drag: new Float32Array(MAX),
    bounce: new Uint8Array(MAX),
    verts: new Float32Array(MAX * STRIDE),
    live: 0,

    init(gl) {
      this.gl = gl;
      this.prog = POV.GL.program(gl, VS, FS);
      this.vao = gl.createVertexArray();
      this.buf = gl.createBuffer();
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferData(gl.ARRAY_BUFFER, this.verts.byteLength, gl.DYNAMIC_DRAW);
      const loc = (name) => gl.getAttribLocation(this.prog.prog, name);
      const B = 4;
      gl.enableVertexAttribArray(loc('aPos'));
      gl.vertexAttribPointer(loc('aPos'), 3, gl.FLOAT, false, STRIDE * B, 0);
      gl.enableVertexAttribArray(loc('aCol'));
      gl.vertexAttribPointer(loc('aCol'), 4, gl.FLOAT, false, STRIDE * B, 3 * B);
      gl.enableVertexAttribArray(loc('aSize'));
      gl.vertexAttribPointer(loc('aSize'), 1, gl.FLOAT, false, STRIDE * B, 7 * B);
      gl.bindVertexArray(null);
    },

    clear() { this.n = 0; },

    /**
     * Emit a burst. opts:
     *  pos [x,y,z], n, color [r,g,b] or array of colors, speed [min,max], life [min,max],
     *  size [min,max] (meters), gravity (m/s^2, negative = falls), drag (1/s),
     *  dir [x,y,z] + cone (0..1: how far from dir) for a directed spray, up (extra upward speed),
     *  bounce (true = bounce on the floor), spread (random start offset in meters)
     */
    burst(o) {
      const n = Math.min(o.n || 20, MAX - this.n);
      const colors = Array.isArray(o.color && o.color[0]) ? o.color : [o.color || [1, 1, 1]];
      const [s0, s1] = o.speed || [1, 3];
      const [l0, l1] = o.life || [0.6, 1.2];
      const [z0, z1] = o.size || [0.08, 0.16];
      for (let k = 0; k < n; k++) {
        const i = this.n++;
        // random direction on a sphere, or around o.dir
        const z = rnd(-1, 1), a = rnd(0, Math.PI * 2), r = Math.sqrt(1 - z * z);
        let d = [r * Math.cos(a), z, r * Math.sin(a)];
        if (o.dir) {
          const L = Math.hypot(o.dir[0], o.dir[1], o.dir[2]) || 1;
          const c = o.cone === undefined ? 0.3 : o.cone;
          d = [o.dir[0] / L + d[0] * c, o.dir[1] / L + d[1] * c, o.dir[2] / L + d[2] * c];
          const m = Math.hypot(d[0], d[1], d[2]) || 1;
          d = [d[0] / m, d[1] / m, d[2] / m];
        }
        const sp = rnd(s0, s1);
        const sd = o.spread || 0;
        this.pos[i * 3] = o.pos[0] + rnd(-sd, sd);
        this.pos[i * 3 + 1] = o.pos[1] + rnd(-sd, sd);
        this.pos[i * 3 + 2] = o.pos[2] + rnd(-sd, sd);
        this.vel[i * 3] = d[0] * sp;
        this.vel[i * 3 + 1] = d[1] * sp + (o.up || 0);
        this.vel[i * 3 + 2] = d[2] * sp;
        const c = colors[(Math.random() * colors.length) | 0];
        this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2];
        this.max[i] = this.life[i] = rnd(l0, l1);
        this.size[i] = rnd(z0, z1);
        this.grav[i] = o.gravity === undefined ? -6 : o.gravity;
        this.drag[i] = o.drag === undefined ? 1.2 : o.drag;
        this.bounce[i] = o.bounce ? 1 : 0;
      }
    },

    update(dt) {
      const room = this.room;
      let i = 0;
      while (i < this.n) {
        this.life[i] -= dt;
        if (this.life[i] <= 0) { this.remove(i); continue; }
        const k = Math.max(0, 1 - this.drag[i] * dt);
        const p = i * 3;
        this.vel[p] *= k; this.vel[p + 2] *= k;
        this.vel[p + 1] = this.vel[p + 1] * k + this.grav[i] * dt;
        this.pos[p] += this.vel[p] * dt;
        this.pos[p + 1] += this.vel[p + 1] * dt;
        this.pos[p + 2] += this.vel[p + 2] * dt;
        if (this.bounce[i] && room) {
          const fy = room.topAt(this.pos[p], this.pos[p + 2]) + 0.03;
          if (this.pos[p + 1] < fy) {
            this.pos[p + 1] = fy;
            this.vel[p + 1] = Math.abs(this.vel[p + 1]) * 0.45;
            this.vel[p] *= 0.7; this.vel[p + 2] *= 0.7;
          }
        }
        i++;
      }
      // pack vertices once per frame; every view draws from the same buffer
      const v = this.verts;
      for (let j = 0; j < this.n; j++) {
        const f = this.life[j] / this.max[j];
        const o = j * STRIDE;
        v[o] = this.pos[j * 3]; v[o + 1] = this.pos[j * 3 + 1]; v[o + 2] = this.pos[j * 3 + 2];
        v[o + 3] = this.col[j * 3]; v[o + 4] = this.col[j * 3 + 1]; v[o + 5] = this.col[j * 3 + 2];
        v[o + 6] = Math.min(1, f * 1.6);
        v[o + 7] = this.size[j] * (0.35 + 0.65 * f);
      }
      this.live = this.n;
      if (this.n) {
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, v, 0, this.n * STRIDE);
      }
    },

    remove(i) {
      const last = --this.n;
      if (i === last) return;
      const mv = (arr, w) => { for (let k = 0; k < w; k++) arr[i * w + k] = arr[last * w + k]; };
      mv(this.pos, 3); mv(this.vel, 3); mv(this.col, 3);
      mv(this.life, 1); mv(this.max, 1); mv(this.size, 1); mv(this.grav, 1); mv(this.drag, 1); mv(this.bounce, 1);
    },

    // Draw into the current view (call last: it switches shader programs).
    draw(r, cam, vp) {
      if (!this.live) return;
      const gl = this.gl;
      gl.useProgram(this.prog.prog);
      gl.uniformMatrix4fv(this.prog.u.uViewProj, false, cam.renderViewProj || cam.viewProj);
      gl.uniform1f(this.prog.u.uScale, (vp.h * cam.proj[5]) / 2);
      gl.blendFunc(gl.ONE, gl.ONE); // additive
      gl.depthMask(false);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.POINTS, 0, this.live);
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(r.shader.prog);
    },

    // ---- ready-made effects ------------------------------------------------

    // Pieces snapping together.
    snapBurst(puzzle, playerIndex) {
      puzzle.parts.forEach((part) => {
        const c = part.scatterV[playerIndex][0];
        this.burst({ pos: c, n: 40, color: [part.color, [1, 1, 1]], speed: [1.5, 5], life: [0.5, 1.1], size: [0.06, 0.14], gravity: -3, drag: 1.5 });
      });
    },

    // The merged object flashing into existence.
    mergeFlash(puzzle) {
      const cols = puzzle.parts.map((p) => p.color).concat([[1, 1, 0.8]]);
      this.burst({ pos: puzzle.target, n: 160, color: cols, speed: [2, 7], life: [0.7, 1.4], size: [0.07, 0.18], gravity: -5, drag: 1.1, bounce: true });
    },

    dust(pos, speed) {
      this.burst({ pos: [pos[0], pos[1] + 0.05, pos[2]], n: Math.min(30, 8 + speed * 4), color: [[0.9, 0.85, 0.75], [0.7, 0.65, 0.6]], speed: [0.5, 2], up: 0.6, life: [0.3, 0.7], size: [0.12, 0.25], gravity: -1, drag: 3, spread: 0.3 });
    },

    sparkle(pos, n = 70) {
      this.burst({ pos, n, color: [[1, 0.9, 0.45], [1, 1, 1], [1, 0.7, 0.3]], speed: [1, 4], life: [0.6, 1.3], size: [0.05, 0.12], gravity: -2, drag: 1.4 });
    },

    ring(pos, color, n = 40) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        this.burst({ pos, n: 1, color, dir: [Math.cos(a), 0.15, Math.sin(a)], cone: 0, speed: [2.5, 2.7], life: [0.5, 0.7], size: [0.1, 0.14], gravity: 0, drag: 2 });
      }
    },

    confetti(room, n = 220) {
      const cols = [[1, 0.35, 0.4], [0.35, 0.7, 1], [1, 0.85, 0.3], [0.5, 1, 0.55], [0.85, 0.5, 1]];
      for (let i = 0; i < n; i++) {
        this.burst({
          pos: [rnd(-room.halfW + 1, room.halfW - 1), rnd(room.h - 2, room.h - 0.5), rnd(-room.halfD + 1, room.halfD - 1)],
          n: 1, color: cols, speed: [0, 1.2], life: [2.5, 4], size: [0.07, 0.14], gravity: -2.2, drag: 0.6, bounce: true,
        });
      }
    },

    // Wire the effects to game events.
    bind() {
      const on = POV.events.on;
      on('snap', ({ puzzle, player }) => Particles.snapBurst(puzzle, player ? player.id : 0));
      on('merged', ({ puzzle }) => Particles.mergeFlash(puzzle));
      on('bounce', ({ puzzle, speed }) => {
        const g = puzzle.group;
        Particles.dust([g.pos[0], g.pos[1] + puzzle.minOffsetY, g.pos[2]], speed);
      });
      on('collected', ({ puzzle }) => {
        const g = puzzle.group;
        Particles.sparkle([g.pos[0], g.pos[1] + 0.2, g.pos[2]], 90);
      });
      on('levelComplete', () => { if (POV.game.room) Particles.confetti(POV.game.room); });
      on('roomStart', () => { Particles.n = 0; Particles.room = POV.game.room; });
    },
  };

  POV.Particles = Particles;
})();
