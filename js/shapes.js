// shapes.js — the hidden objects. Each object is made of 3 PARTS; each part
// is one or more flat 2D outlines (simple polygons) in "shape units"
// (roughly -1..1, y up). The same outlines are extruded into 3D meshes
// (geometry.js) and drawn as SVG icons in the HUD checklist.
//   layer: small integer; higher layers sit slightly in front (toward the eye)
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const D2R = Math.PI / 180;

  // ---- 2D outline helpers (all return arrays of [x, y]) -------------------
  function circle(cx, cy, r, n = 40) {
    const p = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    return p;
  }
  function ellipse(cx, cy, rx, ry, n = 40) {
    return circle(0, 0, 1, n).map(([x, y]) => [cx + x * rx, cy + y * ry]);
  }
  function rect(x0, y0, x1, y1) {
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  }
  // Ring segment between radii r0 < r1 from angle a0 to a1 (degrees, CCW).
  function arc(cx, cy, r0, r1, a0, a1, n = 28) {
    const p = [];
    for (let i = 0; i <= n; i++) {
      const a = (a0 + ((a1 - a0) * i) / n) * D2R;
      p.push([cx + Math.cos(a) * r1, cy + Math.sin(a) * r1]);
    }
    for (let i = n; i >= 0; i--) {
      const a = (a0 + ((a1 - a0) * i) / n) * D2R;
      p.push([cx + Math.cos(a) * r0, cy + Math.sin(a) * r0]);
    }
    return p;
  }
  // Circular segment (pie edge closed by the chord), e.g. a half-disc.
  function segment(cx, cy, r, a0, a1, n = 28) {
    const p = [];
    for (let i = 0; i <= n; i++) {
      const a = (a0 + ((a1 - a0) * i) / n) * D2R;
      p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    return p;
  }
  // Full heart outline.
  function heart(n = 72) {
    const p = [];
    for (let i = 0; i < n; i++) {
      const t = (Math.PI * 2 * i) / n;
      const st = Math.sin(t);
      p.push([(16 * st * st * st) / 17,
        (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17 + 0.12]);
    }
    return p;
  }
  // Cut a polygon with a straight line: keep the side where nx*x + ny*y >= d.
  // (Sutherland-Hodgman against one half-plane; every cut used here crosses
  // the outline exactly twice, so each result is a single simple polygon.)
  function clip(poly, nx, ny, d) {
    const out = [];
    const f = ([x, y]) => nx * x + ny * y - d;
    for (let i = 0; i < poly.length; i++) {
      const P = poly[i], Q = poly[(i + 1) % poly.length];
      const fp = f(P), fq = f(Q);
      if (fp >= 0) out.push(P);
      if ((fp >= 0) !== (fq >= 0)) {
        const t = fp / (fp - fq);
        out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]);
      }
    }
    return out;
  }
  // Five-point star outline.
  function star(R = 1, r = 0.42, cy = -0.08) {
    const pts = [];
    for (let k = 0; k < 10; k++) {
      const a = (90 + 36 * k) * D2R;
      const rad = k % 2 === 0 ? R : r;
      pts.push([Math.cos(a) * rad, Math.sin(a) * rad + cy]);
    }
    return pts;
  }
  // Crescent moon (outer half-circle + inner half-ellipse), the band y0..y1.
  function crescentBand(y0, y1, n = 20) {
    const outer = [], inner = [];
    for (let i = 0; i <= n; i++) {
      const y = y0 + ((y1 - y0) * i) / n;
      const w = Math.sqrt(Math.max(0, 1 - y * y));
      outer.push([-w + 0.3, y]);
      inner.push([-0.35 * w + 0.3, y]);
    }
    return outer.concat(inner.reverse());
  }

  const C = {
    red: [0.9, 0.2, 0.28], pink: [0.98, 0.45, 0.55], gold: [0.98, 0.76, 0.15], amber: [0.95, 0.58, 0.1],
    green: [0.25, 0.72, 0.38], dgreen: [0.12, 0.5, 0.26], blue: [0.2, 0.5, 0.95], sky: [0.55, 0.8, 1.0],
    purple: [0.6, 0.38, 0.88], brown: [0.55, 0.33, 0.18], cream: [0.98, 0.92, 0.78], white: [0.96, 0.96, 0.96],
    dark: [0.12, 0.12, 0.15], gray: [0.55, 0.57, 0.6], orange: [0.98, 0.5, 0.15], teal: [0.15, 0.7, 0.7],
    yellow: [1.0, 0.86, 0.2], mint: [0.55, 0.92, 0.75], tan: [0.85, 0.65, 0.4],
  };

  const HEART = heart();
  const STAR = star();
  const BOLT_TOP = [[0.0, 1.0], [0.55, 1.0], [0.12, 0.05], [-0.45, 0.05]];
  const CROWN = [[-0.9, 0.35], [0.9, 0.35], [0.5, 0.8], [-0.5, 0.8]];

  // Every object has exactly 3 parts.
  POV.SHAPES = {
    heart: { name: 'Heart', parts: [
      { color: C.red, layer: 0, prims: [clip(clip(HEART, 0, 1, -0.05), -1, 0, 0)] },
      { color: C.pink, layer: 0, prims: [clip(clip(HEART, 0, 1, -0.05), 1, 0, 0)] },
      { color: [0.78, 0.1, 0.25], layer: 0, prims: [clip(HEART, 0, -1, 0.05)] },
    ] },
    star: { name: 'Star', parts: [
      { color: C.gold, layer: 0, prims: [clip(STAR, 0, 1, 0.05)] },
      { color: C.amber, layer: 0, prims: [clip(clip(STAR, 0, -1, -0.05), -1, 0, 0)] },
      { color: C.yellow, layer: 0, prims: [clip(clip(STAR, 0, -1, -0.05), 1, 0, 0)] },
    ] },
    arrow: { name: 'Arrow', parts: [
      { color: C.dgreen, layer: 1, prims: [[[-0.62, 0.1], [0.62, 0.1], [0, 1]]] },
      { color: C.green, layer: 0, prims: [rect(-0.15, -0.72, 0.15, 0.15)] },
      { color: C.orange, layer: 1, prims: [[[-0.42, -1.0], [0, -0.78], [0.42, -1.0], [0.42, -0.72], [0, -0.48], [-0.42, -0.72]]] },
    ] },
    house: { name: 'House', parts: [
      { color: C.cream, layer: 0, prims: [rect(-0.7, -1, 0.7, 0.1)] },
      { color: C.red, layer: 1, prims: [[[-0.95, 0.05], [0.95, 0.05], [0, 0.95]]] },
      { color: C.brown, layer: 1, prims: [rect(-0.18, -1, 0.18, -0.4)] },
    ] },
    key: { name: 'Key', parts: [
      { color: C.gold, layer: 0, prims: [arc(-0.55, 0, 0.2, 0.42, 25, 335)] },
      { color: C.amber, layer: 0, prims: [rect(-0.16, -0.08, 0.98, 0.08)] },
      { color: C.gold, layer: 0, prims: [rect(0.55, -0.36, 0.68, -0.07), rect(0.8, -0.3, 0.93, -0.07)] },
    ] },
    tree: { name: 'Tree', parts: [
      { color: C.brown, layer: 0, prims: [rect(-0.15, -1, 0.15, -0.45)] },
      { color: C.dgreen, layer: 1, prims: [[[-0.82, -0.5], [0.82, -0.5], [0, 0.35]]] },
      { color: C.green, layer: 2, prims: [[[-0.62, -0.05], [0.62, -0.05], [0, 1]]] },
    ] },
    moon: { name: 'Moon', parts: [
      { color: C.yellow, layer: 0, prims: [crescentBand(0.33, 1)] },
      { color: C.cream, layer: 0, prims: [crescentBand(-0.33, 0.33)] },
      { color: C.gold, layer: 0, prims: [crescentBand(-1, -0.33)] },
    ] },
    bolt: { name: 'Lightning', parts: [
      { color: C.yellow, layer: 0, prims: [clip(BOLT_TOP, 0, 1, 0.52)] },
      { color: C.gold, layer: 0, prims: [clip(BOLT_TOP, 0, -1, -0.52)] },
      { color: C.amber, layer: 1, prims: [[[-0.18, 0.15], [0.45, 0.15], [-0.22, -1.0]]] },
    ] },
    fish: { name: 'Fish', parts: [
      { color: C.teal, layer: 0, prims: [ellipse(-0.15, 0, 0.68, 0.42)] },
      { color: C.blue, layer: 0, prims: [[[0.42, 0], [1.0, 0.48], [1.0, -0.48]]] },
      { color: C.dark, layer: 1, prims: [circle(-0.5, 0.1, 0.08, 20)] },
    ] },
    rocket: { name: 'Rocket', parts: [
      { color: C.white, layer: 0, prims: [rect(-0.25, -0.6, 0.25, 0.45)] },
      { color: C.red, layer: 0, prims: [[[-0.25, 0.45], [0.25, 0.45], [0, 1]]] },
      { color: C.blue, layer: 1, prims: [[[-0.25, -0.6], [-0.25, -0.1], [-0.58, -0.8]], [[0.25, -0.6], [0.58, -0.8], [0.25, -0.1]], circle(0, 0.08, 0.13, 24)] },
    ] },
    note: { name: 'Music Note', parts: [
      { color: C.purple, layer: 1, prims: [ellipse(-0.28, -0.68, 0.32, 0.24)] },
      { color: C.purple, layer: 0, prims: [rect(-0.02, -0.68, 0.1, 0.9)] },
      { color: C.pink, layer: 0, prims: [[[0.1, 0.9], [0.62, 0.45], [0.62, 0.18], [0.1, 0.55]]] },
    ] },
    smiley: { name: 'Smiley', parts: [
      { color: C.yellow, layer: 0, prims: [circle(0, 0, 1, 48)] },
      { color: C.dark, layer: 1, prims: [ellipse(-0.35, 0.3, 0.11, 0.17, 20), ellipse(0.35, 0.3, 0.11, 0.17, 20)] },
      { color: C.dark, layer: 1, prims: [arc(0, 0.05, 0.5, 0.64, 205, 335)] },
    ] },
    cg: { name: 'CG Logo', parts: [
      { color: C.blue, layer: 0, prims: [arc(-0.52, 0, 0.3, 0.48, 45, 315)] },
      { color: C.red, layer: 0, prims: [arc(0.52, 0, 0.3, 0.48, 30, 320)] },
      { color: [0.75, 0.12, 0.2], layer: 1, prims: [rect(0.56, -0.07, 1.0, 0.07)] },
    ] },
    boat: { name: 'Sailboat', parts: [
      { color: C.brown, layer: 0, prims: [[[-0.92, -0.55], [0.92, -0.55], [0.6, -0.95], [-0.6, -0.95]]] },
      { color: C.white, layer: 0, prims: [[[0.05, -0.45], [0.8, -0.45], [0.05, 1.0]]] },
      { color: C.sky, layer: 0, prims: [[[-0.05, -0.45], [-0.05, 0.7], [-0.65, -0.45]]] },
    ] },
    icecream: { name: 'Ice Cream', parts: [
      { color: C.tan, layer: 0, prims: [[[-0.45, -0.05], [0.45, -0.05], [0, -1.0]]] },
      { color: C.pink, layer: 1, prims: [circle(0, 0.18, 0.45, 36)] },
      { color: C.mint, layer: 0, prims: [circle(0, 0.68, 0.34, 32)] },
    ] },
    umbrella: { name: 'Umbrella', parts: [
      { color: C.purple, layer: 0, prims: [segment(0, 0, 1, 90, 180)] },
      { color: C.pink, layer: 0, prims: [segment(0, 0, 1, 0, 90)] },
      { color: C.dark, layer: 1, prims: [rect(-0.05, -0.75, 0.05, 0.02), arc(-0.17, -0.75, 0.12, 0.22, 180, 360)] },
    ] },
    bulb: { name: 'Light Bulb', parts: [
      { color: C.yellow, layer: 0, prims: [circle(0, 0.25, 0.65, 40)] },
      { color: C.gray, layer: 1, prims: [rect(-0.3, -0.72, 0.3, -0.28)] },
      { color: C.dark, layer: 1, prims: [rect(-0.15, -0.95, 0.15, -0.72)] },
    ] },
    diamond: { name: 'Diamond', parts: [
      { color: C.sky, layer: 0, prims: [clip(CROWN, -1, 0, 0)] },
      { color: [0.75, 0.92, 1.0], layer: 0, prims: [clip(CROWN, 1, 0, 0)] },
      { color: C.blue, layer: 0, prims: [[[-0.9, 0.35], [0, -0.95], [0.9, 0.35]]] },
    ] },
    apple: { name: 'Apple', parts: [
      { color: C.red, layer: 0, prims: [circle(-0.25, -0.15, 0.6, 36), circle(0.25, -0.15, 0.6, 36)] },
      { color: C.brown, layer: 1, prims: [rect(-0.05, 0.35, 0.07, 0.8)] },
      { color: C.green, layer: 1, prims: [[[0.07, 0.62], [0.35, 0.86], [0.62, 0.76], [0.35, 0.58]]] },
    ] },
    mushroom: { name: 'Mushroom', parts: [
      { color: C.red, layer: 0, prims: [segment(0, -0.05, 1, 0, 180)] },
      { color: C.cream, layer: 0, prims: [rect(-0.3, -0.95, 0.3, -0.03)] },
      { color: C.white, layer: 1, prims: [circle(-0.45, 0.3, 0.15, 20), circle(0.15, 0.6, 0.15, 20), circle(0.5, 0.18, 0.12, 20)] },
    ] },
  };

  // Generic junk pieces used as decoys in harder rooms.
  POV.DECOY_SHAPE = {
    name: 'decoy',
    parts: [
      { color: C.gray, layer: 0, prims: [[[-0.5, -0.4], [0.5, -0.4], [0, 0.5]]] },
      { color: C.gray, layer: 0, prims: [circle(0, 0, 0.45, 24)] },
      { color: C.gray, layer: 0, prims: [rect(-0.5, -0.25, 0.5, 0.25)] },
      { color: C.gray, layer: 0, prims: [segment(0, -0.2, 0.5, 0, 180)] },
    ],
  };

  // ---- SVG icon for the HUD checklist --------------------------------------
  const rgb = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;
  POV.shapeIcon = function (key, found) {
    const s = POV.SHAPES[key];
    const parts = s.parts.slice().sort((a, b) => a.layer - b.layer);
    let body = '';
    for (const p of parts) {
      const fill = found ? rgb(p.color) : p.layer > 0 ? '#9a9aa2' : '#c4c4cc';
      for (const prim of p.prims) {
        const pts = prim.map(([x, y]) => `${x.toFixed(3)},${(-y).toFixed(3)}`).join(' ');
        body += `<polygon points="${pts}" fill="${fill}" stroke="${found ? 'rgba(0,0,0,.35)' : '#8a8a92'}" stroke-width="0.04" stroke-linejoin="round"/>`;
      }
    }
    return `<svg viewBox="-1.15 -1.15 2.3 2.3" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  };
})();
