// Procedural paper textures (deterministic by seed). Nothing is loaded from images.
import { mulberry32, makeCanvas } from './utils.js';

export const PAPERS = {
  parchment: { base: '#ead6ab', blot: [150, 110, 55], blotA: 0.22, vign: [110, 72, 30], vignA: 0.42, fibers: 0.10, stains: 0, grain: 0.07 },
  aged:      { base: '#dcc08b', blot: [120, 82, 36], blotA: 0.30, vign: [80, 50, 20], vignA: 0.55, fibers: 0.14, stains: 0, grain: 0.09 },
  vellum:    { base: '#f2e7cd', blot: [190, 160, 110], blotA: 0.12, vign: [150, 115, 70], vignA: 0.22, fibers: 0.07, stains: 0, grain: 0.05 },
  cotton:    { base: '#f4efe4', blot: [186, 176, 158], blotA: 0.16, vign: [170, 158, 138], vignA: 0.12, fibers: 0.16, stains: 0, grain: 0.11, cotton: true },
  leather:   { base: '#d2b184', blot: [150, 108, 62], blotA: 0.18, vign: [150, 108, 64], vignA: 0.28, fibers: 0.07, stains: 0, grain: 0.08, leather: true },
  folded:    { base: '#efe2c4', blot: [160, 128, 78], blotA: 0.16, vign: [120, 90, 48], vignA: 0.28, fibers: 0.06, stains: 0, grain: 0.06, folds: true },
  cream:     { base: '#f6efdc', blot: [210, 190, 150], blotA: 0.14, vign: [190, 165, 120], vignA: 0.20, fibers: 0.05, stains: 0, grain: 0.04 },
  mint:      { base: '#eaf1e2', blot: [170, 200, 170], blotA: 0.16, vign: [140, 170, 140], vignA: 0.20, fibers: 0.04, stains: 0, grain: 0.04 },
  linen:     { base: '#efe7d3', blot: [190, 170, 130], blotA: 0.10, vign: [150, 125, 85], vignA: 0.18, fibers: 0.02, stains: 0, grain: 0.05, weave: true },
  white:     { base: '#fbfaf5', blot: [200, 195, 185], blotA: 0.04, vign: [0, 0, 0], vignA: 0, fibers: 0.02, stains: 0, grain: 0.03 },
  night:     { base: '#152033', blot: [40, 58, 92], blotA: 0.28, vign: [6, 10, 22], vignA: 0.55, fibers: 0.04, stains: 0, grain: 0.06 },
  journal:   { base: '#f3ead6', blot: [170, 140, 90], blotA: 0.12, vign: [140, 110, 70], vignA: 0.18, fibers: 0.06, stains: 0, grain: 0.05, weave: true },
  none:      { none: true }
};
// Papers offered first in the picker. Older keys stay so saved maps keep opening.
export const PAPER_CHOICES = ['parchment', 'aged', 'vellum', 'cotton', 'leather', 'folded', 'white', 'cream', 'linen', 'journal', 'mint', 'night', 'none'];
export const PAPER_KEYS = Object.keys(PAPERS);

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

function blotchCanvas(cols, rows, rgb, maxA, rng) {
  const c = makeCanvas(cols, rows); const g = c.getContext('2d');
  const img = g.createImageData(cols, rows);
  for (let i = 0; i < cols * rows; i++) { const v = rng(); img.data[i * 4] = rgb[0]; img.data[i * 4 + 1] = rgb[1]; img.data[i * 4 + 2] = rgb[2]; img.data[i * 4 + 3] = Math.floor(Math.pow(v, 2.2) * 255 * maxA); }
  g.putImageData(img, 0, 0); return c;
}
let grainTile = null;
function getGrain() {
  if (grainTile) return grainTile;
  const n = 256; const c = makeCanvas(n, n); const g = c.getContext('2d'); const img = g.createImageData(n, n); const r = mulberry32(99);
  for (let i = 0; i < n * n; i++) { const v = r() < 0.5 ? 0 : 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = Math.floor(r() * 255); }
  g.putImageData(img, 0, 0); grainTile = c; return c;
}

