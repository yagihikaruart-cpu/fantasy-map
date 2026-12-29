// Procedural, original vector stamps. Every shape is drawn by code (no images).
import { mulberry32, smoothPath, polyPath, lerp } from './utils.js';
import { STYLES, paletteOf } from './styles.js';

export const PALETTES = Object.fromEntries(Object.entries(STYLES).map(([k, s]) => [k, s.palette]));

export function palette(style, inkOverride) {
  return paletteOf(style, inkOverride);
}

// ---------- helpers ----------
function pen(ctx, P, w, color) { ctx.strokeStyle = color || P.ink; ctx.lineWidth = w * P.lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; }
function strokeP(ctx, P, w, pathFn, color) {
  pen(ctx, P, w, color); ctx.beginPath(); pathFn(); ctx.stroke();
  if (!P.hatch) { // sketchy second pass for watercolour style
    ctx.save(); ctx.globalAlpha *= 0.35; ctx.translate(0.5, -0.4); ctx.lineWidth *= 0.7; ctx.beginPath(); pathFn(); ctx.stroke(); ctx.restore();
  }
}
function fillP(ctx, color, pathFn) { ctx.fillStyle = color; ctx.beginPath(); pathFn(); ctx.fill(); }
// Shade a region: engraved hatching for ink style, soft colour for pastel
function shade(ctx, P, regionFn, box, opt = {}) {
  ctx.save(); ctx.beginPath(); regionFn(); ctx.clip();
  ctx.beginPath(); if (opt.circle) { const [x, y, r] = opt.circle; ctx.arc(x, y, r, 0, Math.PI * 2); } else ctx.rect(box[0], box[1], box[2] - box[0], box[3] - box[1]); ctx.clip();
  if (P.hatch) {
    const sp = opt.spacing || 3.2, ang = opt.angle ?? -1.05;
    pen(ctx, P, opt.lw || 0.8);
    const [x0, y0, x1, y1] = box; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const R = Math.hypot(x1 - x0, y1 - y0);
    const dx = Math.cos(ang), dy = Math.sin(ang);
    ctx.beginPath();
    for (let o = -R; o <= R; o += sp) {
      const px = cx - dy * o, py = cy + dx * o;
      ctx.moveTo(px - dx * R, py - dy * R); ctx.lineTo(px + dx * R, py + dy * R);
    }
    ctx.stroke();
  } else {
    ctx.fillStyle = opt.color || P.mShade; ctx.globalAlpha *= opt.alpha ?? 0.9; ctx.fillRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
  }
  ctx.restore();
}
function circle(ctx, x, y, r) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
function leaf(ctx, P, x, y, len, ang, wid = 0.38, color) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  const w = len * wid;
  const path = () => { ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.45, -w, len, 0); ctx.quadraticCurveTo(len * 0.45, w, 0, 0); };
  fillP(ctx, color || P.leaf, path); strokeP(ctx, P, 0.9, path);
  pen(ctx, P, 0.5); ctx.beginPath(); ctx.moveTo(len * 0.08, 0); ctx.lineTo(len * 0.85, 0); ctx.stroke();
  ctx.restore();
}
function spiralPts(cx, cy, r0, turns, ang0, dir = 1, n = 40) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n; const r = r0 * (1 - t * 0.85); const a = ang0 + dir * t * turns * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}
// Ribbon drawn in chunks sorted by depth z -> proper over/under interlace
function ribbon3D(ctx, P, pts3, width, closed = true, fill) {
  const n = pts3.length; const K = 3; const chunks = [];
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i += K) {
    const idx = []; for (let j = i; j <= Math.min(i + K, closed ? i + K : n - 1); j++) idx.push(j % n);
    const z = pts3[idx[Math.floor(idx.length / 2)]][2];
    chunks.push({ idx, z, start: i });
  }
  chunks.sort((a, b) => a.z - b.z);
  const edge = Math.max(0.9, width * 0.18);
  for (const c of chunks) {
    const ext = [(c.idx[0] - 1 + n) % n, ...c.idx, (c.idx[c.idx.length - 1] + 1) % n];
    const useExt = closed ? ext : ext.filter((v, k) => !(k === 0 && c.idx[0] === 0) && !(k === ext.length - 1 && c.idx[c.idx.length - 1] === n - 1));
    ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    ctx.strokeStyle = P.ink; ctx.lineWidth = width + edge * 2;
    ctx.beginPath(); polyPath(ctx, c.idx.map(k => pts3[k])); ctx.stroke();
    ctx.strokeStyle = fill || P.ribbon; ctx.lineWidth = width;
    ctx.beginPath(); polyPath(ctx, useExt.map(k => pts3[k])); ctx.stroke();
  }
  if (!closed) { // round end caps
    for (const k of [0, n - 1]) { const p = pts3[k]; ctx.fillStyle = P.ink; ctx.beginPath(); circle(ctx, p[0], p[1], width / 2 + edge); ctx.fill(); ctx.fillStyle = fill || P.ribbon; ctx.beginPath(); circle(ctx, p[0], p[1], width / 2); ctx.fill(); }
  }
}
function ribbonFlat(ctx, P, pathFn, width, fill) {
  const edge = Math.max(0.8, width * 0.2);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = P.ink; ctx.lineWidth = width + edge * 2; ctx.beginPath(); pathFn(); ctx.stroke();
  ctx.strokeStyle = fill || P.ribbon; ctx.lineWidth = width; ctx.beginPath(); pathFn(); ctx.stroke();
}
function sampleBezier(p0, p1, p2, p3, n = 24) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
  }
  return out;
}
// Tapered shape along a centreline (tentacles, tails)
function taper(ctx, P, pts, w0, w1, fill) {
  const L = [], R = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const w = lerp(w0, w1, i / (pts.length - 1)) / 2;
    L.push([pts[i][0] - dy * w, pts[i][1] + dx * w]); R.push([pts[i][0] + dy * w, pts[i][1] - dx * w]);
  }
  const path = () => polyPath(ctx, [...L, ...R.reverse()], true);
  fillP(ctx, fill, path); strokeP(ctx, P, 1, path);
  return { L, R: R.reverse() };
}

// ---------- mountains ----------
function peak(ctx, P, rng, cx, by, hw, ht, opt = {}) {
  const ax = cx + (rng() - 0.5) * hw * 0.35, ay = by - ht;
  const L = [cx - hw, by], R = [cx + hw, by], A = [ax, ay];
  const side = (p, q, k) => { const out = []; for (let i = 1; i < k; i++) { const t = i / k; out.push([lerp(p[0], q[0], t) + (rng() - 0.5) * hw * 0.12, lerp(p[1], q[1], t) + (rng() - 0.5) * ht * 0.08]); } return out; };
  const lp = side(L, A, 3), rp = side(A, R, 3);
  const outline = [L, ...lp, A, ...rp, R];
  const M = [cx + hw * (0.12 + rng() * 0.22), by];
  const ridge = [A, ...side(A, M, 3), M];
  const shadePoly = [A, ...rp, R, M, ...ridge.slice(1, -1).reverse()];
  const body = () => polyPath(ctx, outline, true);
  fillP(ctx, opt.fill || P.mFill, body);
  shade(ctx, P, () => polyPath(ctx, shadePoly, true), [cx - hw, ay, cx + hw, by], { spacing: Math.max(2.2, ht / 11), angle: -1.15 });
  if (opt.snow) {
    const sy = ay + ht * 0.3; const t = 0.3;
    const pl = [lerp(A[0], L[0], t), sy], pr = [lerp(A[0], R[0], t), sy];
    const cap = [A, pr, [lerp(pr[0], ax, 0.33), sy - ht * 0.08], [lerp(pr[0], ax, 0.66), sy + ht * 0.04], [ax, sy - ht * 0.05], [lerp(ax, pl[0], 0.5), sy + ht * 0.05], pl];
    fillP(ctx, P.snow, () => polyPath(ctx, cap, true));
    strokeP(ctx, P, 0.6, () => polyPath(ctx, cap.slice(1)));
  }
  strokeP(ctx, P, 1.5, () => polyPath(ctx, outline));
  strokeP(ctx, P, 0.9, () => polyPath(ctx, ridge));
  if (P.hatch) { // texture flicks on the lit side
    pen(ctx, P, 0.6); ctx.beginPath();
    for (let i = 0; i < 3; i++) { const t = 0.35 + i * 0.2; const x = lerp(A[0], L[0], t) + hw * 0.12, y = lerp(A[1], L[1], t); ctx.moveTo(x, y); ctx.lineTo(x + hw * 0.1, y + ht * 0.06); }
    ctx.stroke();
  }
}
function groundLines(ctx, P, rng, x0, x1, y) {
  pen(ctx, P, 0.7); ctx.beginPath();
  for (let x = x0; x < x1; x += (x1 - x0) / 4) { const w = (x1 - x0) * (0.08 + rng() * 0.08); ctx.moveTo(x, y + 1.5); ctx.lineTo(x + w, y + 1.5); }
  ctx.stroke();
}
function volcano(ctx, P, rng) {
  const by = 38, hw = 46, ht = 62;
  const outline = [[-hw, by], [-hw * 0.5, by - ht * 0.5], [-hw * 0.18, by - ht], [hw * 0.18, by - ht], [hw * 0.5, by - ht * 0.45], [hw, by]];
  fillP(ctx, P.mFill, () => polyPath(ctx, outline, true));
  shade(ctx, P, () => polyPath(ctx, [[hw * 0.18, by - ht], [hw * 0.5, by - ht * 0.45], [hw, by], [hw * 0.1, by]], true), [-hw, by - ht, hw, by], { spacing: 3 });
  strokeP(ctx, P, 1.5, () => polyPath(ctx, outline));
  // lava runnels
  pen(ctx, P, 0.9, P.accent); ctx.beginPath(); ctx.moveTo(-4, by - ht); ctx.quadraticCurveTo(-10, by - ht * 0.6, -6, by - ht * 0.3); ctx.moveTo(6, by - ht); ctx.quadraticCurveTo(10, by - ht * 0.55, 18, by - ht * 0.25); ctx.stroke();
  // smoke puffs
  for (let i = 0; i < 4; i++) {
    const x = -2 + i * 6 + rng() * 4, y = by - ht - 8 - i * 9, r = 5 + i * 1.8;
    fillP(ctx, P.paperLight, () => circle(ctx, x, y, r)); strokeP(ctx, P, 0.8, () => { ctx.arc(x, y, r, Math.PI * 0.9, Math.PI * 2.3); });
  }
}

// ---------- hills ----------
function hill(ctx, P, rng, cx, by, hw, ht) {
  const path = () => { ctx.moveTo(cx - hw, by); ctx.bezierCurveTo(cx - hw * 0.55, by - ht * 1.25, cx + hw * 0.45, by - ht * 1.3, cx + hw, by); };
  fillP(ctx, P.hFill, () => { path(); ctx.closePath(); });
  shade(ctx, P, () => { path(); ctx.closePath(); }, [cx + hw * 0.05, by - ht * 1.3, cx + hw, by], { spacing: 2.6, angle: -0.6, color: P.hShade });
  if (P.hatch) { ctx.save(); ctx.globalCompositeOperation = 'destination-over'; ctx.restore(); }
  strokeP(ctx, P, 1.4, path);
  if (P.hatch) { pen(ctx, P, 0.6); ctx.beginPath(); ctx.moveTo(cx + hw * 0.05, by - ht * 0.98); ctx.quadraticCurveTo(cx + hw * 0.5, by - ht * 0.8, cx + hw * 0.7, by - ht * 0.3); ctx.stroke(); }
}

