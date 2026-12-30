// Editable map lines: smooth curves through nodes, even dashes, river width, snap and labels.
import { clamp } from './utils.js';
import { pathLook, styleOf } from './styles.js';

export const PATH_KINDS = ['river', 'stream', 'road', 'trail', 'searoute', 'border', 'wall'];

export function isRiverKind(kind) { return kind === 'river' || kind === 'stream'; }

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function xy(n) { return [n.x, n.y]; }

// Catmull-Rom sample. Corner nodes keep a sharp join.
export function samplePath(nodes, closed = false, steps = 8) {
  if (!nodes || !nodes.length) return [];
  if (nodes.length === 1) return [{ x: nodes[0].x, y: nodes[0].y, t: 0, i: 0 }];
  const n = nodes.length;
  const at = (i) => {
    if (closed) return nodes[(i + n) % n];
    if (i < 0) return nodes[0];
    if (i >= n) return nodes[n - 1];
    return nodes[i];
  };
  const out = [];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const sharp = p1.corner || p2.corner || nodes.length === 2;
    const count = sharp ? 1 : steps;
    for (let s = 0; s < count; s++) {
      const t = s / count;
      let x, y;
      if (sharp) {
        x = p1.x + (p2.x - p1.x) * t;
        y = p1.y + (p2.y - p1.y) * t;
      } else {
        const t2 = t * t, t3 = t2 * t;
        x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      }
      out.push({ x, y, t: (i + t) / last, i });
    }
  }
  const end = closed ? nodes[0] : nodes[n - 1];
  out.push({ x: end.x, y: end.y, t: 1, i: last });
  return out;
}

export function pathLength(samples) {
  let L = 0;
  for (let i = 1; i < samples.length; i++) L += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
  return L;
}

export function pointAlong(samples, distTarget) {
  if (!samples.length) return null;
  if (distTarget <= 0) return { ...samples[0], ang: 0 };
  let acc = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + d >= distTarget) {
      const f = d ? (distTarget - acc) / d : 0;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, ang: Math.atan2(b.y - a.y, b.x - a.x), t: a.t };
    }
    acc += d;
  }
  const a = samples[samples.length - 2] || samples[0], b = samples[samples.length - 1];
  return { x: b.x, y: b.y, ang: Math.atan2(b.y - a.y, b.x - a.x), t: 1 };
}

