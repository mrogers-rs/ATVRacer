// Signed-distance sculpting plus a sparse surface-nets mesher. Used for bodywork, rider gear and rocks.
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const sphere = (x, y, z, cx, cy, cz, r) => Math.hypot(x - cx, y - cy, z - cz) - r;
export const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => { const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz, a = Math.hypot(px, py, pz), b = Math.hypot(px / rx, py / ry, pz / rz); return b < 1e-6 ? -Math.min(rx, ry, rz) : a * (a - 1) / b; };
export const box = (x, y, z, cx, cy, cz, hx, hy, hz, r = 0) => { const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r; };
/** Tapered capsule from a to b with radii ra, rb. */
export const cap = (x, y, z, a, b, ra, rb) => { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2]; let t = (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz); t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t); };

/** Meshes f over [min,max]. Returns { pos, nor, idx } as plain arrays. */
export function polygonize(f, min, max, cell) {
  const B = 4, nx = Math.ceil((max[0] - min[0]) / cell / B) * B, ny = Math.ceil((max[1] - min[1]) / cell / B) * B, nz = Math.ceil((max[2] - min[2]) / cell / B) * B;
  const sx = nx + 1, sy = ny + 1, D = new Float32Array(sx * sy * (nz + 1)), at = (i, j, k) => (k * sy + j) * sx + i;
  const reach = B * cell * 1.05; D.fill(1);
  // evaluate only blocks whose centre lies near the surface
  const done = new Uint8Array(D.length);
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = f(min[0] + (i + B / 2) * cell, min[1] + (j + B / 2) * cell, min[2] + (k + B / 2) * cell);
    if (Math.abs(c) > reach * 1.6) { if (c < 0) for (let kk = k; kk <= k + B; kk++) for (let jj = j; jj <= j + B; jj++) for (let ii = i; ii <= i + B; ii++) { const q = at(ii, jj, kk); if (!done[q]) D[q] = -1; } continue; }
    for (let kk = k; kk <= k + B; kk++) for (let jj = j; jj <= j + B; jj++) for (let ii = i; ii <= i + B; ii++) { const q = at(ii, jj, kk); if (!done[q]) { done[q] = 1; D[q] = f(min[0] + ii * cell, min[1] + jj * cell, min[2] + kk * cell); } }
  }
  const pos = [], nor = [], idx = [], vid = new Int32Array(D.length).fill(-1);
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], c = new Float32Array(8);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = at(i, j, k); let m = 0;
    for (let n = 0; n < 8; n++) { c[n] = D[q + (n & 1) + ((n >> 1) & 1) * sx + (n >> 2) * sx * sy]; if (c[n] < 0) m |= 1 << n; }
    if (m === 0 || m === 255) continue;
    let x = 0, y = 0, z = 0, w = 0;
    for (const [a, b] of E) { if ((c[a] < 0) === (c[b] < 0)) continue; const t = c[a] / (c[a] - c[b]), l = (s) => ((a >> s) & 1) * (1 - t) + ((b >> s) & 1) * t; x += l(0); y += l(1); z += l(2); w++; }
    let X = min[0] + (i + x / w) * cell, Y = min[1] + (j + y / w) * cell, Z = min[2] + (k + z / w) * cell;
    const e = cell * 0.4; let gx = 0, gy = 0, gz = 0, d = 0;
    for (let it = 0; it < 2; it++) {
      gx = f(X + e, Y, Z) - f(X - e, Y, Z); gy = f(X, Y + e, Z) - f(X, Y - e, Z); gz = f(X, Y, Z + e) - f(X, Y, Z - e); const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
      if (it) break; d = f(X, Y, Z); d = Math.max(-cell * 0.5, Math.min(cell * 0.5, d)); X -= gx * d; Y -= gy * d; Z -= gz * d; // pull the vertex onto the surface
    }
    vid[q] = pos.length / 3; pos.push(X, Y, Z); nor.push(gx, gy, gz);
  }
  const quad = (a, b, c2, d, flip) => { if (a < 0 || b < 0 || c2 < 0 || d < 0) return; flip ? idx.push(a, c2, b, a, d, c2) : idx.push(a, b, c2, a, c2, d); };
  const X1 = 1, Y1 = sx, Z1 = sx * sy;
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    const q = at(i, j, k), s = D[q] < 0;
    if (i < nx && s !== D[q + X1] < 0) quad(vid[q - Y1 - Z1], vid[q - Z1], vid[q], vid[q - Y1], !s);
    if (j < ny && s !== D[q + Y1] < 0) quad(vid[q - X1 - Z1], vid[q - X1], vid[q], vid[q - Z1], !s);
    if (k < nz && s !== D[q + Z1] < 0) quad(vid[q - X1 - Y1], vid[q - Y1], vid[q], vid[q - X1], !s);
  }
  return { pos, nor, idx };
}