// ---------- trees ----------
function conifer(ctx, P, rng, cx, by, h, opt = {}) {
  const tiers = opt.tiers || 3; const w = h * (opt.wide || 0.36); const trunkH = h * 0.12;
  const right = []; const top = by - h;
  for (let i = 0; i < tiers; i++) {
    const t = (i + 1) / tiers; const y = lerp(top + h * 0.15, by - trunkH, t);
    const hw = w * (0.45 + 0.55 * t) * (0.92 + rng() * 0.16);
    right.push([cx + hw, y]);
    if (i < tiers - 1) right.push([cx + hw * 0.38, y - h * 0.06]);
  }
  const pts = [[cx, top], ...right, [cx + w * 0.08, by - trunkH], [cx + w * 0.08, by], [cx - w * 0.08, by], [cx - w * 0.08, by - trunkH], ...right.slice().reverse().map(p => [2 * cx - p[0], p[1]])];
  const body = () => polyPath(ctx, pts, true);
  fillP(ctx, opt.fill || P.tFill, body);
  shade(ctx, P, body, [cx + w * 0.05, top, cx + w, by], { spacing: 2, angle: -0.35, color: P.tShade });
  strokeP(ctx, P, 1.1, body);
}
function decid(ctx, P, rng, cx, by, h, opt = {}) {
  const r = h * 0.34; const cy = by - h + r; const n = 7 + Math.floor(rng() * 3);
  pen(ctx, P, 1.1);
  // trunk
  const trunk = () => { ctx.moveTo(cx - r * 0.12, by); ctx.lineTo(cx - r * 0.06, cy + r * 0.3); ctx.lineTo(cx + r * 0.06, cy + r * 0.3); ctx.lineTo(cx + r * 0.14, by); ctx.closePath(); };
  fillP(ctx, P.hatch ? P.ink : P.ink, trunk);
  const cloud = () => {
    const a0 = rng() * 6;
    const pts = []; for (let i = 0; i < n; i++) { const a = a0 + i / n * Math.PI * 2; const rr = r * (0.82 + rng() * 0.14); pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.92, a]); }
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; let am = (p[2] + q[2]) / 2; if (i === n - 1) am += Math.PI; const c = [cx + Math.cos(am) * r * 1.22, cy + Math.sin(am) * r * 1.12]; ctx.quadraticCurveTo(c[0], c[1], q[0], q[1]); }
    ctx.closePath();
  };
  const state = rng(); // reuse identical cloud for fill/stroke
  const mk = () => { const s = mulberry32(Math.floor(state * 1e9)); const save = rng; rng = s; cloud(); rng = save; };
  fillP(ctx, opt.fill || P.tFill, mk);
  shade(ctx, P, mk, [cx - r * 1.3, cy - r * 1.3, cx + r * 1.4, cy + r * 1.4], { spacing: 1.8, angle: -0.5, color: P.tShade, circle: [cx + r * 0.75, cy + r * 0.7, r * 1.15] });
  strokeP(ctx, P, 1.1, mk);
  if (P.hatch) { pen(ctx, P, 0.6); ctx.beginPath(); ctx.arc(cx - r * 0.25, cy - r * 0.1, r * 0.22, Math.PI * 0.1, Math.PI * 0.9); ctx.stroke(); }
}
function elvenTree(ctx, P, rng, cx, by, h) {
  // tall slender tree with a flame-like crown and curling trunk
  const top = by - h, cw = h * 0.2;
  const crown = () => { ctx.moveTo(cx, top); ctx.bezierCurveTo(cx + cw * 1.3, top + h * 0.25, cx + cw * 1.1, top + h * 0.62, cx, top + h * 0.74); ctx.bezierCurveTo(cx - cw * 1.1, top + h * 0.62, cx - cw * 1.3, top + h * 0.25, cx, top); };
  pen(ctx, P, 1.2); ctx.beginPath(); ctx.moveTo(cx, by); ctx.bezierCurveTo(cx - cw * 0.3, by - h * 0.12, cx + cw * 0.3, by - h * 0.2, cx, top + h * 0.6); ctx.stroke();
  fillP(ctx, P.tFill, crown); shade(ctx, P, crown, [cx, top, cx + cw * 1.4, top + h * 0.75], { spacing: 1.8, angle: -0.3, color: P.tShade }); strokeP(ctx, P, 1.1, crown);
  pen(ctx, P, 0.6); ctx.beginPath();
  for (let i = 0; i < 4; i++) { const y = top + h * (0.18 + i * 0.13); ctx.moveTo(cx, y + h * 0.06); ctx.quadraticCurveTo(cx + cw * 0.35, y + h * 0.02, cx + cw * 0.6, y - h * 0.03); ctx.moveTo(cx, y + h * 0.06); ctx.quadraticCurveTo(cx - cw * 0.35, y + h * 0.02, cx - cw * 0.6, y - h * 0.03); }
  ctx.stroke();
}
function forest(ctx, P, rng, kind, count, W, H) {
  const trees = [];
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2, rr = Math.sqrt(rng());
    trees.push({ x: Math.cos(a) * rr * W * 0.34, y: H * 0.5 - 4 - (1 - Math.sin(a) * rr) * H * 0.16, h: H * (0.42 + rng() * 0.16), k: kind === 'mixed' ? (rng() < 0.5 ? 'p' : 'd') : kind });
  }
  trees.sort((a, b) => a.y - b.y);
  for (const t of trees) t.k === 'p' ? conifer(ctx, P, rng, t.x, t.y, t.h) : decid(ctx, P, rng, t.x, t.y, t.h * 0.9);
}

// ---------- water & sea ----------
function waveCrest(ctx, P, x, y, w, curl = true) {
  const path = () => { ctx.moveTo(x - w / 2, y); ctx.bezierCurveTo(x - w * 0.25, y - w * 0.05, x - w * 0.05, y - w * 0.42, x + w * 0.14, y - w * 0.32); if (curl) ctx.bezierCurveTo(x + w * 0.26, y - w * 0.26, x + w * 0.2, y - w * 0.12, x + w * 0.1, y - w * 0.16); };
  strokeP(ctx, P, 1.2, path, P.water);
  strokeP(ctx, P, 0.9, () => { ctx.moveTo(x + w * 0.14, y - w * 0.32); ctx.bezierCurveTo(x + w * 0.3, y - w * 0.2, x + w * 0.38, y - w * 0.02, x + w / 2, y); }, P.water);
  pen(ctx, P, 0.6, P.water); ctx.beginPath(); ctx.moveTo(x - w * 0.2, y - w * 0.06); ctx.quadraticCurveTo(x - w * 0.02, y - w * 0.18, x + w * 0.08, y - w * 0.24); ctx.stroke();
}
function seaLines(ctx, P, rng, W, H) {
  pen(ctx, P, 0.8, P.water);
  for (let r = 0; r < 4; r++) {
    const y = -H * 0.35 + r * H * 0.23, x0 = -W / 2 + rng() * W * 0.2, x1 = W / 2 - rng() * W * 0.2;
    ctx.beginPath(); ctx.moveTo(x0, y);
    for (let x = x0; x < x1; x += 10) ctx.quadraticCurveTo(x + 2.5, y - 2.4, x + 5, y), ctx.quadraticCurveTo(x + 7.5, y + 2.4, Math.min(x + 10, x1), y);
    ctx.stroke();
  }
}
function whirlpool(ctx, P) {
  for (let k = 0; k < 3; k++) strokeP(ctx, P, 1 - k * 0.15, () => polyPath(ctx, spiralPts(0, 0, 40 - k * 4, 1.6, k * 2.1, 1, 60)), P.water);
}
function serpent(ctx, P, rng) {
  const wl = 18; // waterline
  const hump = (x0, x1, h) => { const pts = sampleBezier([x0, wl], [x0 + (x1 - x0) * 0.1, wl - h], [x1 - (x1 - x0) * 0.1, wl - h], [x1, wl], 20); return pts; };
  const humps = [hump(-78, -50, 20), hump(-38, -4, 30)];
  for (const pts of humps) {
    taper(ctx, P, pts, 10, 10, P.hatch ? P.paperLight : '#9cc8b8');
    pen(ctx, P, 0.6); ctx.beginPath(); for (let i = 3; i < pts.length - 3; i += 3) { const p = pts[i]; ctx.moveTo(p[0] - 2, p[1] - 5); ctx.lineTo(p[0], p[1] - 10); ctx.lineTo(p[0] + 2, p[1] - 5); } ctx.stroke();
  }
  // neck + head
  const neck = sampleBezier([8, wl], [14, -10], [30, -38], [52, -34], 24);
  taper(ctx, P, neck, 13, 9, P.hatch ? P.paperLight : '#9cc8b8');
  const hx = 56, hy = -34;
  const head = () => { ctx.moveTo(hx - 8, hy - 6); ctx.quadraticCurveTo(hx + 6, hy - 12, hx + 22, hy - 3); ctx.lineTo(hx + 24, hy + 1); ctx.quadraticCurveTo(hx + 10, hy + 2, hx + 18, hy + 5); ctx.quadraticCurveTo(hx + 4, hy + 9, hx - 8, hy + 5); ctx.closePath(); };
  fillP(ctx, P.hatch ? P.paperLight : '#9cc8b8', head); strokeP(ctx, P, 1.1, head);
  fillP(ctx, P.ink, () => circle(ctx, hx + 6, hy - 4, 1.4));
  pen(ctx, P, 0.9); ctx.beginPath(); ctx.moveTo(hx - 6, hy - 6); ctx.lineTo(hx - 14, hy - 16); ctx.lineTo(hx - 4, hy - 9); ctx.lineTo(hx - 6, hy - 20); ctx.lineTo(hx + 2, hy - 10); ctx.stroke();
  // tail
  taper(ctx, P, sampleBezier([-92, wl], [-96, 6], [-104, 0], [-100, -8], 12), 7, 1, P.hatch ? P.paperLight : '#9cc8b8');
  // waterlines
  pen(ctx, P, 0.9, P.water); ctx.beginPath();
  for (const [a, b] of [[-104, -90], [-82, -76], [-50, -40], [-6, 4], [10, 26]]) { ctx.moveTo(a, wl); ctx.quadraticCurveTo((a + b) / 2, wl + 2, b, wl); }
  ctx.moveTo(-70, wl + 7); ctx.lineTo(-56, wl + 7); ctx.moveTo(-26, wl + 8); ctx.lineTo(-8, wl + 8); ctx.moveTo(14, wl + 7); ctx.lineTo(30, wl + 7);
  ctx.stroke();
}
function kraken(ctx, P, rng) {
  const wl = 34; const col = P.hatch ? P.paperLight : '#d9b9c6';
  // mantle (head) half-submerged
  const head = () => { ctx.moveTo(-20, wl); ctx.bezierCurveTo(-24, wl - 30, -10, wl - 44, 0, wl - 44); ctx.bezierCurveTo(10, wl - 44, 24, wl - 30, 20, wl); ctx.closePath(); };
  const tent = (x0, dir, h) => {
    const pts = sampleBezier([x0, wl], [x0 + dir * 2, wl - h * 0.55], [x0 + dir * 20, wl - h * 1.05], [x0 + dir * 26, wl - h * 0.7], 26);
    const tip = pts[pts.length - 1];
    const sp = spiralPts(tip[0] - dir * 5, tip[1] + 1, 5.5, 0.85, dir > 0 ? 0 : Math.PI, dir, 14).slice(1);
    const { L, R } = taper(ctx, P, pts.concat(sp), 10, 1.2, col);
    const inner = dir > 0 ? R : L;
    pen(ctx, P, 0.5); for (let i = 3; i < 24; i += 3) { const p = inner[i]; ctx.beginPath(); circle(ctx, p[0], p[1], 1.1); ctx.stroke(); }
  };
  tent(-30, -1, 50); tent(30, 1, 54);
  fillP(ctx, col, head); shade(ctx, P, head, [4, wl - 46, 24, wl], { spacing: 2, color: '#c49aab' }); strokeP(ctx, P, 1.2, head);
  fillP(ctx, P.paperLight, () => circle(ctx, -7, wl - 14, 4)); strokeP(ctx, P, 0.8, () => circle(ctx, -7, wl - 14, 4)); fillP(ctx, P.ink, () => circle(ctx, -6.5, wl - 13.5, 1.8));
  fillP(ctx, P.paperLight, () => circle(ctx, 7, wl - 14, 4)); strokeP(ctx, P, 0.8, () => circle(ctx, 7, wl - 14, 4)); fillP(ctx, P.ink, () => circle(ctx, 7.5, wl - 13.5, 1.8));
  tent(-12, -1, 30); tent(12, 1, 34);
  pen(ctx, P, 0.9, P.water); ctx.beginPath();
  for (const [a, b] of [[-66, -50], [-40, -26], [-8, 8], [26, 40], [52, 66]]) { ctx.moveTo(a, wl); ctx.quadraticCurveTo((a + b) / 2, wl + 2, b, wl); }
  ctx.moveTo(-44, wl + 7); ctx.lineTo(-20, wl + 7); ctx.moveTo(14, wl + 8); ctx.lineTo(40, wl + 8); ctx.stroke();
}
function whale(ctx, P) {
  const wl = 12; const col = P.hatch ? P.paperLight : '#a9c3d6';
  const body = () => { ctx.moveTo(-50, wl); ctx.bezierCurveTo(-48, -14, 10, -22, 40, wl); ctx.closePath(); };
  fillP(ctx, col, body); shade(ctx, P, body, [-10, -20, 40, wl], { spacing: 2.4, color: '#8eabc2' }); strokeP(ctx, P, 1.3, body);
  const tail = () => { ctx.moveTo(52, wl); ctx.quadraticCurveTo(56, 0, 60, -6); ctx.quadraticCurveTo(66, -2, 74, -8); ctx.quadraticCurveTo(68, 2, 62, 4); ctx.quadraticCurveTo(58, 8, 58, wl); };
  fillP(ctx, col, tail); strokeP(ctx, P, 1.1, tail);
  pen(ctx, P, 0.9, P.water); ctx.beginPath(); ctx.moveTo(-32, -10); ctx.quadraticCurveTo(-40, -26, -48, -30); ctx.moveTo(-30, -11); ctx.quadraticCurveTo(-28, -28, -22, -34); ctx.moveTo(-31, -11); ctx.lineTo(-33, -32); ctx.stroke();
  fillP(ctx, P.ink, () => circle(ctx, -36, 2, 1.3));
  pen(ctx, P, 0.9, P.water); ctx.beginPath(); for (const [a, b] of [[-62, -50], [-40, -20], [0, 30], [46, 70]]) { ctx.moveTo(a, wl + 1); ctx.quadraticCurveTo((a + b) / 2, wl + 3, b, wl + 1); } ctx.stroke();
}

