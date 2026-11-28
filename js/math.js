// math.js — small vector / 4x4 matrix library (column-major, OpenGL style).
// Written by hand so the project uses no third-party graphics libraries.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const V3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    length: (a) => Math.hypot(a[0], a[1], a[2]),
    normalize: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    lerp: (a, b, t) => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ],
    distance: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  };

  const M4 = {
    identity() {
      const m = new Float32Array(16);
      m[0] = m[5] = m[10] = m[15] = 1;
      return m;
    },

    // Returns a * b
    multiply(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          o[c * 4 + r] =
            a[r] * b[c * 4] +
            a[4 + r] * b[c * 4 + 1] +
            a[8 + r] * b[c * 4 + 2] +
            a[12 + r] * b[c * 4 + 3];
        }
      }
      return o;
    },

    // Multiply any number of matrices left to right: chain(A,B,C) = A*B*C
    chain(...ms) {
      let out = ms[0];
      for (let i = 1; i < ms.length; i++) out = M4.multiply(out, ms[i]);
      return out;
    },

    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2);
      const nf = 1 / (near - far);
      const m = new Float32Array(16);
      m[0] = f / aspect;
      m[5] = f;
      m[10] = (far + near) * nf;
      m[11] = -1;
      m[14] = 2 * far * near * nf;
      return m;
    },

    lookAt(eye, center, up) {
      const z = V3.normalize(V3.sub(eye, center));
      let x = V3.cross(up, z);
      if (V3.length(x) < 1e-6) x = [1, 0, 0];
      x = V3.normalize(x);
      const y = V3.cross(z, x);
      const m = new Float32Array(16);
      m[0] = x[0]; m[4] = x[1]; m[8] = x[2];
      m[1] = y[0]; m[5] = y[1]; m[9] = y[2];
      m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
      m[12] = -V3.dot(x, eye);
      m[13] = -V3.dot(y, eye);
      m[14] = -V3.dot(z, eye);
      m[15] = 1;
      return m;
    },

    translation(t) {
      const m = M4.identity();
      m[12] = t[0]; m[13] = t[1]; m[14] = t[2];
      return m;
    },

    scaling(s) {
      const m = M4.identity();
      if (typeof s === 'number') s = [s, s, s];
      m[0] = s[0]; m[5] = s[1]; m[10] = s[2];
      return m;
    },

    rotationX(a) {
      const c = Math.cos(a), s = Math.sin(a), m = M4.identity();
      m[5] = c; m[6] = s; m[9] = -s; m[10] = c;
      return m;
    },

    rotationY(a) {
      const c = Math.cos(a), s = Math.sin(a), m = M4.identity();
      m[0] = c; m[2] = -s; m[8] = s; m[10] = c;
      return m;
    },

    rotationZ(a) {
      const c = Math.cos(a), s = Math.sin(a), m = M4.identity();
      m[0] = c; m[1] = s; m[4] = -s; m[5] = c;
      return m;
    },

    // Rotation matrix whose columns are the given (orthonormal) axes.
    fromBasis(x, y, z) {
      const m = M4.identity();
      m[0] = x[0]; m[1] = x[1]; m[2] = x[2];
      m[4] = y[0]; m[5] = y[1]; m[6] = y[2];
      m[8] = z[0]; m[9] = z[1]; m[10] = z[2];
      return m;
    },

    // m * [p, 1] -> [x, y, z, w]
    transformPoint4(m, p) {
      const x = p[0], y = p[1], z = p[2];
      return [
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
        m[3] * x + m[7] * y + m[11] * z + m[15],
      ];
    },

    // Inverse-transpose of the upper 3x3 (for transforming normals).
    normalMatrix(m) {
      const a00 = m[0], a01 = m[4], a02 = m[8];
      const a10 = m[1], a11 = m[5], a12 = m[9];
      const a20 = m[2], a21 = m[6], a22 = m[10];
      const c00 = a11 * a22 - a12 * a21;
      const c01 = -(a10 * a22 - a12 * a20);
      const c02 = a10 * a21 - a11 * a20;
      const c10 = -(a01 * a22 - a02 * a21);
      const c11 = a00 * a22 - a02 * a20;
      const c12 = -(a00 * a21 - a01 * a20);
      const c20 = a01 * a12 - a02 * a11;
      const c21 = -(a00 * a12 - a02 * a10);
      const c22 = a00 * a11 - a01 * a10;
      const det = a00 * c00 + a01 * c01 + a02 * c02 || 1;
      const o = new Float32Array(9);
      // column-major: o[col*3 + row] = C[row][col] / det
      o[0] = c00 / det; o[1] = c10 / det; o[2] = c20 / det;
      o[3] = c01 / det; o[4] = c11 / det; o[5] = c21 / det;
      o[6] = c02 / det; o[7] = c12 / det; o[8] = c22 / det;
      return o;
    },
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const easeOutBack = (t) => {
    const c1 = 1.4, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  // Seeded RNG so every level is laid out the same way each run (good for demos).
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  POV.V3 = V3;
  POV.M4 = M4;
  POV.util = { clamp, lerp, easeInOut, easeOutBack, mulberry32 };
})();
