// textures.js — procedural textures drawn on 2D canvases (no image files to
// load, so the game also runs straight from file:// without a server).
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  function make(gl, size, draw) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    draw(ctx, size);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  }

  function speckle(ctx, s, n, alpha) {
    for (let i = 0; i < n; i++) {
      const v = Math.random() < 0.5 ? 0 : 255;
      ctx.fillStyle = `rgba(${v},${v},${v},${alpha * Math.random()})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
  }

  function drawFloor(ctx, s) {
    const h = s / 2;
    const cols = ['#d9d5cc', '#b9b3a8'];
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        ctx.fillStyle = cols[(x + y) % 2];
        ctx.fillRect(x * h, y * h, h, h);
      }
    speckle(ctx, s, 2500, 0.12);
    ctx.strokeStyle = '#8a8478';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(i * h, 0); ctx.lineTo(i * h, s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * h); ctx.lineTo(s, i * h); ctx.stroke();
    }
  }

  function drawWall(ctx, s) {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#ece8df');
    g.addColorStop(1, '#ddd7cb');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, 1500, 0.06);
    ctx.strokeStyle = '#c8c0b2';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, s - 2, s - 2);
    ctx.beginPath(); ctx.moveTo(s / 2, 0); ctx.lineTo(s / 2, s); ctx.stroke();
  }

  function drawWood(ctx, s) {
    const planks = 4, ph = s / planks;
    for (let i = 0; i < planks; i++) {
      const shade = 180 + Math.floor(Math.random() * 30);
      ctx.fillStyle = `rgb(${shade + 20},${shade - 30},${shade - 90})`;
      ctx.fillRect(0, i * ph, s, ph);
      ctx.strokeStyle = 'rgba(90,50,20,0.18)';
      ctx.lineWidth = 1;
      for (let k = 0; k < 6; k++) {
        ctx.beginPath();
        const y0 = i * ph + Math.random() * ph;
        for (let x = 0; x <= s; x += 8) ctx.lineTo(x, y0 + Math.sin(x * 0.05 + k) * 3);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(60,35,15,0.55)';
      ctx.fillRect(0, i * ph, s, 2);
    }
  }

  function drawBlock(ctx, s) {
    const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.1, s / 2, s / 2, s * 0.75);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#e6e6e6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#b4b4b4';
    ctx.lineWidth = s * 0.08;
    ctx.strokeRect(s * 0.04, s * 0.04, s * 0.92, s * 0.92);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = s * 0.02;
    ctx.strokeRect(s * 0.11, s * 0.11, s * 0.78, s * 0.78);
  }

  POV.Textures = {
    create(gl) {
      return {
        white: make(gl, 4, (c, s) => { c.fillStyle = '#fff'; c.fillRect(0, 0, s, s); }),
        floor: make(gl, 256, drawFloor),
        wall: make(gl, 256, drawWall),
        wood: make(gl, 256, drawWood),
        block: make(gl, 128, drawBlock),
      };
    },
  };
})();