// ---------- water features ----------
function lake(ctx, P, rng) {
  const pts = []; const n = 10; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; const r = 1 * (0.75 + rng() * 0.3); pts.push([Math.cos(a) * 48 * r, Math.sin(a) * 28 * r]); }
  const path = () => smoothPath(ctx, pts, true);
  fillP(ctx, P.waterFill, path); strokeP(ctx, P, 1.3, path);
  for (let k = 1; k <= 2; k++) { ctx.save(); ctx.scale(1 - k * 0.22, 1 - k * 0.26); pen(ctx, P, 0.6 / (1 - k * 0.22), P.water); ctx.beginPath(); smoothPath(ctx, pts, true); ctx.stroke(); ctx.restore(); }
}
function swamp(ctx, P, rng) {
  pen(ctx, P, 0.8, P.water); ctx.beginPath();
  for (let r = 0; r < 4; r++) { const y = -18 + r * 12; const x0 = -40 + rng() * 10; ctx.moveTo(x0, y); ctx.lineTo(x0 + 18 + rng() * 10, y); ctx.moveTo(x0 + 34, y + 4); ctx.lineTo(x0 + 54 + rng() * 10, y + 4); }
  ctx.stroke();
  pen(ctx, P, 0.9);
  for (let i = 0; i < 7; i++) {
    const x = -38 + i * 12 + rng() * 5, y = -14 + (i % 3) * 12;
    ctx.beginPath(); for (let k = -2; k <= 2; k++) { ctx.moveTo(x + k * 1.5, y); ctx.quadraticCurveTo(x + k * 2.4, y - 6, x + k * 3.5, y - 9 - (2 - Math.abs(k)) * 2); } ctx.stroke();
  }
}
function waterfall(ctx, P, rng) {
  const rockL = [[-40, 30], [-38, -22], [-26, -34], [-10, -30], [-8, 30]], rockR = [[8, 30], [10, -30], [24, -36], [38, -20], [42, 30]];
  for (const r of [rockL, rockR]) { const p = () => polyPath(ctx, r, true); fillP(ctx, P.mFill, p); shade(ctx, P, p, [-40, -36, 42, 30], { spacing: 2.6 }); strokeP(ctx, P, 1.2, p); }
  fillP(ctx, P.waterFill, () => { ctx.rect(-8, -30, 16, 58); });
  pen(ctx, P, 0.8, P.water); ctx.beginPath(); for (let x = -6; x <= 6; x += 3) { ctx.moveTo(x, -30); ctx.lineTo(x + (rng() - 0.5), 26); } ctx.stroke();
  for (let i = 0; i < 6; i++) { const x = -12 + i * 5, y = 30 + (i % 2) * 2; ctx.beginPath(); circle(ctx, x, y, 2.5 + rng() * 1.5); ctx.fillStyle = P.paperLight; ctx.fill(); pen(ctx, P, 0.7, P.water); ctx.stroke(); }
}
function spring(ctx, P) {
  for (let k = 3; k >= 1; k--) { ctx.save(); ctx.scale(1, 0.55); pen(ctx, P, 0.9 - k * 0.1, P.water); ctx.beginPath(); circle(ctx, 0, 0, k * 11); ctx.stroke(); ctx.restore(); }
  fillP(ctx, P.waterFill, () => { ctx.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2); }); strokeP(ctx, P, 1, () => ctx.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2), P.water);
  pen(ctx, P, 0.8, P.water); ctx.beginPath(); ctx.moveTo(0, -4); ctx.quadraticCurveTo(-2, -12, 0, -18); ctx.moveTo(-3, -3); ctx.quadraticCurveTo(-8, -10, -8, -14); ctx.moveTo(3, -3); ctx.quadraticCurveTo(8, -10, 8, -14); ctx.stroke();
}

// ---------- buildings ----------
function battlements(x0, x1, y, mh, n) { const pts = []; const w = (x1 - x0) / (n * 2 - 1); for (let i = 0; i < n * 2 - 1; i++) { const xa = x0 + i * w, xb = xa + w; if (i % 2 === 0) { pts.push([xa, y - mh], [xb, y - mh]); } else { pts.push([xa, y], [xb, y]); } } return pts; }
function towerShape(ctx, P, cx, by, w, h, opt = {}) {
  const top = by - h; const hw = w / 2;
  const body = () => polyPath(ctx, [[cx - hw, by], [cx - hw, top], ...(opt.roof ? [] : battlements(cx - hw * 1.12, cx + hw * 1.12, top, w * 0.22, 3)), [cx + hw, top], [cx + hw, by]], true);
  if (!opt.roof) { const crown = () => polyPath(ctx, [[cx - hw * 1.12, top + w * 0.15], [cx - hw * 1.12, top], ...battlements(cx - hw * 1.12, cx + hw * 1.12, top, w * 0.22, 3), [cx + hw * 1.12, top], [cx + hw * 1.12, top + w * 0.15]], true); fillP(ctx, P.wall, body); fillP(ctx, P.wall, crown); shade(ctx, P, () => ctx.rect(cx + hw * 0.3, top - w, hw * 0.9, h + w), [cx + hw * 0.3, top - w, cx + hw * 1.2, by], { spacing: 1.8, angle: -1.4, color: P.mShade }); strokeP(ctx, P, 1, crown); strokeP(ctx, P, 1, body); }
  else {
    fillP(ctx, P.wall, body); shade(ctx, P, () => ctx.rect(cx + hw * 0.3, top, hw * 0.7, h), [cx + hw * 0.3, top, cx + hw, by], { spacing: 1.8, angle: -1.4, color: P.mShade }); strokeP(ctx, P, 1, body);
    const rh = opt.roofH || w * 1.3; const roof = () => polyPath(ctx, [[cx - hw * 1.2, top], [cx, top - rh], [cx + hw * 1.2, top]], true);
    fillP(ctx, P.roof, roof); if (P.hatch) shade(ctx, P, roof, [cx - hw * 1.2, top - rh, cx + hw * 1.2, top], { spacing: 1.3, angle: -1.25 }); strokeP(ctx, P, 1, roof);
    if (opt.flag) { pen(ctx, P, 0.8); ctx.beginPath(); ctx.moveTo(cx, top - rh); ctx.lineTo(cx, top - rh - 9); ctx.stroke(); fillP(ctx, P.accent, () => polyPath(ctx, [[cx, top - rh - 9], [cx + 8, top - rh - 7], [cx, top - rh - 5]], true)); strokeP(ctx, P, 0.6, () => polyPath(ctx, [[cx, top - rh - 9], [cx + 8, top - rh - 7], [cx, top - rh - 5]], true)); }
  }
  // windows
  ctx.fillStyle = P.ink; for (let i = 0; i < (opt.windows ?? 2); i++) { const y = top + h * (0.25 + i * 0.3); ctx.fillRect(cx - w * 0.06, y, w * 0.12, h * 0.1); }
}
function house(ctx, P, cx, by, w, h, opt = {}) {
  const hw = w / 2, wallH = h * 0.55;
  const wall = () => ctx.rect(cx - hw, by - wallH, w, wallH);
  fillP(ctx, P.wall, wall); strokeP(ctx, P, 0.9, wall);
  const roof = () => polyPath(ctx, [[cx - hw * 1.15, by - wallH], [cx - hw * 0.2, by - h], [cx + hw * 0.2, by - h], [cx + hw * 1.15, by - wallH]], true);
  fillP(ctx, P.roof, roof); if (P.hatch) shade(ctx, P, roof, [cx - hw * 1.2, by - h, cx + hw * 1.2, by - wallH], { spacing: 1.4, angle: -1.5 }); strokeP(ctx, P, 0.9, roof);
  ctx.fillStyle = P.ink; ctx.fillRect(cx - w * 0.1, by - wallH * 0.55, w * 0.2, wallH * 0.55);
  if (opt.chimney) { const ch = () => ctx.rect(cx + hw * 0.45, by - h * 0.95, w * 0.12, h * 0.25); fillP(ctx, P.wall, ch); strokeP(ctx, P, 0.7, ch); }
}
function castle(ctx, P) {
  const by = 34;
  // curtain wall
  const wall = () => polyPath(ctx, [[-44, by], [-44, 2], ...battlements(-44, 44, 2, 5, 7), [44, 2], [44, by]], true);
  fillP(ctx, P.wall, wall); shade(ctx, P, () => ctx.rect(10, -4, 34, by + 4), [10, -4, 44, by], { spacing: 2, angle: -1.4, color: P.mShade }); strokeP(ctx, P, 1.1, wall);
  // gate
  const gate = () => { ctx.moveTo(-7, by); ctx.lineTo(-7, 20); ctx.arc(0, 20, 7, Math.PI, 0); ctx.lineTo(7, by); ctx.closePath(); };
  fillP(ctx, P.ink, gate);
  // keep
  towerShape(ctx, P, 0, 2, 22, 30, { roof: true, roofH: 22, flag: true, windows: 1 });
  towerShape(ctx, P, -40, by, 16, 52, { roof: true, roofH: 20, flag: true, windows: 2 });
  towerShape(ctx, P, 40, by, 16, 46, { roof: true, roofH: 18, windows: 2 });
  pen(ctx, P, 0.6); ctx.beginPath(); for (let y = 10; y < by; y += 7) { ctx.moveTo(-30, y); ctx.lineTo(-24, y); ctx.moveTo(22, y + 3); ctx.lineTo(30, y + 3); } ctx.stroke();
}
function town(ctx, P, rng) {
  const hs = [];
  for (let i = 0; i < 7; i++) hs.push({ x: -40 + i * 13 + (rng() - 0.5) * 6, y: 26 - (i % 2) * 10 - rng() * 4, w: 13 + rng() * 5, h: 15 + rng() * 6 });
  hs.sort((a, b) => a.y - b.y);
  const church = { x: 4, y: 14 };
  let drawn = false;
  for (const h of hs) { if (!drawn && h.y > church.y) { towerShape(ctx, P, church.x, church.y, 11, 26, { roof: true, roofH: 24, windows: 1 }); drawn = true; } house(ctx, P, h.x, h.y, h.w, h.h, { chimney: rng() < 0.4 }); }
  if (!drawn) towerShape(ctx, P, church.x, church.y, 11, 26, { roof: true, roofH: 24, windows: 1 });
}
function village(ctx, P, rng) {
  const hs = [{ x: -22, y: 18, w: 18, h: 18 }, { x: 4, y: 10, w: 16, h: 16 }, { x: 22, y: 22, w: 18, h: 17 }];
  hs.sort((a, b) => a.y - b.y);
  for (const h of hs) house(ctx, P, h.x, h.y, h.w, h.h, { chimney: rng() < 0.5 });
}
function citadel(ctx, P) {
  const by = 36;
  const spire = (x, w, h, rh) => {
    const hw = w / 2, top = by - h;
    const body = () => polyPath(ctx, [[x - hw, by], [x - hw * 0.7, top], [x + hw * 0.7, top], [x + hw, by]], true);
    fillP(ctx, P.wall, body); shade(ctx, P, () => ctx.rect(x + hw * 0.2, top, hw, h), [x, top, x + hw, by], { spacing: 1.6, angle: -1.45, color: P.mShade }); strokeP(ctx, P, 0.9, body);
    const roof = () => { ctx.moveTo(x - hw * 0.95, top); ctx.bezierCurveTo(x - hw * 1.1, top - rh * 0.35, x - hw * 0.2, top - rh * 0.6, x, top - rh); ctx.bezierCurveTo(x + hw * 0.2, top - rh * 0.6, x + hw * 1.1, top - rh * 0.35, x + hw * 0.95, top); ctx.closePath(); };
    fillP(ctx, P.hatch ? P.wall : '#b9d3cf', roof); if (P.hatch) shade(ctx, P, roof, [x, top - rh, x + hw, top], { spacing: 1.2, angle: -1.3 }); strokeP(ctx, P, 0.9, roof);
    pen(ctx, P, 0.7); ctx.beginPath(); ctx.arc(x, top - rh - 3.2, 2.6, Math.PI * 0.15, Math.PI * 0.85, true); ctx.stroke();
    ctx.fillStyle = P.ink; ctx.beginPath(); ctx.moveTo(x - w * 0.08, top + h * 0.35); ctx.lineTo(x - w * 0.08, top + h * 0.22); ctx.arc(x, top + h * 0.22, w * 0.08, Math.PI, 0); ctx.lineTo(x + w * 0.08, top + h * 0.35); ctx.fill();
  };
  spire(-30, 12, 40, 22); spire(30, 12, 44, 22);
  // bridges
  pen(ctx, P, 1); ctx.beginPath(); ctx.moveTo(-24, 6); ctx.quadraticCurveTo(-12, 0, -6, 6); ctx.moveTo(6, 4); ctx.quadraticCurveTo(14, -2, 24, 4); ctx.stroke();
  spire(-12, 11, 52, 24); spire(12, 11, 56, 26); spire(0, 15, 70, 32);
  pen(ctx, P, 0.9); ctx.beginPath(); ctx.moveTo(-46, by); ctx.lineTo(46, by); ctx.stroke();
}
function ruins(ctx, P, rng) {
  const by = 26;
  const piece = (x0, x1, h) => { const pts = [[x0, by], [x0, by - h]]; for (let x = x0 + 4; x < x1; x += 4) pts.push([x, by - h * (0.55 + rng() * 0.45)]); pts.push([x1, by - h * 0.4], [x1, by]); const p = () => polyPath(ctx, pts, true); fillP(ctx, P.wall, p); shade(ctx, P, () => ctx.rect(x1 - (x1 - x0) * 0.35, by - h, x1, h), [x0, by - h, x1, by], { spacing: 1.8, angle: -1.4, color: P.mShade }); strokeP(ctx, P, 1, p); pen(ctx, P, 0.5); ctx.beginPath(); for (let y = by - 6; y > by - h * 0.5; y -= 6) { ctx.moveTo(x0 + 2, y); ctx.lineTo(x1 - 2, y); } ctx.stroke(); };
  piece(-40, -22, 30); piece(-10, 4, 40);
  // broken arch
  pen(ctx, P, 1); ctx.beginPath(); ctx.moveTo(4, by - 26); ctx.quadraticCurveTo(14, by - 40, 22, by - 30); ctx.stroke();
  piece(18, 30, 26);
  for (let i = 0; i < 5; i++) { const x = -30 + i * 15 + rng() * 6; const p = () => ctx.rect(x, by - 3, 5, 3); fillP(ctx, P.wall, p); strokeP(ctx, P, 0.6, p); }
}
function cityMark(ctx, P, kind) {
  if (kind === 'capital') {
    fillP(ctx, P.paperLight, () => circle(ctx, 0, 0, 14)); strokeP(ctx, P, 1.4, () => circle(ctx, 0, 0, 14)); strokeP(ctx, P, 0.8, () => circle(ctx, 0, 0, 10));
    const st = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const r = i % 2 ? 3.4 : 8; st.push([Math.cos(a) * r, Math.sin(a) * r]); }
    fillP(ctx, P.accent, () => polyPath(ctx, st, true)); strokeP(ctx, P, 0.6, () => polyPath(ctx, st, true));
  } else if (kind === 'city') { fillP(ctx, P.paperLight, () => circle(ctx, 0, 0, 10)); strokeP(ctx, P, 1.3, () => circle(ctx, 0, 0, 10)); fillP(ctx, P.ink, () => circle(ctx, 0, 0, 5)); }
  else { fillP(ctx, P.ink, () => circle(ctx, 0, 0, 5)); }
}

