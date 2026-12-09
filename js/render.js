// Rendering of layers / items. Everything is vector data rendered at any scale.
import { makeCanvas, smoothPath, polyPath, roughen, mulberry32 } from './utils.js';
import { drawStampShape, STAMP_MAP } from './stamps.js';
import { renderPaper } from './paper.js';

export const imageCache = new Map(); // custom stamp id -> HTMLImageElement

export const LAND_DEFAULTS = {
  ink:    { color: '#f4e7c6', alpha: 0.55, coastColor: '#2b1d12', coastWidth: 3, rings: 4, ringGap: 11, ringWidth: 1.3, ringColor: '#2b1d12', ringAlpha: 0.7, ringFade: 0.8, glow: false, glowColor: '#cfdccf', glowSize: 30, shade: false, shadeColor: '#c9b27f', shadeSize: 18 },
  pastel: { color: '#e3ebd0', alpha: 0.95, coastColor: '#5c4b3d', coastWidth: 2.4, rings: 4, ringGap: 12, ringWidth: 1.6, ringColor: '#6fa6ad', ringAlpha: 0.75, ringFade: 0.75, glow: true, glowColor: '#bfe1dd', glowSize: 46, shade: true, shadeColor: '#b9cc98', shadeSize: 22 }
};

function tint(src, color, alpha = 1) {
  const c = makeCanvas(src.width, src.height); const g = c.getContext('2d');
  g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.globalAlpha = alpha; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  return c;
}
function copyCanvas(src) { const c = makeCanvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; }

// River channel: tapered, smooth shape sampled along the arc length (source -> mouth)
export function riverCircles(it, extra = 0) {
  const raw = it.pts.map(p => [p[0], p[1]]);
  const w = it.size, tp = it.taper ?? 0.12;
  if (raw.length < 2) return [[raw[0][0], raw[0][1], (w * (it.reverse ? 1 : tp) + extra) / 2]];
  // thin the points, then round them off (Chaikin) so hand-drawn wobble becomes a smooth meander
  const gap = Math.max(5, w * 0.35); const thin = [raw[0]];
  for (let i = 1; i < raw.length - 1; i++) { const q = thin[thin.length - 1]; if (Math.hypot(raw[i][0] - q[0], raw[i][1] - q[1]) >= gap) thin.push(raw[i]); }
  thin.push(raw[raw.length - 1]);
  const sp = smoothPts(thin, 4);
  const cum = [0]; for (let i = 1; i < sp.length; i++) cum.push(cum[i - 1] + Math.hypot(sp[i][0] - sp[i - 1][0], sp[i][1] - sp[i - 1][1]));
  const total = cum[cum.length - 1] || 1;
  const step = Math.max(0.5, w * tp / 6, total / 14000);
  const out = []; let j = 1; const rng = mulberry32(it.seed || 1);
  const ph1 = rng() * 6.28, ph2 = rng() * 6.28;
  for (let d = 0; d <= total + 1e-6; d += step) {
    while (j < cum.length - 1 && cum[j] < d) j++;
    const a = sp[j - 1], b = sp[j]; const seg = cum[j] - cum[j - 1] || 1; const f = Math.min(1, Math.max(0, (d - cum[j - 1]) / seg));
    let t = d / total; if (it.reverse) t = 1 - t;
    const wid = (tp + (1 - tp) * Math.pow(t, 0.85)) * w * (1 + 0.07 * Math.sin(d / (w * 2.2) + ph1) * Math.sin(d / (w * 5.3) + ph2));
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, (wid + extra) / 2]);
  }
  return out;
}
export function pathRiver(g, it, extra = 0) {
  g.beginPath(); for (const [x, y, r] of riverCircles(it, extra)) { g.moveTo(x + r, y); g.arc(x, y, Math.max(0.2, r), 0, Math.PI * 2); } g.fill();
}

export function buildLandMask(items, W, H, s) {
  const m = makeCanvas(W, H); const g = m.getContext('2d');
  g.setTransform(s, 0, 0, s, 0, 0); g.lineCap = 'round'; g.lineJoin = 'round';
  for (const it of items) {
    g.globalCompositeOperation = it.mode === 'erase' ? 'destination-out' : 'source-over';
    g.fillStyle = g.strokeStyle = '#000';
    if (it.shape === 'river') { pathRiver(g, it); continue; }
    if (it.shape === 'poly' || it.shape === 'lasso') {
      const pts = roughen(it.pts.map(p => [p[0], p[1]]), it.rough || 0, it.seed || 1, true, 6);
      g.beginPath(); polyPath(g, pts, true); g.fill();
    } else {
      g.lineWidth = it.size; g.beginPath(); smoothPath(g, it.pts); g.stroke();
      if (it.pts.length === 1) { g.beginPath(); g.arc(it.pts[0][0], it.pts[0][1], it.size / 2, 0, Math.PI * 2); g.fill(); }
    }
  }
  return m;
}

