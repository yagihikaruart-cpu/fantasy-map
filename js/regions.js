// Region geometry: hit tests, neighbour snapping, brush outlines and bucket fill.
import { makeCanvas } from './utils.js';
import { samplePath } from './paths.js';

export const REGION_COLORS = ['#c45c4a', '#d4a017', '#3d8f6e', '#3d6f9c', '#8a5a9c', '#c46b3a', '#6a8f3d', '#b85c7a'];

export function regionDefaults(index = 0) {
  return {
    color: REGION_COLORS[index % REGION_COLORS.length],
    fillOpacity: 0.26,
    border: 'none',
    borderWidth: 2.2,
    hatch: false,
    clipToCoast: true,
    label: true,
    note: ''
  };
}

export function pointInRegion(nodes, x, y) {
  let inside = false;
  for (let i = 0, j = nodes.length - 1; i < nodes.length; j = i++) {
    const a = nodes[i], b = nodes[j];
    if (((a.y > y) !== (b.y > y)) && (x < (b.x - a.x) * (y - a.y) / ((b.y - a.y) || 1e-9) + a.x)) inside = !inside;
  }
  return inside;
}

export function regionCentroid(nodes) {
  let x = 0, y = 0, a = 0;
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i], q = nodes[(i + 1) % nodes.length];
    const c = p.x * q.y - q.x * p.y;
    a += c; x += (p.x + q.x) * c; y += (p.y + q.y) * c;
  }
  if (Math.abs(a) < 1e-6) {
    nodes.forEach(n => { x += n.x; y += n.y; });
    return { x: x / nodes.length, y: y / nodes.length, area: 0 };
  }
  return { x: x / (3 * a), y: y / (3 * a), area: Math.abs(a) / 2 };
}

export function regionBounds(nodes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export function allRegions(doc) {
  const out = [];
  for (const layer of doc.layers) for (const it of layer.items) if (it.type === 'region' && it.nodes && it.nodes.length >= 3) out.push(it);
  return out;
}

export function hitRegion(doc, x, y) {
  const regions = allRegions(doc);
  for (let i = regions.length - 1; i >= 0; i--) if (pointInRegion(regions[i].nodes, x, y)) return regions[i];
  return null;
}

function nearestOnSeg(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
  let t = ((x - a.x) * dx + (y - a.y) * dy) / l2; t = Math.max(0, Math.min(1, t));
  return { x: a.x + dx * t, y: a.y + dy * t, d: Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t)) };
}

export function snapToNeighbours(doc, x, y, ignoreId, tol) {
  let best = null;
  for (const region of allRegions(doc)) {
    if (region.id === ignoreId) continue;
    const nodes = region.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const hit = nearestOnSeg(x, y, nodes[i], nodes[(i + 1) % nodes.length]);
      if (hit.d <= tol && (!best || hit.d < best.d)) best = hit;
    }
  }
  return best ? { x: best.x, y: best.y } : { x, y };
}

export function snapRegionNodes(doc, region, tol) {
  region.nodes = region.nodes.map(n => {
    const s = snapToNeighbours(doc, n.x, n.y, region.id, tol);
    return { ...n, x: Math.round(s.x * 10) / 10, y: Math.round(s.y * 10) / 10 };
  });
}

function simplify(pts, eps) {
  if (pts.length <= 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const ax = pts[a].x, ay = pts[a].y, dx = pts[b].x - ax, dy = pts[b].y - ay, len = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i].x - ax) * dy - (pts[i].y - ay) * dx) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  if (out.length > 2 && out[0].x === out[out.length - 1].x && out[0].y === out[out.length - 1].y) out.pop();
  return out;
}

// Moore neighbourhood contour of the first filled blob.
export function contourFromMask(mask, w, h, scale) {
  let sx = -1, sy = -1;
  for (let y = 0; y < h && sx < 0; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { sx = x; sy = y; break; }
  if (sx < 0) return [];
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const pts = [];
  let x = sx, y = sy, dir = 0;
  for (let step = 0; step < w * h; step++) {
    pts.push({ x: (x + 0.5) / scale, y: (y + 0.5) / scale });
    let found = false;
    for (let k = 0; k < 8; k++) {
      const nd = (dir + 6 + k) % 8;
      const nx = x + dirs[nd][0], ny = y + dirs[nd][1];
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && mask[ny * w + nx]) { x = nx; y = ny; dir = nd; found = true; break; }
    }
    if (!found) break;
    if (x === sx && y === sy && pts.length > 2) break;
  }
  return simplify(pts, 2.4 / scale);
}