// ---------- roads & bridges ----------
function bridgeStone(ctx, P) {
  const deck = () => { ctx.moveTo(-50, -6); ctx.quadraticCurveTo(0, -16, 50, -6); ctx.lineTo(50, 14); ctx.lineTo(28, 14); ctx.arc(14, 14, 14, 0, Math.PI, true); ctx.lineTo(0, 14); ctx.lineTo(-0, 14); ctx.arc(-14, 14, 14, 0, Math.PI, true); ctx.lineTo(-50, 14); ctx.closePath(); };
  fillP(ctx, P.wall, deck); shade(ctx, P, deck, [-50, -16, 50, 14], { spacing: 3.2, angle: -0.2, color: P.mShade, alpha: 0.4 }); strokeP(ctx, P, 1.2, deck);
  pen(ctx, P, 0.7); ctx.beginPath(); ctx.moveTo(-50, -2); ctx.quadraticCurveTo(0, -12, 50, -2); ctx.stroke();
  pen(ctx, P, 0.8, P.water); ctx.beginPath(); ctx.moveTo(-26, 18); ctx.lineTo(-4, 18); ctx.moveTo(4, 20); ctx.lineTo(24, 20); ctx.stroke();
}
function bridgeWood(ctx, P) {
  const deck = () => ctx.rect(-48, -4, 96, 8);
  fillP(ctx, P.wall, deck); strokeP(ctx, P, 1.1, deck);
  pen(ctx, P, 0.6); ctx.beginPath(); for (let x = -44; x < 48; x += 6) { ctx.moveTo(x, -4); ctx.lineTo(x, 4); } ctx.stroke();
  pen(ctx, P, 1); ctx.beginPath(); for (let x = -40; x <= 40; x += 20) { ctx.moveTo(x, -4); ctx.lineTo(x, -14); ctx.moveTo(x, 4); ctx.lineTo(x, 14); } ctx.moveTo(-44, -12); ctx.lineTo(44, -12); ctx.stroke();
}
function signpost(ctx, P) {
  pen(ctx, P, 1.6); ctx.beginPath(); ctx.moveTo(0, 30); ctx.lineTo(0, -30); ctx.stroke();
  const b1 = () => polyPath(ctx, [[-2, -26], [22, -26], [28, -21], [22, -16], [-2, -16]], true);
  const b2 = () => polyPath(ctx, [[2, -10], [-22, -10], [-28, -5], [-22, 0], [2, 0]], true);
  for (const b of [b1, b2]) { fillP(ctx, P.wall, b); strokeP(ctx, P, 1, b); }
  pen(ctx, P, 0.9); ctx.beginPath(); ctx.moveTo(-8, 30); ctx.lineTo(8, 30); ctx.stroke();
}
function tent(ctx, P) {
  const t = () => polyPath(ctx, [[-26, 20], [0, -20], [26, 20]], true);
  fillP(ctx, P.wall, t); shade(ctx, P, () => polyPath(ctx, [[0, -20], [26, 20], [4, 20]], true), [0, -20, 26, 20], { spacing: 2, color: P.mShade }); strokeP(ctx, P, 1.2, t);
  fillP(ctx, P.ink, () => polyPath(ctx, [[-5, 20], [0, 4], [5, 20]], true));
  pen(ctx, P, 0.8); ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(0, -28); ctx.stroke(); fillP(ctx, P.accent, () => polyPath(ctx, [[0, -28], [7, -26], [0, -24]], true));
  // fire
  pen(ctx, P, 0.8); ctx.beginPath(); ctx.moveTo(30, 20); ctx.lineTo(42, 14); ctx.moveTo(42, 20); ctx.lineTo(30, 14); ctx.stroke();
  fillP(ctx, P.accent, () => { ctx.moveTo(36, 16); ctx.quadraticCurveTo(30, 8, 36, 2); ctx.quadraticCurveTo(42, 8, 36, 16); });
}

// ---------- ships ----------
function hull(ctx, P, x0, x1, y, d) { const p = () => { ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.quadraticCurveTo(x1 - 6, y + d, x1 - 16, y + d); ctx.lineTo(x0 + 10, y + d); ctx.quadraticCurveTo(x0 + 2, y + d * 0.6, x0, y); }; fillP(ctx, P.hatch ? P.wall : '#c9a888', p); shade(ctx, P, p, [x0, y, x1, y + d], { spacing: 1.6, angle: 0, color: '#b08f70', alpha: 0.5 }); strokeP(ctx, P, 1.1, p); }
function sail(ctx, P, x, top, bot, w) { const s = () => { ctx.moveTo(x - w, top); ctx.quadraticCurveTo(x + w * 0.4, (top + bot) / 2, x - w, bot); ctx.lineTo(x + w, bot); ctx.quadraticCurveTo(x + w * 1.4, (top + bot) / 2, x + w, top); ctx.closePath(); }; fillP(ctx, P.paperLight, s); strokeP(ctx, P, 0.9, s); }
function ship(ctx, P, kind) {
  pen(ctx, P, 0.9, P.water); ctx.beginPath(); ctx.moveTo(-56, 26); ctx.quadraticCurveTo(-40, 23, -30, 26); ctx.moveTo(26, 26); ctx.quadraticCurveTo(40, 23, 56, 26); ctx.stroke();
  if (kind === 'galleon') {
    hull(ctx, P, -46, 50, 10, 16);
    pen(ctx, P, 1.1); ctx.beginPath(); for (const x of [-20, 6, 30]) { ctx.moveTo(x, 10); ctx.lineTo(x, -46 + Math.abs(x - 6) * 0.4); } ctx.moveTo(50, 8); ctx.lineTo(64, -6); ctx.stroke();
    for (const [x, s] of [[-20, 0.8], [6, 1], [30, 0.85]]) { sail(ctx, P, x, -40 * s, -16 * s, 10 * s); sail(ctx, P, x, -12 * s, 4, 12 * s); }
    fillP(ctx, P.accent, () => polyPath(ctx, [[6, -46], [18, -44], [6, -42]], true));
  } else if (kind === 'sloop') {
    hull(ctx, P, -34, 36, 10, 12);
    pen(ctx, P, 1.1); ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(0, -44); ctx.stroke();
    const s = () => { ctx.moveTo(2, -42); ctx.quadraticCurveTo(22, -16, 30, 6); ctx.lineTo(2, 6); ctx.closePath(); }; fillP(ctx, P.paperLight, s); strokeP(ctx, P, 0.9, s);
    const j = () => { ctx.moveTo(-2, -38); ctx.quadraticCurveTo(-14, -14, -28, 4); ctx.lineTo(-2, 4); ctx.closePath(); }; fillP(ctx, P.paperLight, j); strokeP(ctx, P, 0.9, j);
  } else { // elven swan ship
    const h = () => { ctx.moveTo(-40, 8); ctx.quadraticCurveTo(-10, 28, 34, 10); ctx.bezierCurveTo(44, 4, 46, -16, 40, -26); ctx.bezierCurveTo(36, -32, 30, -28, 34, -22); ctx.bezierCurveTo(40, -12, 36, 2, 24, 6); ctx.lineTo(-40, 8); ctx.closePath(); };
    fillP(ctx, P.paperLight, h); strokeP(ctx, P, 1.2, h);
    pen(ctx, P, 0.6); ctx.beginPath(); for (let i = 0; i < 4; i++) { ctx.moveTo(-30 + i * 10, 9); ctx.quadraticCurveTo(-24 + i * 10, 13, -18 + i * 10, 10); } ctx.stroke();
    leaf(ctx, P, -40, 8, 14, Math.PI + 0.5, 0.35);
    pen(ctx, P, 1); ctx.beginPath(); ctx.moveTo(-4, 8); ctx.lineTo(-4, -44); ctx.stroke();
    const s = () => { ctx.moveTo(-4, -42); ctx.bezierCurveTo(16, -36, 20, -10, 14, 2); ctx.lineTo(-4, 2); ctx.closePath(); }; fillP(ctx, P.ribbon, s); strokeP(ctx, P, 0.9, s);
    leaf(ctx, P, 0, -14, 12, -Math.PI / 2.4, 0.4);
  }
}
function rowboat(ctx, P) {
  hull(ctx, P, -26, 26, 0, 9);
  pen(ctx, P, 1); ctx.beginPath(); ctx.moveTo(-10, 2); ctx.lineTo(-26, 16); ctx.moveTo(10, 2); ctx.lineTo(26, 16); ctx.stroke();
  pen(ctx, P, 0.8, P.water); ctx.beginPath(); ctx.moveTo(-34, 14); ctx.quadraticCurveTo(-22, 11, -12, 14); ctx.moveTo(12, 14); ctx.quadraticCurveTo(22, 11, 34, 14); ctx.stroke();
}

