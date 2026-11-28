// gl.js — thin helpers over raw WebGL2: context, shader programs, meshes.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const ATTR = { aPos: 0, aNormal: 1, aUV: 2 };

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Shader compile error:\n' + log);
    }
    return sh;
  }

  POV.GL = {
    ATTR,

    init(canvas) {
      const gl = canvas.getContext('webgl2', { antialias: true });
      if (!gl) throw new Error('WebGL2 is not supported in this browser.');
      return gl;
    },

    program(gl, vsSrc, fsSrc) {
      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vsSrc));
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
      for (const [name, loc] of Object.entries(ATTR)) gl.bindAttribLocation(prog, loc, name);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error('Program link error:\n' + gl.getProgramInfoLog(prog));
      }
      const u = {};
      const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(prog, i);
        u[info.name] = gl.getUniformLocation(prog, info.name);
      }
      return { prog, u };
    },

    // geo = { positions:[], normals:[], uvs:[], indices:[] }
    mesh(gl, geo) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = (data, loc, size) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      };
      buf(geo.positions, ATTR.aPos, 3);
      buf(geo.normals, ATTR.aNormal, 3);
      buf(geo.uvs, ATTR.aUV, 2);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(geo.indices), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      const count = geo.indices.length;
      return {
        vao,
        count,
        draw() {
          gl.bindVertexArray(vao);
          gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
        },
      };
    },
  };
})();