// Ramer–Douglas–Peucker. pts are [x,y] or {x,y}.
export function simplify(pts, eps) {
  const P = pts.map(p => Array.isArray(p) ? { x: p[0], y: p[1] } : { x: p.x, y: p.y });
  if (P.length <= 2) return P;
  const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
  const stack = [[0, P.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const ax = P[a].x, ay = P[a].y, bx = P[b].x, by = P[b].y;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((P[i].x - ax) * dy - (P[i].y - ay) * dx) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return P.filter((_, i) => keep[i]);
}

export function nodesFromFreehand(pts, eps) {
  const simp = simplify(pts, eps);
  return simp.map(p => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
}

export function riverWidthAt(item, t) {
  const mouth = item.width || 8;
  const source = item.sourceWidth ?? mouth * 0.18;
  const join = item.joinWidth;
  const u = clamp(t, 0, 1);
  let w = source + (mouth - source) * Math.pow(u, 0.85);
  if (join != null && u > 0.82) w = Math.max(w, join * ((u - 0.82) / 0.18));
  const nodes = item.nodes || [];
  if (nodes.length) {
    const f = u * (nodes.length - 1);
    const i = Math.min(nodes.length - 2, Math.floor(f));
    const a = nodes[Math.max(0, i)], b = nodes[Math.min(nodes.length - 1, i + 1)];
    if (a && a.w != null && b) {
      const local = a.w + ((b.w ?? a.w) - a.w) * (f - i);
      w = local;
    } else if (nodes.length === 1 && nodes[0].w != null) w = nodes[0].w;
  }
  return Math.max(0.6, w);
}

function strokeSamples(ctx, samples) {
  if (!samples.length) return;
  ctx.beginPath();
  ctx.moveTo(samples[0].x, samples[0].y);
  for (let i = 1; i < samples.length; i++) ctx.lineTo(samples[i].x, samples[i].y);
}

// Even dashes measured along the curve, independent of how the line was drawn.
export function strokeDashed(ctx, samples, dash, gap) {
  const pattern = Array.isArray(dash) ? dash : [dash, gap ?? dash];
  let pi = 0, remain = pattern[0], draw = true, acc = 0;
  ctx.beginPath();
  let pen = false;
  for (let i = 1; i < samples.length; i++) {
    let x0 = samples[i - 1].x, y0 = samples[i - 1].y;
    const x1 = samples[i].x, y1 = samples[i].y;
    let seg = Math.hypot(x1 - x0, y1 - y0);
    if (seg < 1e-6) continue;
    const ux = (x1 - x0) / seg, uy = (y1 - y0) / seg;
    while (seg > 1e-6) {
      const step = Math.min(remain, seg);
      const nx = x0 + ux * step, ny = y0 + uy * step;
      if (draw) {
        if (!pen) { ctx.moveTo(x0, y0); pen = true; }
        ctx.lineTo(nx, ny);
      } else pen = false;
      x0 = nx; y0 = ny; seg -= step; remain -= step; acc += step;
      if (remain <= 1e-6) { pi = (pi + 1) % pattern.length; remain = pattern[pi]; draw = !draw; pen = false; }
    }
  }
  ctx.stroke();
}

function ribbon(samples, item) {
  const L = [], R = [];
  for (let i = 0; i < samples.length; i++) {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const w = riverWidthAt(item, samples[i].t) / 2;
    L.push([samples[i].x - dy * w, samples[i].y + dx * w]);
    R.push([samples[i].x + dy * w, samples[i].y - dx * w]);
  }
  return [...L, ...R.reverse()];
}

export function drawPathItem(ctx, item, style, unit = 1) {
  const look = pathLook(style, item.kind);
  const samples = samplePath(item.nodes, item.closed, 7);
  if (samples.length < 1) return;
  const width = (item.width || look.width) * (item.kind === 'river' || item.kind === 'stream' ? 1 : 1);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalAlpha *= item.opacity ?? 1;
  const color = item.color || look.color;
  ctx.strokeStyle = color; ctx.fillStyle = color;

  if (item.kind === 'river' && look.fill !== false) {
    const poly = ribbon(samples, { ...item, width: item.width || look.width });
    ctx.beginPath();
    poly.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.closePath();
    ctx.globalAlpha *= 0.92;
    ctx.fill();
    ctx.globalAlpha = item.opacity ?? 1;
    ctx.lineWidth = Math.max(0.8, unit * 0.7);
    ctx.strokeStyle = color;
    ctx.stroke();
  } else if (look.wall) {
    ctx.lineWidth = item.width || look.width;
    strokeSamples(ctx, samples); ctx.stroke();
    const len = pathLength(samples);
    const step = Math.max(8, (item.width || look.width) * 2.2);
    ctx.lineWidth = Math.max(1, (item.width || look.width) * 0.28);
    for (let d = step * 0.4; d < len; d += step) {
      const p = pointAlong(samples, d);
      const nx = Math.cos(p.ang + Math.PI / 2), ny = Math.sin(p.ang + Math.PI / 2);
      const h = (item.width || look.width) * 0.85;
      ctx.beginPath(); ctx.moveTo(p.x - nx * h, p.y - ny * h); ctx.lineTo(p.x + nx * h, p.y + ny * h); ctx.stroke();
    }
  } else {
    const dash = item.dash === 'solid' ? null : (item.dash && item.dash !== 'style' ? dashFor(item.dash, item.width || look.width) : look.dash);
    ctx.lineWidth = item.kind === 'stream' ? (item.width || look.width) : (item.width || look.width);
    if (item.kind === 'road' && item.roadStyle === 'double') {
      ctx.lineWidth = (item.width || look.width) * 2.4;
      strokeSamples(ctx, samples); ctx.stroke();
      ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.lineWidth = (item.width || look.width) * 1.15; strokeSamples(ctx, samples); ctx.stroke(); ctx.restore();
    } else if (dash) {
      strokeDashed(ctx, samples, dash);
    } else {
      strokeSamples(ctx, samples); ctx.stroke();
    }
  }

  if (item.label && item.name) drawPathLabel(ctx, item, samples, style);
  ctx.restore();
}

function dashFor(kind, w) {
  if (kind === 'dashed') return [w * 3.2, w * 2.2];
  if (kind === 'dotted') return [0.2, w * 2.4];
  if (kind === 'solid') return null;
  return null;
}

export function drawPathLabel(ctx, item, samples, style) {
  const S = styleOf(style).label;
  const len = pathLength(samples);
  const text = String(item.name || '');
  if (!text || len < 8) return;
  const size = item.labelSize || Math.max(14, (item.width || 4) * 3.2);
  ctx.save();
  ctx.font = `600 ${size}px "${S.font}", serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = item.labelColor || S.color;
  ctx.strokeStyle = S.halo; ctx.lineWidth = Math.max(2, size * 0.18); ctx.lineJoin = 'round';
  const chars = [...text];
  const widths = chars.map(ch => ctx.measureText(ch).width + size * 0.04);
  const total = widths.reduce((a, b) => a + b, 0);
  let d = Math.max(0, (len - total) / 2);
  // Keep the label readable: flip if the middle of the line runs right-to-left.
  const mid = pointAlong(samples, len / 2);
  const flip = mid && Math.cos(mid.ang) < 0;
  const order = flip ? chars.slice().reverse() : chars;
  const ws = flip ? widths.slice().reverse() : widths;
  if (flip) d = Math.max(0, (len - total) / 2);
  for (let i = 0; i < order.length; i++) {
    const p = pointAlong(samples, d + ws[i] / 2);
    if (!p) break;
    let ang = p.ang; if (flip) ang += Math.PI;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang);
    ctx.strokeText(order[i], 0, -size * 0.7); ctx.fillText(order[i], 0, -size * 0.7);
    ctx.restore();
    d += ws[i];
  }
  ctx.restore();
}

export function hitPath(item, x, y, tol) {
  const samples = samplePath(item.nodes, item.closed, 6);
  let best = Infinity;
  for (let i = 1; i < samples.length; i++) {
    const d = distToSeg(x, y, samples[i - 1], samples[i]);
    if (d < best) best = d;
  }
  const extra = item.kind === 'river' ? riverWidthAt(item, 0.6) * 0.5 : (item.width || 3);
  return best <= tol + extra ? best : null;
}

function distToSeg(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y; const l2 = dx * dx + dy * dy || 1;
  let t = ((x - a.x) * dx + (y - a.y) * dy) / l2; t = clamp(t, 0, 1);
  return Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
}

export function nearestOnPath(item, x, y) {
  const samples = samplePath(item.nodes, item.closed, 6);
  let best = null, bestD = Infinity, bestI = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    const dx = b.x - a.x, dy = b.y - a.y; const l2 = dx * dx + dy * dy || 1;
    let t = ((x - a.x) * dx + (y - a.y) * dy) / l2; t = clamp(t, 0, 1);
    const px = a.x + dx * t, py = a.y + dy * t;
    const d = Math.hypot(x - px, y - py);
    if (d < bestD) { bestD = d; best = { x: px, y: py, t: a.t + (b.t - a.t) * t, i }; bestI = i; }
  }
  return best ? { ...best, d: bestD } : null;
}

export function pathMidpoints(item) {
  const nodes = item.nodes || [];
  const mids = [];
  const last = item.closed ? nodes.length : nodes.length - 1;
  for (let i = 0; i < last; i++) {
    const a = nodes[i], b = nodes[(i + 1) % nodes.length];
    mids.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, after: i });
  }
  return mids;
}

export function collectPaths(doc) {
  const out = [];
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    for (const it of layer.items) if (it.type === 'path') out.push({ layer, item: it });
  }
  return out;
}

export function riverCarveItems(doc) {
  const out = [];
  for (const layer of doc.layers) {
    for (const it of layer.items) {
      if (it.type !== 'path' || !isRiverKind(it.kind) || it.carve === false) continue;
      if (it.kind === 'stream' && it.carve !== true) continue;
      const samples = samplePath(it.nodes, false, 6);
      if (samples.length < 2) continue;
      out.push({
        id: 'carve-' + it.id,
        type: 'land', mode: 'erase', shape: 'river',
        size: (it.width || 28) * 1.25, taper: (it.sourceWidth ?? (it.width || 28) * 0.16) / ((it.width || 28) * 1.25),
        reverse: false, seed: it.seed || 1,
        pts: samples.map(p => [p.x, p.y]),
        _pathWidth: true
      });
    }
  }
  return out;
}

// Road/trail crossings with rivers, used to place a small bridge.
export function findCrossings(doc) {
  const paths = [];
  for (const layer of doc.layers) for (const it of layer.items) if (it.type === 'path') paths.push(it);
  const rivers = paths.filter(p => isRiverKind(p.kind));
  const roads = paths.filter(p => (p.kind === 'road' || p.kind === 'trail') && p.bridges !== false);
  const hits = [];
  for (const road of roads) {
    const rs = samplePath(road.nodes, false, 5);
    for (const river of rivers) {
      const vs = samplePath(river.nodes, false, 5);
      for (let i = 1; i < rs.length; i++) {
        for (let j = 1; j < vs.length; j++) {
          const hit = segHit(rs[i - 1], rs[i], vs[j - 1], vs[j]);
          if (!hit) continue;
          const key = road.id + ':' + river.id + ':' + Math.round(hit.x) + ':' + Math.round(hit.y);
          if (road.skipBridges && road.skipBridges.includes(key)) continue;
          const ang = Math.atan2(rs[i].y - rs[i - 1].y, rs[i].x - rs[i - 1].x);
          hits.push({ x: hit.x, y: hit.y, ang, roadId: road.id, riverId: river.id, key, width: riverWidthAt(river, vs[j].t) });
        }
      }
    }
  }
  // drop near-duplicates
  const kept = [];
  for (const h of hits) {
    if (kept.some(k => Math.hypot(k.x - h.x, k.y - h.y) < 18)) continue;
    kept.push(h);
  }
  return kept;
}

function segHit(a, b, c, d) {
  const den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(den) < 1e-8) return null;
  const t = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / den;
  const u = -((a.x - b.x) * (a.y - c.y) - (a.y - b.y) * (a.x - c.x)) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

export function snapTarget(doc, x, y, radius, ignoreId) {
  let best = null;
  const consider = (px, py, kind, extra) => {
    const d = Math.hypot(px - x, py - y);
    if (d <= radius && (!best || d < best.d)) best = { x: px, y: py, d, kind, ...extra };
  };
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    for (const it of layer.items) {
      if (it.id === ignoreId) continue;
      if (it.type === 'stamp') consider(it.x, it.y, 'place');
      if (it.type === 'text') consider(it.x, it.y, 'place');
      if (it.type === 'path' && it.nodes && it.nodes.length) {
        consider(it.nodes[0].x, it.nodes[0].y, 'end', { pathId: it.id });
        const last = it.nodes[it.nodes.length - 1];
        consider(last.x, last.y, 'end', { pathId: it.id });
        const near = nearestOnPath(it, x, y);
        if (near) consider(near.x, near.y, 'line', { pathId: it.id, t: near.t, river: isRiverKind(it.kind), width: isRiverKind(it.kind) ? riverWidthAt(it, near.t) : null });
      }
    }
  }
  return best;
}

export function pathBounds(item) {
  const nodes = item.nodes || [];
  if (!nodes.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
  const pad = (item.width || 8) + 8;
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2, rot: 0 };
}

export function defaultScale() {
  return {
    unit: 'km',
    widthKm: 360,
    aspect: 'free',
    calibrated: false,
    kmPerPx: null,
    placeA: null,
    placeB: null,
    distanceKm: 65,
    rangeKm: [50, 80],
    showBar: true
  };
}

export function defaultTravel() {
  return {
    foot: 30, horse: 50, fast: 80, cart: 25, ship: 140,
    tempo: 1, hours: 8, mode: 'horse'
  };
}

// 1 saeth = 1 Sapkowski staje ≈ 192 m, from 420 staje ≈ 50 miles.
export const SAETH_KM = 0.192;
export const UNIT_TO_KM = { km: 1, mi: 1.609344, league: 4.828032, saeth: SAETH_KM, u: 1 };

export function formatDistance(km, unit) {
  if (unit === 'saeth') {
    const saeth = Math.round(km / SAETH_KM);
    const kmN = km >= 100 ? Math.round(km) : Math.round(km * 10) / 10;
    const mi = Math.round((km / 1.609344) * 10) / 10;
    return saeth + ' saeth (' + kmN + ' км / ' + mi + ' миль)';
  }
  const f = UNIT_TO_KM[unit] || 1;
  const v = km / f;
  const n = v >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  const label = unit === 'mi' ? 'ми' : unit === 'league' ? 'лье' : unit === 'u' ? 'ед.' : 'км';
  return n + ' ' + label;
}