// ---------- compass roses ----------
function starPoints(ctx, P, n, R, rIn, offset = 0, dark = P.ink, light = P.paperLight) {
  for (let k = 0; k < n; k++) {
    const a = -Math.PI / 2 + offset + k * Math.PI * 2 / n; const da = Math.PI / n;
    const tip = [Math.cos(a) * R, Math.sin(a) * R], l = [Math.cos(a - da) * rIn, Math.sin(a - da) * rIn], r = [Math.cos(a + da) * rIn, Math.sin(a + da) * rIn];
    fillP(ctx, dark, () => polyPath(ctx, [[0, 0], tip, l], true)); fillP(ctx, light, () => polyPath(ctx, [[0, 0], tip, r], true));
    strokeP(ctx, P, 0.8, () => polyPath(ctx, [[0, 0], l, tip, r], true));
  }
}
function letterN(ctx, P, y, s = 7) { strokeP(ctx, P, 1.3, () => { ctx.moveTo(-s * 0.45, y + s / 2); ctx.lineTo(-s * 0.45, y - s / 2); ctx.lineTo(s * 0.45, y + s / 2); ctx.lineTo(s * 0.45, y - s / 2); }); }
function ticks(ctx, P, r0, r1, n) { pen(ctx, P, 0.6); ctx.beginPath(); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; const rr = i % (n / 8) === 0 ? r0 - (r1 - r0) : r0; ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); } ctx.stroke(); }
function compass(ctx, P, kind) {
  if (kind === 'simple') {
    strokeP(ctx, P, 1, () => circle(ctx, 0, 0, 26));
    starPoints(ctx, P, 4, 44, 8);
    letterN(ctx, P, -52);
  } else if (kind === 'eight') {
    fillP(ctx, P.paperLight, () => circle(ctx, 0, 0, 34)); strokeP(ctx, P, 1.2, () => circle(ctx, 0, 0, 34)); strokeP(ctx, P, 0.7, () => circle(ctx, 0, 0, 30)); ticks(ctx, P, 30, 34, 64);
    starPoints(ctx, P, 4, 30, 6, Math.PI / 4); starPoints(ctx, P, 4, 48, 8);
    letterN(ctx, P, -56);
  } else if (kind === 'sixteen') {
    strokeP(ctx, P, 1.3, () => circle(ctx, 0, 0, 40)); strokeP(ctx, P, 0.7, () => circle(ctx, 0, 0, 36)); ticks(ctx, P, 36, 40, 128); strokeP(ctx, P, 0.6, () => circle(ctx, 0, 0, 20));
    starPoints(ctx, P, 8, 26, 4, Math.PI / 8); starPoints(ctx, P, 4, 36, 6, Math.PI / 4); starPoints(ctx, P, 4, 52, 8);
    // elven leaf as north marker
    leaf(ctx, P, 0, -54, 14, -Math.PI / 2, 0.45);
    for (const s of [-1, 1]) leaf(ctx, P, 0, -54, 9, -Math.PI / 2 + s * 0.8, 0.4);
    fillP(ctx, P.ink, () => circle(ctx, 0, 0, 2.6));
  } else if (kind === 'elven') {
    // interlaced ring + eight-point star + vine leaves
    const pts = []; const N = 240; for (let i = 0; i < N; i++) { const t = i / N * Math.PI * 2; const r = 36 + 3.2 * Math.cos(8 * t); pts.push([Math.cos(t) * r, Math.sin(t) * r, Math.sin(8 * t)]); }
    const pts2 = []; for (let i = 0; i < N; i++) { const t = i / N * Math.PI * 2; const r = 36 - 3.2 * Math.cos(8 * t); pts2.push([Math.cos(t) * r, Math.sin(t) * r, -Math.sin(8 * t)]); }
    ribbonInterlace(ctx, P, [pts, pts2], 2.4);
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + Math.PI / 8; leaf(ctx, P, Math.cos(a) * 41, Math.sin(a) * 41, 9, a, 0.4); }
    starPoints(ctx, P, 4, 32, 5, Math.PI / 4); starPoints(ctx, P, 4, 54, 7);
    letterN(ctx, P, -62);
  } else { // arrow
    const a = () => polyPath(ctx, [[0, -44], [9, 10], [0, 2], [-9, 10]], true);
    fillP(ctx, P.ink, () => polyPath(ctx, [[0, -44], [0, 2], [-9, 10]], true)); fillP(ctx, P.paperLight, () => polyPath(ctx, [[0, -44], [9, 10], [0, 2]], true)); strokeP(ctx, P, 1, a);
    pen(ctx, P, 1); ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, 34); ctx.moveTo(-6, 28); ctx.lineTo(6, 28); ctx.stroke();
    letterN(ctx, P, -54);
  }
}
function ribbonInterlace(ctx, P, curves, width) {
  // draw several closed 3D curves together, sorted by depth
  const K = 3; const chunks = [];
  curves.forEach((pts, ci) => { const n = pts.length; for (let i = 0; i < n; i += K) { const idx = []; for (let j = i; j <= i + K; j++) idx.push(j % n); chunks.push({ ci, idx, z: pts[idx[1]][2] }); } });
  chunks.sort((a, b) => a.z - b.z);
  const edge = Math.max(0.8, width * 0.2);
  for (const c of chunks) {
    const pts = curves[c.ci], n = pts.length;
    const ext = [(c.idx[0] - 1 + n) % n, ...c.idx, (c.idx[c.idx.length - 1] + 1) % n];
    ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    ctx.strokeStyle = P.ink; ctx.lineWidth = width + edge * 2; ctx.beginPath(); polyPath(ctx, c.idx.map(k => pts[k])); ctx.stroke();
    ctx.strokeStyle = P.ribbon; ctx.lineWidth = width; ctx.beginPath(); polyPath(ctx, ext.map(k => pts[k])); ctx.stroke();
  }
}

// ---------- elven ornaments ----------
function torusKnot(p, q, a, b, R, N = 360) {
  const pts = [];
  for (let i = 0; i < N; i++) { const t = i / N * Math.PI * 2 * (p > 1 && q % p === 0 ? 1 : 1); const T = t; const r = (b + a * Math.cos(q * T / 1)) * R; pts.push([r * Math.cos(p * T), r * Math.sin(p * T), -Math.sin(q * T)]); }
  return pts;
}
function knot(ctx, P, kind) {
  let pts, w = 5;
  if (kind === 'trefoil') {
    pts = []; const N = 360; for (let i = 0; i < N; i++) { const t = i / N * Math.PI * 2; pts.push([(Math.sin(t) + 2 * Math.sin(2 * t)) * 14, (Math.cos(t) - 2 * Math.cos(2 * t)) * -14 + 4, -Math.sin(3 * t)]); }
    // interlaced circle through the lobes
    const c = []; for (let i = 0; i < 360; i++) { const t = i / 360 * Math.PI * 2; c.push([Math.cos(t) * 25, Math.sin(t) * 25 + 4, Math.cos(6 * t - 0.5)]); }
    ribbonInterlace(ctx, P, [pts, c], 4.4); return;
  }
  if (kind === 'star') pts = torusKnot(2, 5, 0.55, 1, 30);
  else if (kind === 'quad') pts = torusKnot(3, 4, 0.5, 1, 30);
  else if (kind === 'ring') { pts = torusKnot(3, 8, 0.22, 1, 40); w = 3.6; }
  else if (kind === 'leaves') { pts = torusKnot(2, 3, 0.5, 1, 28); }
  ribbonInterlace(ctx, P, [pts], w);
  if (kind === 'leaves') for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + k * Math.PI * 2 / 3 + Math.PI / 3; leaf(ctx, P, Math.cos(a) * 32, Math.sin(a) * 32, 16, a, 0.38); leaf(ctx, P, Math.cos(a) * 32, Math.sin(a) * 32, 11, a + 0.7, 0.38); leaf(ctx, P, Math.cos(a) * 32, Math.sin(a) * 32, 11, a - 0.7, 0.38); }
}
function vineScroll(ctx, P, rng, W, H, corner = false) {
  // Art-Nouveau whiplash stem with spirals and leaves
  let stem;
  if (corner) stem = sampleBezier([-W / 2 + 6, H / 2 - 4], [-W / 2 + 4, -H / 4], [-W / 4, -H / 2 + 4], [W / 2 - 4, -H / 2 + 6], 60);
  else stem = sampleBezier([-W / 2 + 10, 4], [-W / 6, -H * 0.9], [W / 6, H * 0.9], [W / 2 - 10, -4], 60);
  const sp1 = spiralPts(stem[0][0] + 8, stem[0][1], 8, 1.1, Math.PI, corner ? -1 : 1, 30);
  const last = stem[stem.length - 1];
  const sp2 = spiralPts(last[0] - 8, last[1], 8, 1.1, 0, corner ? 1 : 1, 30);
  ribbonFlat(ctx, P, () => polyPath(ctx, [...sp1.slice().reverse(), ...stem, ...sp2]), 2.2);
  // tendrils
  for (let i = 1; i < 5; i++) {
    const p = stem[i * 12]; const q = stem[i * 12 + 1]; const ang = Math.atan2(q[1] - p[1], q[0] - p[0]); const side = i % 2 ? -1 : 1;
    const a = ang + side * 1.1;
    leaf(ctx, P, p[0], p[1], 13 + rng() * 4, a, 0.36);
    if (i % 2 === 0) { const s = spiralPts(p[0] + Math.cos(ang - side * 1.2) * 8, p[1] + Math.sin(ang - side * 1.2) * 8, 5, 1, ang, -side, 16); strokeP(ctx, P, 0.9, () => polyPath(ctx, [[p[0], p[1]], ...s])); }
    else { fillP(ctx, P.accent, () => circle(ctx, p[0] + Math.cos(ang - side * 1.4) * 7, p[1] + Math.sin(ang - side * 1.4) * 7, 2)); }
  }
}
function borderStrip(ctx, P, W, H) {
  const n = 5; const seg = W / n; const pts = [];
  for (let i = 0; i <= 200; i++) { const x = -W / 2 + i / 200 * W; pts.push([x, Math.sin((x + W / 2) / seg * Math.PI * 2) * H * 0.22]); }
  pen(ctx, P, 1.1); ctx.beginPath(); ctx.moveTo(-W / 2, -H / 2 + 2); ctx.lineTo(W / 2, -H / 2 + 2); ctx.moveTo(-W / 2, H / 2 - 2); ctx.lineTo(W / 2, H / 2 - 2); ctx.stroke();
  pen(ctx, P, 0.5); ctx.beginPath(); ctx.moveTo(-W / 2, -H / 2 + 5); ctx.lineTo(W / 2, -H / 2 + 5); ctx.moveTo(-W / 2, H / 2 - 5); ctx.lineTo(W / 2, H / 2 - 5); ctx.stroke();
  ribbonFlat(ctx, P, () => polyPath(ctx, pts), 1.8);
  for (let i = 0; i < n * 2; i++) {
    const x = -W / 2 + (i + 0.5) * seg / 2; const up = i % 2 === 0; const y = up ? -H * 0.22 : H * 0.22;
    leaf(ctx, P, x, y, H * 0.22, up ? Math.PI / 2 + 0.5 : -Math.PI / 2 - 0.5, 0.4);
    const s = spiralPts(x + (up ? 6 : -6), y + (up ? 3 : -3), 4.5, 0.9, up ? Math.PI : 0, 1, 14); strokeP(ctx, P, 0.8, () => polyPath(ctx, s));
  }
}
function cornerPiece(ctx, P, rng, S) {
  const o = -S / 2 + 4;
  pen(ctx, P, 1.2); ctx.beginPath(); ctx.moveTo(o, S / 2); ctx.lineTo(o, o); ctx.lineTo(S / 2, o); ctx.stroke();
  pen(ctx, P, 0.6); ctx.beginPath(); ctx.moveTo(o + 5, S / 2); ctx.lineTo(o + 5, o + 5); ctx.lineTo(S / 2, o + 5); ctx.stroke();
  // two mirrored whiplash scrolls
  for (const flip of [1, -1]) {
    ctx.save(); if (flip < 0) { ctx.rotate(Math.PI / 2); ctx.scale(1, -1); }
    const stem = sampleBezier([o + 8, o + 8], [o + 30, o + 6], [o + 44, o + 24], [o + 60, o + 12], 30);
    const end = stem[stem.length - 1];
    const sp = spiralPts(end[0] - 6, end[1] - 1, 7, 1.2, 0.2, -1, 26);
    ribbonFlat(ctx, P, () => polyPath(ctx, [...stem, ...sp]), 1.8);
    leaf(ctx, P, stem[12][0], stem[12][1], 12, 0.9, 0.38); leaf(ctx, P, stem[20][0], stem[20][1], 10, -0.9, 0.38);
    ctx.restore();
  }
  ctx.save(); ctx.translate(o + 14, o + 14); ctx.scale(0.36, 0.36); knot(ctx, P, 'trefoil'); ctx.restore();
}
function divider(ctx, P, W) {
  for (const s of [-1, 1]) {
    ctx.save(); ctx.scale(s, 1);
    const stem = sampleBezier([6, 0], [24, -10], [48, 10], [W / 2 - 14, 0], 40);
    const end = stem[stem.length - 1];
    ribbonFlat(ctx, P, () => polyPath(ctx, [...stem, ...spiralPts(end[0] - 4, end[1] - 5, 6, 1.1, Math.PI / 2, -1, 20)]), 1.6);
    leaf(ctx, P, stem[14][0], stem[14][1], 10, -0.9, 0.38); leaf(ctx, P, stem[26][0], stem[26][1], 9, 0.9, 0.38);
    ctx.restore();
  }
  const d = () => polyPath(ctx, [[0, -9], [7, 0], [0, 9], [-7, 0]], true); fillP(ctx, P.accent, d); strokeP(ctx, P, 0.9, d);
}
function rosette(ctx, P) {
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 - Math.PI / 2; leaf(ctx, P, Math.cos(a) * 8, Math.sin(a) * 8, 26, a, 0.42); }
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 - Math.PI / 2 + Math.PI / 6; leaf(ctx, P, Math.cos(a) * 10, Math.sin(a) * 10, 15, a, 0.4); }
  const c = []; for (let i = 0; i < 240; i++) { const t = i / 240 * Math.PI * 2; c.push([Math.cos(t) * 24, Math.sin(t) * 24, Math.cos(12 * t)]); }
  ribbonInterlace(ctx, P, [c], 2.4);
  fillP(ctx, P.paperLight, () => circle(ctx, 0, 0, 7)); strokeP(ctx, P, 1, () => circle(ctx, 0, 0, 7));
  const st = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; st.push([Math.cos(a) * (i % 2 ? 2 : 5), Math.sin(a) * (i % 2 ? 2 : 5)]); }
  fillP(ctx, P.accent, () => polyPath(ctx, st, true));
}