export function renderLand(mask, L, s, baseMask) {
  const W = mask.width, H = mask.height;
  const out = makeCanvas(W, H); const o = out.getContext('2d');
  const cw = (L.coastWidth || 0) * s;
  const maxR = cw + (L.rings || 0) * L.ringGap * s + L.ringWidth * s;
  const maxStep = Math.max(1.5, maxR / 18);
  const mkGrower = (m) => {
    const st = { A: copyCanvas(m), B: makeCanvas(W, H), cur: 0 };
    st.grow = (r) => {
      while (st.cur < r - 0.01) {
        const step = Math.min(maxStep, r - st.cur); const g = st.B.getContext('2d');
        g.clearRect(0, 0, W, H); g.drawImage(st.A, 0, 0);
        for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; g.drawImage(st.A, Math.cos(a) * step, Math.sin(a) * step); }
        [st.A, st.B] = [st.B, st.A]; st.cur += step;
      }
    };
    return st;
  };
  const gc = mkGrower(mask);
  // ripple rings follow the sea coast only (base mask = land without river channels)
  const gr = baseMask ? mkGrower(baseMask) : gc;
  if (L.glow) {
    const gl = tint(mask, L.glowColor);
    o.save(); o.filter = `blur(${Math.max(1, L.glowSize * s * 0.5)}px)`; o.globalAlpha = 0.9; o.drawImage(gl, 0, 0); o.drawImage(gl, 0, 0); o.restore();
  }
  const n = L.rings || 0;
  for (let k = 1; k <= n; k++) {
    const rc = cw + k * L.ringGap * s; const half = Math.max(0.5, L.ringWidth * s / 2);
    gr.grow(rc - half); const inner = copyCanvas(gr.A); gr.grow(rc + half);
    const R = tint(gr.A, L.ringColor); const rg = R.getContext('2d'); rg.globalCompositeOperation = 'destination-out'; rg.drawImage(inner, 0, 0); if (baseMask) rg.drawImage(baseMask, 0, 0);
    o.globalAlpha = (L.ringAlpha ?? 0.7) * (1 - (k - 1) / n * (L.ringFade ?? 0.7)); o.drawImage(R, 0, 0); o.globalAlpha = 1;
  }
  if (cw > 0) {
    gc.grow(cw); const ring = tint(gc.A, L.coastColor); const rg = ring.getContext('2d'); rg.globalCompositeOperation = 'destination-out'; rg.drawImage(mask, 0, 0); o.drawImage(ring, 0, 0);
  }
  // land fill
  if (L.alpha > 0) { o.globalAlpha = L.alpha; o.drawImage(tint(mask, L.color), 0, 0); o.globalAlpha = 1; }
  if (L.shade) {
    const C = tint(mask, L.shadeColor); const g = C.getContext('2d');
    g.globalCompositeOperation = 'destination-out'; g.filter = `blur(${Math.max(1, L.shadeSize * s * 0.5)}px)`; g.drawImage(mask, 0, 0); g.filter = 'none';
    g.globalCompositeOperation = 'destination-in'; g.drawImage(mask, 0, 0);
    o.globalAlpha = 0.85; o.drawImage(C, 0, 0); o.globalAlpha = 1;
  }
  return out;
}

// ----- strokes -----
function strokePath(g, it) {
  g.beginPath(); smoothPath(g, it.pts);
}
function drawTaper(g, pts, w0, w1) {
  const n = pts.length; if (n < 2) { g.beginPath(); g.arc(pts[0][0], pts[0][1], w1 / 2, 0, 7); g.fill(); return; }
  for (let i = 1; i < n; i++) {
    const t = i / (n - 1); g.lineWidth = w0 + (w1 - w0) * t;
    g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke();
  }
}
function smoothPts(pts, iter = 2) {
  let p = pts;
  for (let k = 0; k < iter && p.length > 2; k++) {
    const o = [p[0]];
    for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, (a[2] ?? 1) * 0.75 + (b[2] ?? 1) * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, (a[2] ?? 1) * 0.25 + (b[2] ?? 1) * 0.75]); }
    o.push(p[p.length - 1]); p = o;
  }
  return p;
}

