// renderer.js — owns the GL state, meshes, textures and draws one "view"
// (one viewport + one camera). Split screen = call beginView() once per player.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const { M4 } = POV;

  const DEFAULT_LIGHTING = {
    ambient: [0.32, 0.32, 0.36],
    lightDir: [0.35, 0.85, 0.4],
    lightColor: [0.75, 0.72, 0.68],
    pointPos: [0, 8.5, 0],
    pointColor: [0.55, 0.5, 0.45],
    fogColor: [0.86, 0.84, 0.8],
    fogDensity: 0.012,
    clearColor: [0.86, 0.84, 0.8],
  };

  class Renderer {
    constructor(gl) {
      this.gl = gl;
      this.shader = POV.GL.program(gl, POV.Shaders.vs, POV.Shaders.fs);
      this.meshes = {
        cube: POV.GL.mesh(gl, POV.Geometry.cube()),
        plane: POV.GL.mesh(gl, POV.Geometry.plane()),
        wedge: POV.GL.mesh(gl, POV.Geometry.wedge()),
      };
      this.tex = POV.Textures.create(gl);
      this.lighting = { ...DEFAULT_LIGHTING };
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
    }

    // Extruded mesh for part k of a shape, built once and cached.
    partMesh(key, shape, k) {
      this.partCache = this.partCache || {};
      const id = key + ':' + k;
      if (!this.partCache[id]) this.partCache[id] = POV.GL.mesh(this.gl, POV.Geometry.extrudePart(shape.parts[k]));
      return this.partCache[id];
    }

    setLighting(overrides) {
      this.lighting = { ...DEFAULT_LIGHTING, ...(overrides || {}) };
    }

    resize(canvas) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.floor(canvas.clientWidth * dpr);
      const h = Math.floor(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { w, h };
    }

    beginFrame(w, h) {
      const gl = this.gl;
      const c = this.lighting.clearColor;
      gl.disable(gl.SCISSOR_TEST);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0.05, 0.05, 0.06, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.clearColor(c[0], c[1], c[2], 1);
    }

    // vp = {x, y, w, h} in pixels; cam = result of Player.camera()
    beginView(vp, cam) {
      const gl = this.gl;
      const L = this.lighting;
      const u = this.shader.u;
      gl.enable(gl.SCISSOR_TEST);
      gl.viewport(vp.x, vp.y, vp.w, vp.h);
      gl.scissor(vp.x, vp.y, vp.w, vp.h);
      if (vp.clear) gl.clearColor(vp.clear[0], vp.clear[1], vp.clear[2], 1); // e.g. dark backdrop for the X-ray lens
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (vp.clear) { const c = this.lighting.clearColor; gl.clearColor(c[0], c[1], c[2], 1); }
      gl.useProgram(this.shader.prog);
      // renderViewProj = viewProj plus screen shake (alignment tests keep using the steady one)
      gl.uniformMatrix4fv(u.uViewProj, false, cam.renderViewProj || cam.viewProj);
      gl.uniform3fv(u.uEye, cam.eye);
      gl.uniform3fv(u.uAmbient, L.ambient);
      gl.uniform3fv(u.uLightDir, L.lightDir);
      gl.uniform3fv(u.uLightColor, L.lightColor);
      gl.uniform3fv(u.uPointPos, L.pointPos);
      gl.uniform3fv(u.uPointColor, L.pointColor);
      gl.uniform3fv(u.uFogColor, L.fogColor);
      gl.uniform1f(u.uFogDensity, L.fogDensity);
      gl.uniform1i(u.uTex, 0);
      gl.activeTexture(gl.TEXTURE0);
    }

    /**
     * Draw a mesh. opts: color, tex, emissive, alpha, triplanar(bool),
     * triScale, shininess, spec
     */
    draw(mesh, model, opts = {}) {
      const gl = this.gl;
      const u = this.shader.u;
      const alpha = opts.alpha === undefined ? 1 : opts.alpha;
      gl.uniformMatrix4fv(u.uModel, false, model);
      gl.uniformMatrix3fv(u.uNormalMat, false, M4.normalMatrix(model));
      gl.uniform3fv(u.uColor, opts.color || [1, 1, 1]);
      gl.uniform3fv(u.uEmissive, opts.emissive || [0, 0, 0]);
      gl.uniform1f(u.uAlpha, alpha);
      gl.uniform1f(u.uTriplanar, opts.triplanar ? 1 : 0);
      gl.uniform1f(u.uTriScale, opts.triScale || 0.5);
      gl.uniform1f(u.uShininess, opts.shininess || 32);
      gl.uniform1f(u.uSpecStrength, opts.spec === undefined ? 0.25 : opts.spec);
      gl.bindTexture(gl.TEXTURE_2D, opts.tex || this.tex.white);
      if (alpha < 1) gl.depthMask(false);
      mesh.draw();
      if (alpha < 1) gl.depthMask(true);
    }
  }

  POV.Renderer = Renderer;
})();