// ---------- cartouches ----------
function banner(ctx, P) {
  const W = 300, h = 22;
  const wave = (y) => (x) => y + Math.sin(x / W * Math.PI * 2) * 5;
  const top = wave(-h / 2), bot = wave(h / 2);
  const body = () => { ctx.moveTo(-110, top(-110)); for (let x = -110; x <= 110; x += 5) ctx.lineTo(x, top(x)); for (let x = 110; x >= -110; x -= 5) ctx.lineTo(x, bot(x)); ctx.closePath(); };
  for (const s of [-1, 1]) { // tails
    const x0 = s * 104; const tail = () => polyPath(ctx, [[x0, top(x0) + 8], [x0 + s * 42, top(x0) + 6], [x0 + s * 30, top(x0) + 20], [x0 + s * 42, top(x0) + 34], [x0, top(x0) + 30]], true);
    fillP(ctx, P.ribbon, tail); shade(ctx, P, tail, [x0 - 50, -30, x0 + 50, 60], { spacing: 2, angle: -0.8, color: P.mShade, alpha: 0.5 }); strokeP(ctx, P, 1.1, tail);
    const fold = () => polyPath(ctx, [[s * 110, top(s * 110)], [s * 110, bot(s * 110)], [x0, top(x0) + 30], [x0, top(x0) + 8]], true);
    fillP(ctx, P.hatch ? P.mShade : P.mShade, fold); strokeP(ctx, P, 1, fold);
  }
  fillP(ctx, P.ribbon, body); strokeP(ctx, P, 1.2, body);
  pen(ctx, P, 0.5); ctx.beginPath(); for (let x = -106; x <= 106; x += 4) ctx.lineTo(x, top(x) + 3); ctx.moveTo(-106, bot(-106) - 3); for (let x = -106; x <= 106; x += 4) ctx.lineTo(x, bot(x) - 3); ctx.stroke();
}
function cartouche(ctx, P) {
  // scroll ends
  for (const s of [-1, 1]) {
    const sp = spiralPts(s * 112, 0, 18, 1.3, s > 0 ? Math.PI : 0, s, 40);
    ribbonFlat(ctx, P, () => polyPath(ctx, [[s * 90, -48], [s * 112, -30], ...sp]), 3);
    ribbonFlat(ctx, P, () => polyPath(ctx, [[s * 90, 48], [s * 108, 30], [s * 114, 14]]), 3);
  }
  fillP(ctx, P.ribbon, () => ctx.ellipse(0, 0, 104, 58, 0, 0, Math.PI * 2));
  strokeP(ctx, P, 1.6, () => ctx.ellipse(0, 0, 104, 58, 0, 0, Math.PI * 2));
  strokeP(ctx, P, 0.7, () => ctx.ellipse(0, 0, 97, 52, 0, 0, Math.PI * 2));
  for (const s of [-1, 1]) { leaf(ctx, P, 0, s * 58, 16, s * Math.PI / 2 - 0.6, 0.4); leaf(ctx, P, 0, s * 58, 16, s * Math.PI / 2 + 0.6, 0.4); fillP(ctx, P.accent, () => circle(ctx, 0, s * 60, 3)); }
}
function plaque(ctx, P) {
  const W = 124, H = 54, r = 12;
  const p = (w, h, rr) => () => { ctx.moveTo(-w + rr, -h); ctx.lineTo(w - rr, -h); ctx.arc(w, -h, rr, Math.PI, Math.PI / 2, true); ctx.lineTo(w, h - rr); ctx.arc(w, h, rr, -Math.PI / 2, Math.PI, true); ctx.lineTo(-w + rr, h); ctx.arc(-w, h, rr, 0, -Math.PI / 2, true); ctx.lineTo(-w, -h + rr); ctx.arc(-w, -h, rr, Math.PI / 2, 0, true); ctx.closePath(); };
  fillP(ctx, P.ribbon, p(W, H, r)); strokeP(ctx, P, 1.6, p(W, H, r)); strokeP(ctx, P, 0.7, p(W - 5, H - 5, r - 2));
  for (const [x, y] of [[-W, -H], [W, -H], [W, H], [-W, H]]) { fillP(ctx, P.accent, () => circle(ctx, x * 0.92, y * 0.82, 2.4)); }
}
function scaleBar(ctx, P) {
  const x0 = -140, x1 = 140, y = 0, h = 8, n = 6;
  for (let i = 0; i < n; i++) { const xa = x0 + i * (x1 - x0) / n; const r = () => ctx.rect(xa, y - h / 2, (x1 - x0) / n, h); fillP(ctx, i % 2 ? P.paperLight : P.ink, r); }
  strokeP(ctx, P, 1, () => ctx.rect(x0, y - h / 2, x1 - x0, h));
  pen(ctx, P, 0.8); ctx.beginPath(); for (let i = 0; i <= n; i++) { const x = x0 + i * (x1 - x0) / n; ctx.moveTo(x, y + h / 2); ctx.lineTo(x, y + h / 2 + 6); } ctx.stroke();
}
function shield(ctx, P) {
  const s = (k) => () => { ctx.moveTo(-36 * k, -44 * k); ctx.lineTo(36 * k, -44 * k); ctx.lineTo(36 * k, -6 * k); ctx.bezierCurveTo(36 * k, 22 * k, 14 * k, 38 * k, 0, 48 * k); ctx.bezierCurveTo(-14 * k, 38 * k, -36 * k, 22 * k, -36 * k, -6 * k); ctx.closePath(); };
  fillP(ctx, P.ribbon, s(1)); strokeP(ctx, P, 1.6, s(1)); strokeP(ctx, P, 0.7, s(0.88));
}

// ---------- frames (drawn to the given w,h in real pixels) ----------
function frameSimple(ctx, P, w, h) {
  const u = Math.min(w, h) / 600; const m = 14 * u;
  pen(ctx, P, 3 * u); ctx.strokeRect(-w / 2 + m, -h / 2 + m, w - 2 * m, h - 2 * m);
  pen(ctx, P, 1 * u); ctx.strokeRect(-w / 2 + m + 7 * u, -h / 2 + m + 7 * u, w - 2 * m - 14 * u, h - 2 * m - 14 * u);
  const s = 14 * u; for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const x = sx * (w / 2 - m) - (sx > 0 ? s : 0), y = sy * (h / 2 - m) - (sy > 0 ? s : 0); ctx.fillStyle = P.paperLight; ctx.fillRect(x, y, s, s); pen(ctx, P, 1.6 * u); ctx.strokeRect(x, y, s, s); ctx.fillStyle = P.ink; ctx.fillRect(x + s * 0.35, y + s * 0.35, s * 0.3, s * 0.3); }
}
function frameGraticule(ctx, P, w, h) {
  const u = Math.min(w, h) / 600; const m = 12 * u, b = 8 * u;
  const x0 = -w / 2 + m, y0 = -h / 2 + m, x1 = w / 2 - m, y1 = h / 2 - m;
  ctx.fillStyle = P.paperLight; ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.rect(x0 + b, y1 - b, x1 - x0 - 2 * b, -(y1 - y0 - 2 * b)); ctx.fill('evenodd');
  const seg = 30 * u; ctx.fillStyle = P.ink;
  for (let x = x0 + b, i = 0; x < x1 - b; x += seg, i++) if (i % 2 === 0) { const ww = Math.min(seg, x1 - b - x); ctx.fillRect(x, y0, ww, b); ctx.fillRect(x, y1 - b, ww, b); }
  for (let y = y0 + b, i = 0; y < y1 - b; y += seg, i++) if (i % 2 === 0) { const hh = Math.min(seg, y1 - b - y); ctx.fillRect(x0, y, b, hh); ctx.fillRect(x1 - b, y, b, hh); }
  pen(ctx, P, 2 * u); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); pen(ctx, P, 1 * u); ctx.strokeRect(x0 + b, y0 + b, x1 - x0 - 2 * b, y1 - y0 - 2 * b);
  pen(ctx, P, 0.8 * u); ctx.strokeRect(x0 + b + 4 * u, y0 + b + 4 * u, x1 - x0 - 2 * b - 8 * u, y1 - y0 - 2 * b - 8 * u);
}
function frameOrnate(ctx, P, w, h, rng) {
  const u = Math.min(w, h) / 600; const m = 16 * u;
  pen(ctx, P, 2.2 * u); ctx.strokeRect(-w / 2 + m, -h / 2 + m, w - 2 * m, h - 2 * m);
  pen(ctx, P, 0.9 * u); ctx.strokeRect(-w / 2 + m + 6 * u, -h / 2 + m + 6 * u, w - 2 * m - 12 * u, h - 2 * m - 12 * u);
  const S = 110 * u / 1; // corner ornament size in px
  for (const [sx, sy, rot] of [[-1, -1, 0], [1, -1, Math.PI / 2], [1, 1, Math.PI], [-1, 1, -Math.PI / 2]]) {
    ctx.save(); ctx.translate(sx * (w / 2 - m - 6 * u), sy * (h / 2 - m - 6 * u)); ctx.rotate(rot); ctx.scale(S / 100, S / 100); ctx.translate(46, 46);
    // backing to hide border lines under the ornament
    cornerFlourish(ctx, P, rng);
    ctx.restore();
  }
  // mid-edge flourishes
  for (const [x, y, r] of [[0, -h / 2 + m + 3 * u, 0], [0, h / 2 - m - 3 * u, Math.PI], [-w / 2 + m + 3 * u, 0, -Math.PI / 2], [w / 2 - m - 3 * u, 0, Math.PI / 2]]) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(r); ctx.scale(S / 130, S / 130); divider(ctx, P, 120); ctx.restore();
  }
}
function cornerFlourish(ctx, P, rng) {
  const o = -46;
  fillP(ctx, P.ribbon, () => { ctx.moveTo(o - 2, o - 2); ctx.lineTo(o + 34, o - 2); ctx.quadraticCurveTo(o + 10, o + 10, o - 2, o + 34); ctx.closePath(); });
  for (const flip of [1, -1]) {
    ctx.save(); if (flip < 0) { ctx.rotate(Math.PI / 2); ctx.scale(1, -1); ctx.translate(0, 0); }
    const stem = sampleBezier([o + 4, o + 4], [o + 34, o + 0], [o + 54, o + 22], [o + 80, o + 8], 36);
    const end = stem[stem.length - 1];
    ribbonFlat(ctx, P, () => polyPath(ctx, [...stem, ...spiralPts(end[0] - 7, end[1] + 1, 8, 1.25, 0, 1, 26)]), 2);
    leaf(ctx, P, stem[14][0], stem[14][1], 14, 1.0, 0.38); leaf(ctx, P, stem[22][0], stem[22][1], 12, -0.7, 0.38); leaf(ctx, P, stem[28][0], stem[28][1], 9, 1.2, 0.38);
    ctx.restore();
  }
  ctx.save(); ctx.translate(o + 12, o + 12); ctx.scale(0.42, 0.42); rosette(ctx, P); ctx.restore();
}
function frameElven(ctx, P, w, h) {
  const u = Math.min(w, h) / 600; const m = 20 * u, band = 9 * u;
  const x0 = -w / 2 + m, y0 = -h / 2 + m, x1 = w / 2 - m, y1 = h / 2 - m;
  // two interlaced ribbons running around the border (sinusoidal braid)
  const perim = 2 * ((x1 - x0) + (y1 - y0)); const N = Math.round(perim / (3 * u)); const waves = Math.round(perim / (60 * u));
  const at = (d) => { let s = d; const W = x1 - x0, H = y1 - y0; if (s < W) return [x0 + s, y0, 0, 1]; s -= W; if (s < H) return [x1, y0 + s, -1, 0]; s -= H; if (s < W) return [x1 - s, y1, 0, -1]; s -= W; return [x0, y1 - s, 1, 0]; };
  const c1 = [], c2 = [];
  for (let i = 0; i < N; i++) { const d = i / N * perim; const [x, y, nx, ny] = at(d); const ph = d / perim * waves * Math.PI * 2; const off = Math.sin(ph) * band * 0.5; c1.push([x + nx * off, y + ny * off, Math.cos(ph)]); c2.push([x - nx * off, y - ny * off, -Math.cos(ph)]); }
  pen(ctx, P, 1.4 * u); ctx.strokeRect(x0 - band, y0 - band, x1 - x0 + 2 * band, y1 - y0 + 2 * band); ctx.strokeRect(x0 + band, y0 + band, x1 - x0 - 2 * band, y1 - y0 - 2 * band);
  ribbonInterlace(ctx, P, [c1, c2], 2.4 * u);
  const S = 70 * u;
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) { ctx.save(); ctx.translate(x, y); ctx.scale(S / 80, S / 80); fillP(ctx, P.ribbon, () => circle(ctx, 0, 0, 36)); knot(ctx, P, 'leaves'); ctx.restore(); }
}