export function drawStroke(ctx, it, s, tmpProvider) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  if (it.tool === 'eraser') {
    ctx.save(); ctx.setTransform(s, 0, 0, s, 0, 0); ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = it.opacity ?? 1;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = it.size; ctx.strokeStyle = '#000';
    strokePath(ctx, it); ctx.stroke(); if (it.pts.length === 1) { ctx.beginPath(); ctx.arc(it.pts[0][0], it.pts[0][1], it.size / 2, 0, 7); ctx.fill(); }
    ctx.restore(); return;
  }
  const t = tmpProvider(); const g = t.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
  g.setTransform(s, 0, 0, s, 0, 0); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = it.color || '#000';
  const sz = it.size;
  if (it.tool === 'pen') {
    const pr = it.pts.some(p => p[2] != null && p[2] !== 1);
    if (pr) { const sp = smoothPts(it.pts); for (let i = 1; i < sp.length; i++) { g.lineWidth = sz * Math.max(0.12, sp[i][2] ?? 1); g.beginPath(); g.moveTo(sp[i - 1][0], sp[i - 1][1]); g.lineTo(sp[i][0], sp[i][1]); g.stroke(); } }
    else { g.lineWidth = sz; strokePath(g, it); g.stroke(); }
    if (it.pts.length === 1) { g.beginPath(); g.arc(it.pts[0][0], it.pts[0][1], sz / 2, 0, 7); g.fill(); }
  } else if (it.tool === 'water') {
    g.lineWidth = sz; strokePath(g, it); g.stroke(); if (it.pts.length === 1) { g.beginPath(); g.arc(it.pts[0][0], it.pts[0][1], sz / 2, 0, 7); g.fill(); }
  } else if (it.tool === 'river') {
    const sp = smoothPts(it.pts, 3); const w0 = sz * 0.2, w1 = sz;
    if (it.reverse) drawTaper(g, sp, w1, w0); else drawTaper(g, sp, w0, w1);
  } else if (it.tool === 'road') {
    const st = it.roadStyle || 'dashed';
    g.lineWidth = sz;
    if (st === 'dashed') { g.lineCap = 'butt'; g.setLineDash([sz * 3, sz * 2.2]); }
    else if (st === 'dotted') { g.setLineDash([0.01, sz * 2.4]); g.lineWidth = sz * 1.3; }
    else if (st === 'double') { g.lineWidth = sz * 2.6; }
    strokePath(g, it); g.stroke();
    if (st === 'double') { g.globalCompositeOperation = 'destination-out'; g.lineWidth = sz * 1.3; strokePath(g, it); g.stroke(); }
    g.setLineDash([]);
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = it.opacity ?? 1;
  if (it.tool === 'water') ctx.filter = `blur(${Math.max(0.5, sz * s * (it.soft ?? 0.18))}px)`;
  ctx.drawImage(t, 0, 0); ctx.restore();
}