function maskSize(doc) {
  const scale = Math.min(1, 720 / Math.max(doc.width, doc.height));
  return { scale, w: Math.max(2, Math.round(doc.width * scale)), h: Math.max(2, Math.round(doc.height * scale)) };
}

function landMaskData(doc, w, h, scale) {
  const c = makeCanvas(w, h); const g = c.getContext('2d');
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.fillStyle = '#fff';
  const land = doc.layers.find(l => l.role === 'land');
  if (!land) return null;
  for (const it of land.items) {
    if (it.type !== 'land') continue;
    g.globalCompositeOperation = it.mode === 'erase' ? 'destination-out' : 'source-over';
    if (it.shape === 'lasso' || it.shape === 'poly') {
      g.beginPath(); it.pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill();
    } else if (it.pts) {
      g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = it.size || 20; g.strokeStyle = '#fff';
      g.beginPath(); it.pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke();
    }
  }
  // river channels cut the land, so a fill stops at the water
  for (const layer of doc.layers) for (const it of layer.items) {
    if (it.type !== 'path' || (it.kind !== 'river' && it.kind !== 'stream')) continue;
    const samples = samplePath(it.nodes, false, 4);
    g.globalCompositeOperation = 'destination-out';
    g.lineWidth = Math.max(4, it.width || 8); g.lineCap = 'round'; g.strokeStyle = '#000';
    g.beginPath(); samples.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
  }
  const img = g.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = img[i * 4 + 3] > 40 ? 1 : 0;
  return mask;
}

function barrierMask(doc, w, h, scale) {
  const c = makeCanvas(w, h); const g = c.getContext('2d');
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const layer of doc.layers) for (const it of layer.items) {
    if (it.type === 'path' && (it.kind === 'border' || it.kind === 'wall' || it.kind === 'river')) {
      const samples = samplePath(it.nodes, false, 4);
      g.lineWidth = Math.max(3, (it.width || 3) + 2);
      g.beginPath(); samples.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
    }
    if (it.type === 'stamp' && /^(mtn-|hill-|relief-)/.test(it.key || '')) {
      g.fillStyle = '#fff';
      g.beginPath(); g.ellipse(it.x, it.y, (it.w || 40) * 0.38, (it.h || 30) * 0.32, (it.rot || 0) * Math.PI / 180, 0, Math.PI * 2); g.fill();
    }
    if (it.type === 'region' && it.nodes) {
      g.lineWidth = 3; g.beginPath(); it.nodes.forEach((n, i) => i ? g.lineTo(n.x, n.y) : g.moveTo(n.x, n.y)); g.closePath(); g.stroke();
    }
  }
  const img = g.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = img[i * 4 + 3] > 40 ? 1 : 0;
  return mask;
}

export function bucketRegion(doc, x, y, clipToCoast) {
  const { scale, w, h } = maskSize(doc);
  const land = clipToCoast ? landMaskData(doc, w, h, scale) : null;
  const barrier = barrierMask(doc, w, h, scale);
  const sx = Math.max(0, Math.min(w - 1, Math.floor(x * scale)));
  const sy = Math.max(0, Math.min(h - 1, Math.floor(y * scale)));
  if (land && !land[sy * w + sx]) return [];
  if (barrier[sy * w + sx]) return [];
  const seen = new Uint8Array(w * h);
  const stack = [sx, sy];
  seen[sy * w + sx] = 1;
  let count = 0;
  while (stack.length) {
    const cy = stack.pop(), cx = stack.pop();
    count++;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const i = ny * w + nx;
      if (seen[i] || barrier[i] || (land && !land[i])) continue;
      seen[i] = 1; stack.push(nx, ny);
    }
  }
  if (count < 12) return [];
  return contourFromMask(seen, w, h, scale);
}

export function brushRegion(doc, pts, size, clipToCoast) {
  const { scale, w, h } = maskSize(doc);
  const c = makeCanvas(w, h); const g = c.getContext('2d');
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = size;
  g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
  if (pts.length === 1) { g.beginPath(); g.arc(pts[0].x, pts[0].y, size / 2, 0, Math.PI * 2); g.fill(); }
  if (clipToCoast) {
    const land = landMaskData(doc, w, h, scale);
    if (land) {
      const img = g.getImageData(0, 0, w, h);
      for (let i = 0; i < land.length; i++) if (!land[i]) img.data[i * 4 + 3] = 0;
      g.putImageData(img, 0, 0);
    }
  }
  const img = g.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = img[i * 4 + 3] > 40 ? 1 : 0;
  return contourFromMask(mask, w, h, scale);
}

export function nextRegionColor(doc) {
  return REGION_COLORS[allRegions(doc).length % REGION_COLORS.length];
}