// ---------- registry ----------
// w,h are design-space sizes; draw(ctx,P,rng,W,H) draws centred on 0,0.
const S = [];
const add = (key, cat, w, h, draw, extra = {}) => S.push({ key, cat, w, h, draw, ...extra });

add('mtn-peak', 'mountains', 100, 80, (c, P, r) => { peak(c, P, r, 0, 38, 46, 72); groundLines(c, P, r, -50, 50, 38); });
add('mtn-twin', 'mountains', 120, 80, (c, P, r) => { peak(c, P, r, 22, 32, 34, 54); peak(c, P, r, -10, 38, 44, 74); });
add('mtn-range', 'mountains', 160, 80, (c, P, r) => { peak(c, P, r, -40, 30, 34, 50); peak(c, P, r, 44, 32, 36, 56); peak(c, P, r, 2, 38, 44, 74); });
add('mtn-snow', 'mountains', 100, 90, (c, P, r) => { peak(c, P, r, 0, 42, 46, 84, { snow: true }); });
add('mtn-snowrange', 'mountains', 150, 90, (c, P, r) => { peak(c, P, r, -34, 36, 34, 60, { snow: true }); peak(c, P, r, 36, 38, 34, 58, { snow: true }); peak(c, P, r, 0, 44, 42, 86, { snow: true }); });
add('mtn-small', 'mountains', 70, 50, (c, P, r) => { peak(c, P, r, 0, 23, 32, 44); });
add('mtn-volcano', 'mountains', 100, 100, (c, P, r) => volcano(c, P, r));

add('hill-1', 'hills', 80, 40, (c, P, r) => hill(c, P, r, 0, 18, 36, 26));
add('hill-2', 'hills', 110, 44, (c, P, r) => { hill(c, P, r, 22, 16, 30, 20); hill(c, P, r, -14, 20, 36, 26); });
add('hill-3', 'hills', 140, 46, (c, P, r) => { hill(c, P, r, -40, 16, 28, 18); hill(c, P, r, 40, 16, 30, 20); hill(c, P, r, 0, 21, 38, 28); });

add('tree-pine', 'forests', 40, 80, (c, P, r) => conifer(c, P, r, 0, 38, 76));
add('tree-fir', 'forests', 44, 80, (c, P, r) => conifer(c, P, r, 0, 38, 76, { tiers: 4, wide: 0.42 }));
add('tree-oak', 'forests', 60, 70, (c, P, r) => decid(c, P, r, 0, 33, 66));
add('tree-elven', 'forests', 40, 100, (c, P, r) => elvenTree(c, P, r, 0, 48, 94));
add('forest-pine', 'forests', 120, 90, (c, P, r, W, H) => forest(c, P, r, 'p', 9, W, H), { scatterable: true });
add('forest-oak', 'forests', 120, 90, (c, P, r, W, H) => forest(c, P, r, 'd', 8, W, H), { scatterable: true });
add('forest-mixed', 'forests', 130, 90, (c, P, r, W, H) => forest(c, P, r, 'mixed', 10, W, H), { scatterable: true });

add('wave-crest', 'sea', 60, 34, (c, P) => waveCrest(c, P, 0, 12, 52));
add('wave-group', 'sea', 100, 50, (c, P) => { waveCrest(c, P, -26, 4, 40); waveCrest(c, P, 22, 0, 36); waveCrest(c, P, 0, 22, 34); });
add('sea-lines', 'sea', 120, 50, (c, P, r, W, H) => seaLines(c, P, r, W, H));
add('whirlpool', 'sea', 90, 90, (c, P) => whirlpool(c, P));
add('monster-serpent', 'monsters', 220, 90, (c, P, r) => serpent(c, P, r));
add('monster-kraken', 'monsters', 140, 100, (c, P, r) => kraken(c, P, r));
add('monster-whale', 'monsters', 150, 70, (c, P) => whale(c, P));

add('lake', 'rivers', 110, 70, (c, P, r) => lake(c, P, r));
add('swamp', 'rivers', 100, 60, (c, P, r) => swamp(c, P, r));
add('waterfall', 'rivers', 90, 80, (c, P, r) => waterfall(c, P, r));
add('spring', 'rivers', 70, 50, (c, P) => spring(c, P));

add('castle', 'settlements', 110, 110, (c, P) => castle(c, P));
add('tower', 'settlements', 40, 90, (c, P) => towerShape(c, P, 0, 42, 18, 54, { roof: true, roofH: 26, flag: true, windows: 3 }));
add('watchtower', 'settlements', 40, 80, (c, P) => towerShape(c, P, 0, 38, 20, 66, { windows: 3 }));
add('town', 'settlements', 110, 80, (c, P, r) => town(c, P, r));
add('village', 'settlements', 80, 50, (c, P, r) => village(c, P, r));
add('citadel', 'settlements', 110, 140, (c, P) => citadel(c, P));
add('ruins', 'settlements', 90, 60, (c, P, r) => ruins(c, P, r));
add('mark-capital', 'settlements', 34, 34, (c, P) => cityMark(c, P, 'capital'));
add('mark-city', 'settlements', 26, 26, (c, P) => cityMark(c, P, 'city'));
add('mark-village', 'settlements', 14, 14, (c, P) => cityMark(c, P, 'village'));

add('bridge-stone', 'roads', 110, 46, (c, P) => bridgeStone(c, P));
add('bridge-wood', 'roads', 110, 36, (c, P) => bridgeWood(c, P));
add('signpost', 'roads', 64, 70, (c, P) => signpost(c, P));
add('camp', 'roads', 100, 60, (c, P) => tent(c, P));

add('ship-galleon', 'ships', 130, 110, (c, P) => ship(c, P, 'galleon'));
add('ship-sloop', 'ships', 110, 90, (c, P) => ship(c, P, 'sloop'));
add('ship-elven', 'ships', 110, 90, (c, P) => ship(c, P, 'elven'));
add('ship-rowboat', 'ships', 80, 40, (c, P) => rowboat(c, P));

add('compass-simple', 'compass', 110, 120, (c, P) => { c.translate(0, 4); compass(c, P, 'simple'); });
add('compass-eight', 'compass', 110, 124, (c, P) => { c.translate(0, 4); compass(c, P, 'eight'); });
add('compass-sixteen', 'compass', 120, 130, (c, P) => { c.translate(0, 6); compass(c, P, 'sixteen'); });
add('compass-elven', 'compass', 120, 136, (c, P) => { c.translate(0, 6); compass(c, P, 'elven'); });
add('compass-arrow', 'compass', 40, 110, (c, P) => { c.translate(0, 6); compass(c, P, 'arrow'); });

add('knot-trefoil', 'elven', 100, 100, (c, P) => knot(c, P, 'trefoil'));
add('knot-star', 'elven', 100, 100, (c, P) => knot(c, P, 'star'));
add('knot-quad', 'elven', 100, 100, (c, P) => knot(c, P, 'quad'));
add('knot-ring', 'elven', 100, 100, (c, P) => knot(c, P, 'ring'));
add('knot-leaves', 'elven', 100, 100, (c, P) => knot(c, P, 'leaves'));
add('elven-rosette', 'elven', 90, 90, (c, P) => rosette(c, P));
add('vine-scroll', 'elven', 200, 60, (c, P, r, W, H) => vineScroll(c, P, r, W, H));
add('vine-corner', 'elven', 110, 110, (c, P, r, W, H) => vineScroll(c, P, r, W, H, true));
add('elven-border', 'elven', 300, 44, (c, P, r, W, H) => borderStrip(c, P, W, H));
add('elven-corner', 'elven', 110, 110, (c, P, r, W) => cornerPiece(c, P, r, W));
add('elven-divider', 'elven', 200, 30, (c, P, r, W) => divider(c, P, W));

add('banner', 'cartouches', 300, 80, (c, P) => banner(c, P));
add('cartouche', 'cartouches', 280, 140, (c, P) => cartouche(c, P));
add('plaque', 'cartouches', 280, 140, (c, P) => plaque(c, P));
add('scale-bar', 'cartouches', 300, 30, (c, P) => scaleBar(c, P));
add('shield', 'cartouches', 80, 100, (c, P) => shield(c, P));

add('frame-simple', 'frames', 0, 0, null, { frame: frameSimple });
add('frame-graticule', 'frames', 0, 0, null, { frame: frameGraticule });
add('frame-ornate', 'frames', 0, 0, null, { frame: frameOrnate });
add('frame-elven', 'frames', 0, 0, null, { frame: frameElven });