// Draw paper into ctx sized W x H pixels, for a document docW wide (keeps texture scale consistent between view and export)
export function renderPaper(ctx, W, H, paper, docW) {
  const T = PAPERS[paper.type] || PAPERS.parchment;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (T.none) { ctx.restore(); return; }
  const s = W / docW; const rng = mulberry32(paper.seed || 1);
  ctx.fillStyle = paper.color || T.base; ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  // multi-octave blotches
  const aspect = H / W;
  for (const [cells, a] of [[5, 1], [11, 0.8], [26, 0.55], [70, 0.35]]) {
    const bc = blotchCanvas(cells, Math.max(2, Math.round(cells * aspect)), T.blot, T.blotA * a, rng);
    ctx.drawImage(bc, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
  }
  // lighter clouds
  const lc = blotchCanvas(9, Math.max(2, Math.round(9 * aspect)), [255, 250, 235], 0.35, rng); ctx.drawImage(lc, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
  // grain
  const pat = ctx.createPattern(getGrain(), 'repeat');
  const gs = Math.max(0.5, s * 1.6); pat.setTransform(new DOMMatrix([gs, 0, 0, gs, 0, 0]));
  ctx.globalAlpha = T.grain; ctx.fillStyle = pat; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
  // linen weave
  if (T.weave) {
    ctx.globalAlpha = 0.06; ctx.strokeStyle = '#6b5a3a'; ctx.lineWidth = Math.max(0.5, 1.2 * s);
    const step = 5 * s; ctx.beginPath();
    for (let x = 0; x < W; x += step) { ctx.moveTo(x + rng() * step * 0.3, 0); ctx.lineTo(x, H); }
    for (let y = 0; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y + rng() * step * 0.3); }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  // fibres
  const docH = H / s; const nf = Math.floor(docW * docH / 9000 * T.fibers * 10);
  ctx.strokeStyle = `rgba(${T.blot.join(',')},0.35)`; ctx.lineWidth = Math.max(0.4, 0.9 * s); ctx.beginPath();
  for (let i = 0; i < nf; i++) { const x = rng() * W, y = rng() * H, l = (8 + rng() * 30) * s, a = rng() * Math.PI; ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (rng() - 0.5) * 6 * s, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); }
  ctx.globalAlpha = Math.min(1, T.fibers * 6); ctx.stroke(); ctx.globalAlpha = 1;
  if (T.cotton) paintCotton(ctx, W, H, s, rng);
  if (T.leather) paintLeather(ctx, W, H, s, rng);
  if (T.folds) paintFolds(ctx, W, H, rng);
  // vignette / burnt edges
  if (T.vignA > 0) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.56);
    g.addColorStop(0, `rgba(${T.vign.join(',')},0)`); g.addColorStop(0.7, `rgba(${T.vign.join(',')},${T.vignA * 0.35})`); g.addColorStop(1, `rgba(${T.vign.join(',')},${T.vignA})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const e = Math.min(W, H) * 0.02;
    for (const [x0, y0, x1, y1] of [[0, 0, e, 0], [W, 0, W - e, 0], [0, 0, 0, e], [0, H, 0, H - e]]) {
      const lg = ctx.createLinearGradient(x0, y0, x1, y1); lg.addColorStop(0, `rgba(${T.vign.join(',')},${T.vignA * 0.6})`); lg.addColorStop(1, `rgba(${T.vign.join(',')},0)`);
      ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
    }
  }
  ctx.restore();
}

function paintCotton(ctx, W, H, s, rng) {
  ctx.save();
  ctx.globalAlpha = 0.18; ctx.strokeStyle = '#8d8474'; ctx.lineWidth = Math.max(0.6, 1.1 * s);
  const n = Math.floor((W * H) / (900 * Math.max(0.4, s * s)));
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = rng() * W, y = rng() * H, a = rng() * Math.PI, l = (3 + rng() * 9) * s;
    ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
  }
  ctx.stroke();
  ctx.restore();
}
function paintLeather(ctx, W, H, s, rng) {
  ctx.save();
  const n = Math.floor((W * H) / (140 * Math.max(0.35, s * s)));
  for (let i = 0; i < n; i++) {
    const x = rng() * W, y = rng() * H, r = (0.6 + rng() * 1.4) * s;
    ctx.fillStyle = rng() < 0.5 ? 'rgba(120,78,40,0.14)' : 'rgba(245,220,175,0.16)';
    ctx.beginPath(); ctx.ellipse(x, y, r * 1.3, r, rng() * 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function paintFolds(ctx, W, H, rng) {
  ctx.save();
  const creases = [
    [0.18, 0.0, 0.34, 1.0],
    [0.62, 0.0, 0.48, 1.0],
    [0.0, 0.42, 1.0, 0.58]
  ];
  for (const [x0, y0, x1, y1] of creases) {
    const ax = x0 * W, ay = y0 * H, bx = x1 * W, by = y1 * H;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const band = Math.min(W, H) * (0.035 + rng() * 0.015);
    const g = ctx.createLinearGradient(ax + nx * band, ay + ny * band, ax - nx * band, ay - ny * band);
    g.addColorStop(0, 'rgba(255,248,230,0)');
    g.addColorStop(0.42, 'rgba(255,250,236,0.16)');
    g.addColorStop(0.5, 'rgba(90,64,32,0.16)');
    g.addColorStop(0.58, 'rgba(70,48,22,0.08)');
    g.addColorStop(1, 'rgba(255,248,230,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

export function paperBaseColor(paper) { const T = PAPERS[paper.type] || PAPERS.parchment; return paper.color || T.base || '#ffffff'; }
export { hexToRgb };