// ----- text -----
export function fontString(it, size) {
  const fam = (it.font || 'EB Garamond').replace(/"/g, '');
  return `${it.italic ? 'italic ' : ''}${it.bold ? '700 ' : '400 '}${size}px "${fam}", serif`;
}
export function measureText(ctx, it) {
  ctx.save(); ctx.font = fontString(it, it.size);
  const lines = String(it.text || ' ').split('\n');
  const sp = (it.spacing || 0) * it.size;
  let w = 0; for (const l of lines) w = Math.max(w, ctx.measureText(l).width + sp * Math.max(0, l.length - 1));
  ctx.restore();
  const h = it.size * 1.2 * lines.length;
  const c = Math.abs(it.curve || 0);
  return { w: Math.max(8, w), h: h + (c > 0 ? w * c * 0.35 : 0) };
}
export function drawText(ctx, it) {
  ctx.save(); ctx.translate(it.x, it.y); ctx.rotate((it.rot || 0) * Math.PI / 180);
  ctx.globalAlpha *= it.opacity ?? 1;
  ctx.font = fontString(it, it.size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = it.color || '#2b1d12'; ctx.lineJoin = 'round';
  const halo = it.halo ? Math.max(1, it.size * 0.16) : 0;
  ctx.strokeStyle = it.haloColor || '#f3e6c6'; ctx.lineWidth = halo;
  const sp = (it.spacing || 0) * it.size;
  const curve = it.curve || 0;
  if (!curve) {
    ctx.letterSpacing = sp + 'px';
    const lines = String(it.text || '').split('\n'); const lh = it.size * 1.2;
    lines.forEach((l, i) => { const y = (i - (lines.length - 1) / 2) * lh; if (halo) ctx.strokeText(l, sp / 2, y); ctx.fillText(l, sp / 2, y); });
  } else {
    const txt = String(it.text || '').replace(/\n/g, ' ');
    const chars = [...txt]; const widths = chars.map(ch => ctx.measureText(ch).width + sp);
    const total = widths.reduce((a, b) => a + b, 0) - sp;
    const span = Math.abs(curve) * Math.PI; const R = total / span; const dir = curve > 0 ? 1 : -1;
    let acc = -total / 2;
    for (let i = 0; i < chars.length; i++) {
      const mid = acc + (widths[i] - sp) / 2; const th = mid / R;
      ctx.save();
      if (dir > 0) { ctx.translate(R * Math.sin(th), R - R * Math.cos(th)); ctx.rotate(th); }
      else { ctx.translate(R * Math.sin(th), -(R - R * Math.cos(th))); ctx.rotate(-th); }
      // centre the arc vertically on the anchor
      if (halo) ctx.strokeText(chars[i], 0, 0); ctx.fillText(chars[i], 0, 0);
      ctx.restore(); acc += widths[i];
    }
  }
  ctx.restore();
}

// ----- stamps -----
export function drawStamp(ctx, it, style) {
  ctx.save(); ctx.translate(it.x, it.y); ctx.rotate((it.rot || 0) * Math.PI / 180); ctx.scale(it.flipX ? -1 : 1, it.flipY ? -1 : 1);
  ctx.globalAlpha *= it.opacity ?? 1;
  if (it.custom) { const img = imageCache.get(it.custom); if (img && img.complete) ctx.drawImage(img, -it.w / 2, -it.h / 2, it.w, it.h); }
  else drawStampShape(ctx, it.key, it.w, it.h, style, it.seed, it.ink);
  ctx.restore();
}

// Item box in doc coords (for hit tests & selection)
let measureCtx = null;
export function itemBox(it) {
  if (it.type === 'stamp') return { cx: it.x, cy: it.y, w: it.w, h: it.h, rot: it.rot || 0 };
  if (it.type === 'text') { measureCtx = measureCtx || makeCanvas(4, 4).getContext('2d'); const m = measureText(measureCtx, it); return { cx: it.x, cy: it.y + (it.curve > 0 ? m.h * 0.15 : it.curve < 0 ? -m.h * 0.15 : 0), w: m.w + it.size * 0.3, h: m.h, rot: it.rot || 0 }; }
  return null;
}

// Render all items of one layer into a canvas of W x H pixels at scale s.
export function renderLayerContents(layer, doc, W, H, s, landCache) {
  const c = makeCanvas(W, H); const ctx = c.getContext('2d');
  let tmp = null; const tmpProvider = () => (tmp = tmp || makeCanvas(W, H));
  const landItems = layer.items.filter(i => i.type === 'land');
  let landDone = false;
  for (const it of layer.items) {
    if (it._hidden) continue;
    if (it.type === 'land') {
      if (landDone) continue; landDone = true;
      const L = layer.land || LAND_DEFAULTS[doc.style] || LAND_DEFAULTS.ink;
      let img;
      const sig = JSON.stringify(L) + '|' + landItems.map(i => i.id).join(',') + '|' + W;
      const hasRiver = landItems.some(i => i.shape === 'river');
      if (landCache && landCache.sig === sig) img = landCache.img;
      else { img = renderLand(buildLandMask(landItems, W, H, s), L, s, hasRiver ? buildLandMask(landItems.filter(i => i.shape !== 'river'), W, H, s) : null); if (landCache) { landCache.sig = sig; landCache.img = img; } }
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(img, 0, 0); ctx.restore();
      continue;
    }
    ctx.save(); ctx.setTransform(s, 0, 0, s, 0, 0);
    if (it.type === 'fill') { ctx.globalAlpha = it.opacity ?? 1; ctx.fillStyle = it.color; ctx.fillRect(0, 0, doc.width, doc.height); }
    else if (it.type === 'stroke') { ctx.restore(); drawStroke(ctx, it, s, tmpProvider); continue; }
    else if (it.type === 'stamp') drawStamp(ctx, it, doc.style);
    else if (it.type === 'text') drawText(ctx, it);
    ctx.restore();
  }
  return c;
}

// Full composite (export)
export function renderDocument(doc, scale, { transparent = false, background = null } = {}) {
  const W = Math.round(doc.width * scale), H = Math.round(doc.height * scale);
  const out = makeCanvas(W, H); const ctx = out.getContext('2d');
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, W, H); }
  if (!transparent) renderPaper(ctx, W, H, doc.paper, doc.width);
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    const lc = renderLayerContents(layer, doc, W, H, scale, null);
    ctx.globalAlpha = layer.opacity ?? 1; ctx.globalCompositeOperation = layer.blend || 'source-over';
    ctx.drawImage(lc, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  return out;
}
export { STAMP_MAP };