// ---------- starter set Hikaru can later replace with her own PNG/SVG ----------
function tuft(ctx, P, x, y, h) {
  pen(ctx, P, 0.8); ctx.beginPath();
  ctx.moveTo(x, y); ctx.quadraticCurveTo(x - h * 0.2, y - h * 0.6, x - h * 0.15, y - h);
  ctx.moveTo(x, y); ctx.quadraticCurveTo(x + h * 0.15, y - h * 0.55, x + h * 0.05, y - h * 0.9);
  ctx.stroke();
}
function biomePatch(ctx, P, rng, kind, W, H) {
  const n = kind === 'desert' || kind === 'snow' ? 7 : 11;
  for (let i = 0; i < n; i++) {
    const x = (rng() - 0.5) * W * 0.8, y = (rng() - 0.5) * H * 0.7;
    if (kind === 'forest' || kind === 'taiga') decid(ctx, P, rng, x, y + 8, 16 + rng() * 8);
    else if (kind === 'pine') conifer(ctx, P, rng, x, y + 10, 18 + rng() * 8);
    else if (kind === 'steppe' || kind === 'heath' || kind === 'meadow' || kind === 'savanna') tuft(ctx, P, x, y + 6, 8 + rng() * 5);
    else if (kind === 'desert' || kind === 'dunes') { pen(ctx, P, 0.8); ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.quadraticCurveTo(x, y - 5, x + 8, y); ctx.stroke(); }
    else if (kind === 'swamp' || kind === 'marsh') { tuft(ctx, P, x, y + 4, 10); fillP(ctx, P.waterFill, () => circle(ctx, x + 3, y + 5, 2.2)); }
    else if (kind === 'snow' || kind === 'tundra') { pen(ctx, P, 0.7); ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.lineTo(x + 3, y); ctx.moveTo(x, y - 3); ctx.lineTo(x, y + 3); ctx.stroke(); }
    else if (kind === 'fields' || kind === 'orchard') { pen(ctx, P, 0.7); ctx.strokeRect(x - 5, y - 3, 10, 6); }
    else if (kind === 'jungle') decid(ctx, P, rng, x, y + 8, 18);
    else if (kind === 'lava') { fillP(ctx, P.accent, () => circle(ctx, x, y, 2.4)); }
    else tuft(ctx, P, x, y, 8);
  }
}
const BIOMES = [
  ['biome-forest', 'forest'], ['biome-pine', 'pine'], ['biome-taiga', 'taiga'], ['biome-steppe', 'steppe'],
  ['biome-savanna', 'savanna'], ['biome-desert', 'desert'], ['biome-dunes', 'dunes'], ['biome-swamp', 'swamp'],
  ['biome-marsh', 'marsh'], ['biome-snow', 'snow'], ['biome-tundra', 'tundra'], ['biome-fields', 'fields'],
  ['biome-orchard', 'orchard'], ['biome-heath', 'heath'], ['biome-meadow', 'meadow'], ['biome-jungle', 'jungle'],
  ['biome-lava', 'lava'], ['biome-scrub', 'heath']
];
for (const [key, kind] of BIOMES) add(key, 'terrain', 120, 80, (c, P, r, W, H) => biomePatch(c, P, r, kind, W, H), { scatterable: true, biome: kind });

add('relief-valley', 'relief', 120, 50, (c, P) => {
  pen(c, P, 1.2); c.beginPath(); c.moveTo(-50, -8); c.quadraticCurveTo(-10, 16, 0, 10); c.quadraticCurveTo(16, 4, 50, -6); c.stroke();
  c.beginPath(); c.moveTo(-46, 6); c.quadraticCurveTo(0, 22, 46, 8); c.stroke();
});
add('relief-cliff', 'relief', 110, 46, (c, P, r) => {
  pen(c, P, 1.3); c.beginPath(); c.moveTo(-48, 8); 
  for (let x = -48; x <= 48; x += 8) c.lineTo(x, 8 - (r() * 10));
  c.stroke();
  pen(c, P, 0.7); c.beginPath(); for (let x = -40; x < 44; x += 7) { c.moveTo(x, 6); c.lineTo(x + 2, 16); } c.stroke();
});
add('relief-dunes', 'relief', 120, 40, (c, P) => {
  pen(c, P, 1); for (const y of [-6, 4, 12]) { c.beginPath(); c.moveTo(-50, y); c.quadraticCurveTo(-16, y - 8, 10, y); c.quadraticCurveTo(32, y + 6, 52, y - 2); c.stroke(); }
});
add('relief-plateau', 'relief', 110, 50, (c, P) => {
  const path = () => { c.moveTo(-40, 16); c.lineTo(-28, -8); c.lineTo(30, -10); c.lineTo(42, 16); };
  fillP(c, P.mFill, () => { path(); c.closePath(); }); strokeP(c, P, 1.3, path);
});

function markIcon(ctx, P, kind) {
  pen(ctx, P, 1.3);
  if (kind === 'capital') { fillP(ctx, P.wall, () => circle(ctx, 0, 0, 11)); strokeP(ctx, P, 1.4, () => circle(ctx, 0, 0, 11)); fillP(ctx, P.ink, () => circle(ctx, 0, 0, 4)); }
  else if (kind === 'city') { fillP(ctx, P.wall, () => circle(ctx, 0, 0, 8)); strokeP(ctx, P, 1.3, () => circle(ctx, 0, 0, 8)); }
  else if (kind === 'town') { strokeP(ctx, P, 1.3, () => circle(ctx, 0, 0, 6.5)); fillP(ctx, P.ink, () => circle(ctx, 0, 0, 2.2)); }
  else if (kind === 'village') { fillP(ctx, P.ink, () => circle(ctx, 0, 0, 3.2)); }
  else if (kind === 'fortress') { ctx.strokeRect(-10, -8, 20, 16); ctx.beginPath(); ctx.moveTo(-10, -8); ctx.lineTo(-10, -13); ctx.lineTo(-5, -13); ctx.lineTo(-5, -8); ctx.moveTo(5, -8); ctx.lineTo(5, -13); ctx.lineTo(10, -13); ctx.lineTo(10, -8); ctx.stroke(); }
  else if (kind === 'temple') { ctx.beginPath(); ctx.moveTo(-10, 8); ctx.lineTo(0, -10); ctx.lineTo(10, 8); ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-6, 8); ctx.lineTo(-6, 0); ctx.moveTo(6, 8); ctx.lineTo(6, 0); ctx.stroke(); }
  else if (kind === 'port') { ctx.beginPath(); ctx.arc(0, 2, 8, 0.2, Math.PI - 0.2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, 6); ctx.moveTo(-5, -3); ctx.lineTo(5, -3); ctx.stroke(); }
  else if (kind === 'mine') { ctx.beginPath(); ctx.moveTo(-8, 8); ctx.lineTo(0, -8); ctx.lineTo(8, 8); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-3, 2); ctx.lineTo(4, -4); ctx.stroke(); }
  else if (kind === 'landmark') { ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(3, -3); ctx.lineTo(12, -3); ctx.lineTo(5, 3); ctx.lineTo(7, 12); ctx.lineTo(0, 6); ctx.lineTo(-7, 12); ctx.lineTo(-5, 3); ctx.lineTo(-12, -3); ctx.lineTo(-3, -3); ctx.closePath(); ctx.stroke(); }
  else if (kind === 'dolmen') { ctx.strokeRect(-11, -2, 6, 12); ctx.strokeRect(5, -2, 6, 12); ctx.beginPath(); ctx.moveTo(-13, -2); ctx.lineTo(13, -4); ctx.lineTo(12, -9); ctx.lineTo(-12, -7); ctx.closePath(); ctx.stroke(); }
  else if (kind === 'megalith') { ctx.beginPath(); ctx.moveTo(-4, 12); ctx.lineTo(-6, -8); ctx.lineTo(0, -14); ctx.lineTo(6, -7); ctx.lineTo(4, 12); ctx.closePath(); ctx.stroke(); }
}
for (const [key, kind, w] of [
  ['place-capital', 'capital', 28], ['place-city', 'city', 22], ['place-town', 'town', 18], ['place-village', 'village', 12],
  ['place-fortress', 'fortress', 28], ['place-temple', 'temple', 26], ['place-port', 'port', 24], ['place-mine', 'mine', 22],
  ['place-landmark', 'landmark', 28], ['place-dolmen', 'dolmen', 30], ['place-megalith', 'megalith', 18]
]) add(key, 'places', w, w, (c, P) => markIcon(c, P, kind));

function frameBand(ctx, P, w, h, draw) {
  const m = Math.min(w, h) * 0.035;
  pen(ctx, P, Math.max(1.2, Math.min(w, h) * 0.004));
  ctx.strokeRect(-w / 2 + m, -h / 2 + m, w - 2 * m, h - 2 * m);
  draw(m);
}
add('frame-double', 'frames', 0, 0, null, { frame: (ctx, P, w, h) => frameBand(ctx, P, w, h, (m) => {
  const g = m * 0.45; ctx.strokeRect(-w / 2 + m + g, -h / 2 + m + g, w - 2 * (m + g), h - 2 * (m + g));
}) });
add('frame-crescents', 'frames', 0, 0, null, { frame: (ctx, P, w, h) => frameBand(ctx, P, w, h, (m) => {
  const step = Math.max(16, Math.min(w, h) * 0.035); const r = step * 0.28;
  pen(ctx, P, 1);
  const edge = (x0, y0, x1, y1, nx, ny) => {
    const len = Math.hypot(x1 - x0, y1 - y0); const n = Math.max(1, Math.round(len / step));
    for (let i = 0; i <= n; i++) {
      const t = i / n; const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      ctx.beginPath(); ctx.arc(x + nx * r * 0.2, y + ny * r * 0.2, r, 0.2, Math.PI - 0.2); ctx.stroke();
    }
  };
  const x0 = -w / 2 + m, y0 = -h / 2 + m, x1 = w / 2 - m, y1 = h / 2 - m;
  edge(x0, y0, x1, y0, 0, 1); edge(x0, y1, x1, y1, 0, -1); edge(x0, y0, x0, y1, 1, 0); edge(x1, y0, x1, y1, -1, 0);
}) });
add('frame-chain', 'frames', 0, 0, null, { frame: (ctx, P, w, h) => frameBand(ctx, P, w, h, (m) => {
  const step = Math.max(14, Math.min(w, h) * 0.03);
  pen(ctx, P, 1.1);
  const ring = (x, y) => { ctx.beginPath(); ctx.ellipse(x, y, step * 0.28, step * 0.16, 0, 0, Math.PI * 2); ctx.stroke(); };
  for (let x = -w / 2 + m; x <= w / 2 - m; x += step) { ring(x, -h / 2 + m); ring(x, h / 2 - m); }
  for (let y = -h / 2 + m; y <= h / 2 - m; y += step) { ring(-w / 2 + m, y); ring(w / 2 - m, y); }
}) });
add('frame-meander', 'frames', 0, 0, null, { frame: (ctx, P, w, h) => frameBand(ctx, P, w, h, (m) => {
  const step = Math.max(16, Math.min(w, h) * 0.032); const a = step * 0.28;
  pen(ctx, P, 1.15);
  const run = (x0, y0, x1, y1, nx, ny) => {
    const len = Math.hypot(x1 - x0, y1 - y0); const n = Math.max(1, Math.floor(len / step));
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const t = (i + 0.15) / n, u = (i + 0.85) / n;
      const ax = x0 + (x1 - x0) * t, ay = y0 + (y1 - y0) * t;
      const bx = x0 + (x1 - x0) * u, by = y0 + (y1 - y0) * u;
      ctx.moveTo(ax, ay); ctx.lineTo(ax + nx * a, ay + ny * a); ctx.lineTo(bx + nx * a, by + ny * a); ctx.lineTo(bx, by);
    }
    ctx.stroke();
  };
  const inset = m + a * 0.2;
  const x0 = -w / 2 + inset, y0 = -h / 2 + inset, x1 = w / 2 - inset, y1 = h / 2 - inset;
  run(x0, y0, x1, y0, 0, 1); run(x1, y1, x0, y1, 0, -1); run(x0, y1, x0, y0, 1, 0); run(x1, y0, x1, y1, -1, 0);
}) });

export const STAMPS = S;
export const STAMP_MAP = Object.fromEntries(S.map(s => [s.key, s]));
export const CATEGORIES = ['mountains', 'hills', 'relief', 'forests', 'terrain', 'sea', 'monsters', 'rivers', 'settlements', 'places', 'roads', 'ships', 'compass', 'elven', 'cartouches', 'frames', 'custom'];

// Draw a stamp item already transformed to its centre. w,h are the item's size in current units.
export function drawStampShape(ctx, key, w, h, style, seed, ink) {
  const def = STAMP_MAP[key]; if (!def) return;
  if (!def.frame && !def.draw) return;
  const P = palette(style, ink);
  const rng = mulberry32(seed || 1);
  if (def.frame) { def.frame(ctx, P, w, h, rng); return; }
  const s = w / def.w;
  ctx.save(); ctx.scale(s, h / def.h * 1); // uniform in practice (aspect preserved by UI)
  def.draw(ctx, P, rng, def.w, def.h);
  ctx.restore();
}

export function stampThumb(key, style, size = 56) {
  const c = document.createElement('canvas'); c.width = c.height = size * 2;
  const ctx = c.getContext('2d'); const def = STAMP_MAP[key];
  ctx.translate(size, size);
  if (def.frame) { def.frame(ctx, palette(style), size * 1.9, size * 1.4, mulberry32(3)); return c; }
  const k = (size * 1.8) / Math.max(def.w || 1, def.h || 1);
  ctx.scale(k, k);
  if (def.draw) def.draw(ctx, palette(style), mulberry32(7), def.w, def.h);
  return c;
}
