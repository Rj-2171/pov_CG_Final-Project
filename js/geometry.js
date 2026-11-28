// geometry.js — procedural meshes: unit cube, unit plane, unit wedge (ramp).
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const V3 = POV.V3;

  function builder() {
    const g = { positions: [], normals: [], uvs: [], indices: [] };
    g.poly = (verts, uvs) => {
      // normal from the first three verts (CCW winding = outward)
      const n = V3.normalize(V3.cross(V3.sub(verts[1], verts[0]), V3.sub(verts[verts.length - 1], verts[0])));
      const base = g.positions.length / 3;
      verts.forEach((v, i) => {
        g.positions.push(...v);
        g.normals.push(...n);
        g.uvs.push(...uvs[i]);
      });
      for (let i = 1; i < verts.length - 1; i++) g.indices.push(base, base + i, base + i + 1);
    };
    return g;
  }

  const QUAD_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];

  // Unit cube centered at the origin, side 1.
  function cube() {
    const g = builder();
    const faces = [
      { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
      { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
      { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
      { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
      { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
      { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
    ];
    for (const f of faces) {
      const c = V3.scale(f.n, 0.5);
      const corner = (su, sv) => V3.add(c, V3.add(V3.scale(f.u, su * 0.5), V3.scale(f.v, sv * 0.5)));
      g.poly([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], QUAD_UV);
    }
    return g;
  }

  // Unit plane at y = 0, x/z in [-0.5, 0.5], normal +y.
  function plane() {
    const g = builder();
    g.poly(
      [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5]],
      QUAD_UV
    );
    return g;
  }

  // Unit wedge: footprint x,z in [-0.5,0.5], height 0 at z=+0.5 rising to 1 at z=-0.5.
  function wedge() {
    const g = builder();
    g.poly([[-0.5, 0, 0.5], [-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5]], QUAD_UV); // bottom (-y)
    g.poly([[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, -0.5], [-0.5, 1, -0.5]], QUAD_UV); // slope
    g.poly([[0.5, 0, -0.5], [-0.5, 0, -0.5], [-0.5, 1, -0.5], [0.5, 1, -0.5]], QUAD_UV); // back (-z)
    g.poly([[-0.5, 0, 0.5], [-0.5, 1, -0.5], [-0.5, 0, -0.5]], [[0, 0], [1, 1], [1, 0]]); // left (-x)
    g.poly([[0.5, 0, 0.5], [0.5, 0, -0.5], [0.5, 1, -0.5]], [[0, 0], [1, 0], [1, 1]]); // right (+x)
    return g;
  }

  // ---- 2D polygon -> 3D slab --------------------------------------------

  const area2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

  function signedArea(pts) {
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return s / 2;
  }

  // Remove repeated points and make the outline counter-clockwise.
  function cleanOutline(pts) {
    const out = [];
    for (const p of pts) {
      const q = out[out.length - 1];
      if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push(p);
    }
    if (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-6) out.pop();
    if (signedArea(out) < 0) out.reverse();
    return out;
  }

  // Ear clipping for simple (possibly concave) CCW polygons.
  function triangulate(pts) {
    const idx = pts.map((_, i) => i);
    const tris = [];
    const inside = (p, a, b, c) => area2(a, b, p) > 1e-12 && area2(b, c, p) > 1e-12 && area2(c, a, p) > 1e-12;
    let guard = 0;
    while (idx.length > 3 && guard++ < 10000) {
      let clipped = false;
      for (let i = 0; i < idx.length; i++) {
        const ia = idx[(i - 1 + idx.length) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
        const a = pts[ia], b = pts[ib], c = pts[ic];
        if (area2(a, b, c) <= 1e-12) continue; // reflex or flat corner
        let ear = true;
        for (const j of idx) {
          if (j === ia || j === ib || j === ic) continue;
          if (inside(pts[j], a, b, c)) { ear = false; break; }
        }
        if (ear) {
          tris.push([ia, ib, ic]);
          idx.splice(i, 1);
          clipped = true;
          break;
        }
      }
      if (!clipped) {
        // Only flat corners left: drop one and continue.
        idx.splice(0, 1);
      }
    }
    if (idx.length === 3 && area2(pts[idx[0]], pts[idx[1]], pts[idx[2]]) > 1e-12) tris.push(idx.slice());
    return tris;
  }

  const LAYER_STEP = 0.07;
  const THICKNESS = 0.16;

  // One part of a shape (list of outlines) -> extruded slab mesh in shape units.
  // Front faces point +z (toward the solution eye once placed in the world).
  function extrudePart(part) {
    const g = builder();
    const z0 = (part.layer || 0) * LAYER_STEP;
    const zf = z0 + THICKNESS / 2, zb = z0 - THICKNESS / 2;
    for (const prim of part.prims) {
      const pts = cleanOutline(prim);
      const uv = (p) => [p[0] * 0.5 + 0.5, p[1] * 0.5 + 0.5];
      for (const [a, b, c] of triangulate(pts)) {
        const A = pts[a], B = pts[b], Cc = pts[c];
        g.poly([[A[0], A[1], zf], [B[0], B[1], zf], [Cc[0], Cc[1], zf]], [uv(A), uv(B), uv(Cc)]);
        g.poly([[A[0], A[1], zb], [Cc[0], Cc[1], zb], [B[0], B[1], zb]], [uv(A), uv(Cc), uv(B)]);
      }
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        g.poly([[p[0], p[1], zb], [q[0], q[1], zb], [q[0], q[1], zf], [p[0], p[1], zf]], QUAD_UV);
      }
    }
    return g;
  }

  // Bounding box of a part in shape units (x, y from outlines; z from layer).
  function partBounds(part) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const prim of part.prims) for (const [x, y] of prim) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const z0 = (part.layer || 0) * LAYER_STEP;
    return { min: [minX, minY, z0 - THICKNESS / 2], max: [maxX, maxY, z0 + THICKNESS / 2] };
  }

  POV.Geometry = { cube, plane, wedge, extrudePart, partBounds, triangulate, cleanOutline };
})();
