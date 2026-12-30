import { uid, clamp, makeCanvas, r1, downloadBlob, readFileAs, mulberry32 } from './utils.js';
import { STAMPS, STAMP_MAP, CATEGORIES, stampThumb, PALETTES } from './stamps.js';
import { renderPaper, PAPERS, PAPER_KEYS, PAPER_CHOICES, paperBaseColor } from './paper.js';
import { renderLayerContents, renderDocument, drawStroke, drawStamp, itemBox, imageCache, LAND_DEFAULTS, pathRiver, drawLegend } from './render.js';
import { t, setLang, getLang, applyI18n, stampName } from './i18n.js';
import * as store from './store.js';
import { STYLE_KEYS, styleOf, styleName, landOf } from './styles.js';
import { PATH_KINDS, nodesFromFreehand, hitPath, pathMidpoints, snapTarget, samplePath, pathLength, nearestOnPath, defaultScale, defaultTravel, formatDistance, riverWidthAt } from './paths.js';
import { migrateDoc, applyStylePaper } from './migrate.js';
import { jpegPdf, canvasJpeg } from './pdf.js';
import { regionDefaults, snapToNeighbours, snapRegionNodes, bucketRegion, brushRegion, hitRegion, nextRegionColor, allRegions, pointInRegion } from './regions.js';
import { buildRouteNodes, routeLengthPx, travelTime } from './routes.js';

const BUNDLED_FONTS = ['EB Garamond', 'Cormorant Garamond', 'Philosopher', 'Marck Script', 'Kurale', 'Cinzel', 'Cinzel Decorative', 'IM Fell English SC', 'Pirata One', 'Forum', 'Bad Script'];
const PRESETS = [
  ['a4l', 'A4 · 300 dpi ⟷', 3508, 2480], ['a4p', 'A4 · 300 dpi ↕', 2480, 3508], ['a3l', 'A3 · 300 dpi ⟷', 4961, 3508], ['a3p', 'A3 · 300 dpi ↕', 3508, 4961],
  ['a4l150', 'A4 · 150 dpi ⟷', 1754, 1240], ['hd', 'Full HD 1920×1080', 1920, 1080], ['4k', '4K 3840×2160', 3840, 2160], ['sq', '3000×3000', 3000, 3000], ['custom', null, 0, 0]
];
const THEME_TOOL_COLORS = Object.fromEntries(STYLE_KEYS.map(k => [k, styleOf(k).tools]));
const PRINTS = [
  ['canvas', null, 0, 0],
  ['a5', 'A5', 148, 210], ['a4', 'A4', 210, 297], ['a3', 'A3', 297, 420], ['a2', 'A2', 420, 594],
  ['p3040', '30×40 см', 300, 400], ['p5070', '50×70 см', 500, 700], ['p6090', '60×90 см', 600, 900]
];

// ---------------- state ----------------
let doc = null;
const view = { zoom: 0.25, ox: 0, oy: 0 };
let tool = 'land';
const defaultsOpts = () => ({
  pen: { size: 5, opacity: 1, color: THEME_TOOL_COLORS.ink.pen, pressure: true },
  land: { size: 90, mode: 'add', shape: 'brush', rough: 0.35 },
  water: { size: 160, opacity: 0.35, color: THEME_TOOL_COLORS.ink.water, soft: 0.18 },
  eraser: { size: 50, opacity: 1 },
  river: { size: 10, opacity: 1, color: THEME_TOOL_COLORS.ink.river, reverse: false, mode: 'channel', chSize: 46, taper: 0.1 },
  road: { size: 4, opacity: 1, color: THEME_TOOL_COLORS.ink.road, roadStyle: 'dashed' },
  paths: { kind: 'road', width: 4, smooth: 0.6, snap: true },
  region: { clipToCoast: true, name: '', mode: 'contour', color: '#c45c4a', fillOpacity: 0.26, border: 'none', borderWidth: 2.2, hatch: false, brush: 70 },
  route: { mode: 'horse', name: '' },
  terrain: { biome: 'forest', size: 70 },
  ruler: { alongRoad: false },
  pin: { name: '' },
  stamp: { key: 'mtn-peak', size: 1, scatter: false, density: 0.5, jitter: 0.3, mix: true, cat: 'mountains' },
  text: { font: 'EB Garamond', size: 70, color: THEME_TOOL_COLORS.ink.text, halo: true, haloColor: THEME_TOOL_COLORS.ink.halo, bold: false, italic: false, curve: 0, spacing: 0.04 },
});
let opts = defaultsOpts();
try { const o = JSON.parse(localStorage.getItem('fmap-opts') || 'null'); if (o) for (const k in opts) Object.assign(opts[k], o[k] || {}); } catch { }
const saveOpts = () => localStorage.setItem('fmap-opts', JSON.stringify(opts));
let sel = null; // {layerId, itemId}
let draft = null; // path or region being drawn
let nodeSel = -1;
let rulerPts = [];
let mapTab = 'scale';
let calibPick = null; // 'A' | 'B'
let history = [], hIdx = -1;
let fileHandle = null;
const caches = new Map(); // layerId -> {canvas, dirty, land:{}}
let paperCache = null;

const $ = (s) => document.querySelector(s);
const view$ = $('#view'); const vctx = view$.getContext('2d');

// ---------------- interface scale (chrome only; the map canvas stays 1:1) ----------------
const UI_MIN = 0.75, UI_MAX = 2;
let uiScale = 1;
function suggestedUiScale() {
  const w = window.screen?.width || window.innerWidth || 1280;
  const dpr = window.devicePixelRatio || 1;
  if (w >= 2800 || (dpr >= 2 && w >= 1600)) return 1.5;
  if (w >= 2200 || dpr >= 1.75) return 1.25;
  return 1;
}
function snapUiScale(v) {
  const n = Math.round(Number(v) * 20) / 20; // 5% grid, then the controls step by about 10%
  return clamp(n, UI_MIN, UI_MAX);
}
function readUiScale() {
  const saved = localStorage.getItem('fmap-ui-scale');
  if (saved != null && saved !== '') return snapUiScale(saved);
  return snapUiScale(suggestedUiScale());
}
function applyUiScale() {
  document.documentElement.style.setProperty('--ui', String(uiScale));
  const top = $('#topbar').getBoundingClientRect().height;
  const s = uiScale || 1;
  for (const id of ['stylePop', 'mapPop']) $('#' + id).style.top = ((top + 8) / s) + 'px';
  $('#updateBar').style.top = ((top + 10) / s) + 'px';
  resizeView();
  if (!$('#mapPop').hidden) syncUiScaleControls();
}
function setUiScale(v, announce = true) {
  uiScale = snapUiScale(v);
  localStorage.setItem('fmap-ui-scale', String(uiScale));
  applyUiScale();
  if (announce) toast(t('uiScaleToast').replace('%s', String(Math.round(uiScale * 100))));
}
function bumpUiScale(dir) {
  const pct = Math.round(uiScale * 100);
  let next = dir > 0 ? (pct < 80 ? 80 : pct + 10) : (pct <= 80 ? 75 : pct - 10);
  setUiScale(next / 100);
}
let uiWheelAcc = 0;
function stepUiFromWheel(e) {
  uiWheelAcc += e.deltaY;
  if (Math.abs(uiWheelAcc) < 40) return;
  bumpUiScale(uiWheelAcc < 0 ? 1 : -1);
  uiWheelAcc = 0;
}
function placeFixed(el, x, y) {
  // CSS zoom scales the coordinate space of the fixed element, so convert viewport pixels back.
  const s = uiScale || 1;
  el.style.left = (x / s) + 'px';
  el.style.top = (y / s) + 'px';
}
function syncUiScaleControls() {
  const range = $('#uiScaleRange'), val = $('#uiScaleVal');
  if (!range) return;
  range.value = String(Math.round(uiScale * 100));
  if (val) val.textContent = Math.round(uiScale * 100) + '%';
}
uiScale = readUiScale();
document.documentElement.style.setProperty('--ui', String(uiScale));

// ---------------- document ----------------
function makeLayer(name, role) { return { id: uid(), name, role, visible: true, locked: false, opacity: 1, items: [] }; }
function newDoc(w = 3508, h = 2480, style = 'ink', title) {
  const names = t('layerNames');
  const roles = ['sea', 'land', 'paths', 'objects', 'labels', 'frame', 'above'];
  const layers = roles.map((r, i) => makeLayer(names[i], r));
  return { app: 'fantasy-map-studio', version: 2, title: title || t('untitled'), width: w, height: h, style, paper: { type: styleOf(style).paper || 'parchment', seed: Math.floor(Math.random() * 1e6), color: null }, layers, activeLayer: layers[1].id, assets: { stamps: {}, fonts: {}, overrides: {} }, scale: defaultScale(), travel: defaultTravel(), showRegions: true, showLegend: true, showRoutes: true, created: new Date().toISOString() };
}
const layerById = (id) => doc.layers.find(l => l.id === id);
const activeLayer = () => layerById(doc.activeLayer) || doc.layers[doc.layers.length - 1];
const workScale = () => Math.min(1, 2600 / Math.max(doc.width, doc.height));
function markDirty(layer) { const c = caches.get(layer.id); if (c) c.dirty = true; requestDraw(); }
function markAllDirty() { for (const c of caches.values()) c.dirty = true; requestDraw(); }
function ensureCache(layer) {
  const ws = workScale(); const W = Math.ceil(doc.width * ws), H = Math.ceil(doc.height * ws);
  let c = caches.get(layer.id);
  if (!c) { c = { canvas: null, dirty: true, land: {} }; caches.set(layer.id, c); }
  if (c.dirty || !c.canvas || c.canvas.width !== W || c.canvas.height !== H) { c.canvas = renderLayerContents(layer, doc, W, H, ws, c.land); c.dirty = false; }
  return c;
}
function ensurePaper() {
  const ws = workScale(); const key = JSON.stringify(doc.paper) + doc.width + 'x' + doc.height;
  if (!paperCache || paperCache.key !== key) { const W = Math.ceil(doc.width * ws), H = Math.ceil(doc.height * ws); const c = makeCanvas(W, H); renderPaper(c.getContext('2d'), W, H, doc.paper, doc.width); paperCache = { key, canvas: c }; }
  return paperCache.canvas;
}
const serialize = () => JSON.stringify(doc, (k, v) => (k.startsWith('_') ? undefined : v));

// ---------------- history / autosave ----------------
function snap() { return JSON.stringify({ layers: doc.layers, width: doc.width, height: doc.height, style: doc.style, paper: doc.paper, activeLayer: doc.activeLayer, title: doc.title, scale: doc.scale, travel: doc.travel, assets: doc.assets }, (k, v) => (k.startsWith('_') ? undefined : v)); }
function pushHistory() {
  history = history.slice(0, hIdx + 1); history.push(snap()); if (history.length > 80) history.shift(); hIdx = history.length - 1;
  updateUndoButtons(); scheduleAutosave();
}
function restoreSnap(s) {
  const o = JSON.parse(s); Object.assign(doc, o);
  if (sel && !findItem(sel.itemId)) sel = null;
  caches.clear(); paperCache = null; refreshAll(); scheduleAutosave();
  loadAssets().then(() => { markAllDirty(); persistStampLibrary(); });
}
function undo() { if (hIdx > 0) { hIdx--; restoreSnap(history[hIdx]); updateUndoButtons(); } }
function redo() { if (hIdx < history.length - 1) { hIdx++; restoreSnap(history[hIdx]); updateUndoButtons(); } }
function updateUndoButtons() { $('#btnUndo').disabled = hIdx <= 0; $('#btnRedo').disabled = hIdx >= history.length - 1; }
let autosaveT = null;
function scheduleAutosave() { clearTimeout(autosaveT); autosaveT = setTimeout(async () => { try { await store.saveAutosave(serialize()); status(t('autosaved')); } catch (e) { console.warn(e); } }, 1200); }

// ---------------- view ----------------
let drawQueued = false;
function requestDraw() { if (!drawQueued) { drawQueued = true; requestAnimationFrame(draw); } }
function resizeView() { const r = view$.getBoundingClientRect(); const d = devicePixelRatio || 1; view$.width = Math.round(r.width * d); view$.height = Math.round(r.height * d); requestDraw(); }
function fitView() { const r = view$.getBoundingClientRect(); const z = Math.min((r.width - 40) / doc.width, (r.height - 40) / doc.height); view.zoom = z; view.ox = (r.width - doc.width * z) / 2; view.oy = (r.height - doc.height * z) / 2; requestDraw(); }
const toDoc = (sx, sy) => [(sx - view.ox) / view.zoom, (sy - view.oy) / view.zoom];
const toScreen = (x, y) => [x * view.zoom + view.ox, y * view.zoom + view.oy];
let hover = null; // doc coords of pointer
let live = null;   // active interaction
function draw() {
  drawQueued = false; if (!doc) return;
  const d = devicePixelRatio || 1; const g = vctx;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, view$.width, view$.height);
  g.setTransform(d * view.zoom, 0, 0, d * view.zoom, d * view.ox, d * view.oy);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = view.zoom < 0.5 ? 'medium' : 'high';
  g.save(); g.shadowColor = '#000a'; g.shadowBlur = 24 * d; g.fillStyle = '#888'; g.fillRect(0, 0, doc.width, doc.height); g.restore();
  // checker for transparent paper
  if (PAPERS[doc.paper.type]?.none) { g.fillStyle = '#fff'; g.fillRect(0, 0, doc.width, doc.height); }
  g.drawImage(ensurePaper(), 0, 0, doc.width, doc.height);
  const st = styleOf(doc.style);
  if (st.seaWash) { g.fillStyle = st.seaWash; g.globalAlpha = 0.55; g.fillRect(0, 0, doc.width, doc.height); g.globalAlpha = 1; }
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    const c = (live && live.layerId === layer.id && live.liveCache) ? caches.get(layer.id) : ensureCache(layer);
    g.globalAlpha = layer.opacity ?? 1; g.drawImage(c.canvas, 0, 0, doc.width, doc.height); g.globalAlpha = 1;
  }
  if (doc.showLegend !== false && doc.showRegions !== false) drawLegend(g, doc, doc.style);
  if (doc.scale && doc.scale.showBar) drawViewScaleBar(g);
  drawOverlay(g, d);
  $('#stZoom').textContent = `${t('zoom')}: ${Math.round(view.zoom * 100)}%`;
}
function drawOverlay(g, d) {
  const px = 1 / view.zoom;
  // selection
  const it = sel && findItem(sel.itemId);
  if (it && it.type !== 'path' && it.type !== 'region') {
    const b = itemBox(it);
    if (b) {
      g.save(); g.translate(b.cx, b.cy); g.rotate(b.rot * Math.PI / 180);
      g.strokeStyle = '#7fd3d8'; g.lineWidth = 1.5 * px; g.setLineDash([6 * px, 4 * px]); g.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h); g.setLineDash([]);
      const hs = 9 * px; g.fillStyle = '#fff'; g.strokeStyle = '#2a7d83';
      for (const [hx, hy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.fillRect(hx * b.w / 2 - hs / 2, hy * b.h / 2 - hs / 2, hs, hs); g.strokeRect(hx * b.w / 2 - hs / 2, hy * b.h / 2 - hs / 2, hs, hs); }
      g.beginPath(); g.moveTo(0, -b.h / 2); g.lineTo(0, -b.h / 2 - 26 * px); g.stroke();
      g.beginPath(); g.arc(0, -b.h / 2 - 30 * px, 6 * px, 0, 7); g.fill(); g.stroke();
      g.restore();
    }
  }
  if (live && live.kind === 'lasso') { g.strokeStyle = '#e2c487'; g.lineWidth = 2 * px; g.beginPath(); live.item.pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.stroke(); g.fillStyle = '#e2c48733'; g.fill(); }
  if (live && live.kind === 'regionBrush') { g.strokeStyle = opts.region.color || '#c45c4a'; g.globalAlpha = 0.45; g.lineWidth = opts.region.brush; g.lineCap = 'round'; g.beginPath(); live.pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke(); g.globalAlpha = 1; }
  drawDraft(g, px);
  const pathSel = it && (it.type === 'path' || it.type === 'region' || it.type === 'route') ? it : null;
  if (pathSel) drawPathHandles(g, pathSel, px);
  if (rulerPts.length) drawRuler(g, px);
  if (!hover) return;
  const brushTools = { pen: 1, land: 1, water: 1, eraser: 1, river: 1, road: 1, terrain: 1, region: opts.region.mode === 'brush' ? 1 : 0 };
  if (brushTools[tool] && !(tool === 'land' && opts.land.shape === 'lasso')) {
    const r = toolSize() / 2; g.strokeStyle = '#fff'; g.lineWidth = 1 * px; g.beginPath(); g.arc(hover[0], hover[1], Math.max(r, 2 * px), 0, 7); g.stroke();
    g.strokeStyle = '#000'; g.beginPath(); g.arc(hover[0], hover[1], Math.max(r, 2 * px) + px, 0, 7); g.stroke();
  }
  if (tool === 'stamp' && !live) {
    const def = STAMP_MAP[opts.stamp.key];
    if (def && !def.frame || opts.stamp.key?.startsWith('custom:')) { const ghost = makeStampItem(hover[0], hover[1], opts.stamp.key, 7); if (ghost) { g.save(); g.globalAlpha = 0.55; drawStamp(g, ghost, doc.style); g.restore(); } }
  }
}

const toolSize = () => (tool === 'river' && opts.river.mode === 'channel' ? opts.river.chSize : tool === 'region' ? opts.region.brush : opts[tool].size);

// ---------------- land layer targeting & silent-failure warnings ----------------
// The land brush always paints on the «Суша» (land) layer unless the user explicitly selected another layer
// that is meant for land (never a hidden/locked one).
let landLayerChosenByUser = false;
function landTarget() {
  const a = activeLayer();
  if (landLayerChosenByUser || a.role === 'land') return a;
  return doc.layers.find(l => l.role === 'land') || a;
}
const rgb = (hex) => { const n = parseInt((hex || '#000000').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
function colorDist(a, b) { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); }
function warnLandIssues(layer, item) {
  const msgs = [];
  if ((layer.opacity ?? 1) < 0.05) msgs.push(t('wLayerOpacity').replace('%s', layer.name));
  const li = doc.layers.indexOf(layer);
  for (let k = li + 1; k < doc.layers.length; k++) { const u = doc.layers[k]; if (u.visible && (u.opacity ?? 1) > 0.5 && u.items.some(i => i.type === 'fill' && (i.opacity ?? 1) > 0.5)) { msgs.push(t('wCovered').replace('%s', u.name)); break; } }
  const L = layer.land || LAND_DEFAULTS[doc.style];
  if (item.mode === 'erase') msgs.push(t('wEraseMode'));
  else {
    if ((L.alpha ?? 1) < 0.05 && (L.coastWidth ?? 1) < 0.2) msgs.push(t('wInvisibleLand'));
    else if ((L.alpha ?? 1) < 0.3 && colorDist(L.color, paperBaseColor(doc.paper)) < 22 && (L.coastWidth ?? 1) < 0.6) msgs.push(t('wSameColor'));
  }
  if (tool === 'land' && opts.land.shape === 'brush' && opts.land.size * view.zoom < 1.5) msgs.push(t('wTinyBrush'));
  // off-canvas?
  const pts = item.pts || [];
  if (pts.length && pts.every(p => p[0] < -50 || p[1] < -50 || p[0] > doc.width + 50 || p[1] > doc.height + 50)) msgs.push(t('wOffCanvas'));
  if (msgs.length) toast(msgs.join(' '), 6500);
}

// ---------------- items ----------------
function findItem(id) { for (const l of doc.layers) { const it = l.items.find(i => i.id === id); if (it) return it; } return null; }
function findItemLayer(id) { return doc.layers.find(l => l.items.some(i => i.id === id)); }
const unit = () => Math.min(doc.width, doc.height) / 1100;
function makeStampItem(x, y, key, seed, scaleMul = 1) {
  if (key.startsWith('custom:')) {
    const id = key.slice(7); const a = doc.assets.stamps[id]; if (!a) return null;
    const base = 140 * unit() * opts.stamp.size * scaleMul; const k = base / Math.max(a.w, a.h);
    return { id: uid(), type: 'stamp', custom: id, x: r1(x), y: r1(y), w: r1(a.w * k), h: r1(a.h * k), rot: 0, seed };
  }
  const def = STAMP_MAP[key]; if (!def) return null;
  if (def.frame) return { id: uid(), type: 'stamp', key, x: doc.width / 2, y: doc.height / 2, w: doc.width, h: doc.height, rot: 0, seed };
  const u = unit() * opts.stamp.size * scaleMul;
  return { id: uid(), type: 'stamp', key, x: r1(x), y: r1(y), w: r1(def.w * u), h: r1(def.h * u), rot: 0, seed };
}
function pointInRegionSafe(it, x, y) { return it.nodes && it.nodes.length >= 3 && pointInRegion(it.nodes, x, y); }
function hitTest(x, y) {
  const tol = 8 / view.zoom;
  for (let li = doc.layers.length - 1; li >= 0; li--) {
    const l = doc.layers[li]; if (!l.visible || l.locked) continue;
    for (let i = l.items.length - 1; i >= 0; i--) {
      const it = l.items[i];
      if (it.type === 'path' && hitPath(it, x, y, tol) != null) return { layer: l, item: it };
      if (it.type === 'region' && doc.showRegions !== false && it.nodes && pointInRegionSafe(it, x, y)) return { layer: l, item: it };
      if (it.type === 'route' && doc.showRoutes !== false && hitPath({ nodes: it.nodes, kind: 'road', width: 8 }, x, y, tol) != null) return { layer: l, item: it };
      const b = itemBox(it); if (!b) continue;
      if (it.type === 'stamp' && STAMP_MAP[it.key]?.frame) { // frames: only the border band is clickable
        const m = Math.min(doc.width, doc.height) * 0.06; if (x > m && y > m && x < doc.width - m && y < doc.height - m) continue;
      }
      const a = -b.rot * Math.PI / 180; const dx = x - b.cx, dy = y - b.cy;
      const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2) return { layer: l, item: it };
    }
  }
  return null;
}
function handleHit(sx, sy) {
  const it = sel && findItem(sel.itemId); if (!it) return null; const b = itemBox(it); if (!b) return null;
  const a = b.rot * Math.PI / 180; const pt = (lx, ly) => toScreen(b.cx + lx * Math.cos(a) - ly * Math.sin(a), b.cy + lx * Math.sin(a) + ly * Math.cos(a));
  const px = 1 / view.zoom;
  const rk = pt(0, -b.h / 2 - 30 * px); if (Math.hypot(sx - rk[0], sy - rk[1]) < 10) return 'rotate';
  for (const [hx, hy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = pt(hx * b.w / 2, hy * b.h / 2); if (Math.hypot(sx - p[0], sy - p[1]) < 10) return 'scale'; }
  return null;
}
function select(layer, item) { sel = item ? { layerId: layer.id, itemId: item.id } : null; nodeSel = -1; if (layer) doc.activeLayer = layer.id; renderLayers(); renderProps(); requestDraw(); }
function pathsLayer() { return doc.layers.find(l => l.role === 'paths' && !l.locked) || activeLayer(); }
function landLayer() { return doc.layers.find(l => l.role === 'land') || activeLayer(); }
function touchLand() { const l = landLayer(); if (l) markDirty(l); }
function snapXY(x, y, ignoreId) {
  if (!opts.paths.snap) return { x, y };
  const hit = snapTarget(doc, x, y, 14 / view.zoom, ignoreId);
  return hit ? { x: hit.x, y: hit.y, hit } : { x, y };
}
function drawViewScaleBar(g) {
  const sc = doc.scale; if (!sc) return;
  const kmPerPx = sc.kmPerPx || (sc.widthKm ? sc.widthKm / doc.width : null);
  if (!kmPerPx) return;
  g.save();
  g.strokeStyle = styleOf(doc.style).label.color; g.fillStyle = g.strokeStyle; g.lineWidth = 2;
  const pxLen = 120;
  const km = pxLen * kmPerPx;
  g.beginPath(); const x = 28, y = doc.height - 28; g.moveTo(x, y); g.lineTo(x + pxLen, y); g.stroke();
  g.font = '16px "EB Garamond", serif'; g.fillText(formatDistance(km, sc.unit), x, y - 8);
  g.restore();
}
function drawDraft(g, px) {
  if (!draft) return;
  g.save(); g.strokeStyle = '#e2c487'; g.fillStyle = '#e2c487'; g.lineWidth = 2 * px;
  const nodes = draft.nodes || [];
  if (draft.free && draft.free.length) { g.beginPath(); draft.free.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke(); }
  else if (nodes.length) {
    const samples = samplePath(nodes, false, 6);
    g.beginPath(); samples.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
    for (const n of nodes) { g.beginPath(); g.arc(n.x, n.y, 4 * px, 0, 7); g.fill(); }
  }
  g.restore();
}
function drawPathHandles(g, it, px) {
  g.save();
  g.strokeStyle = '#7fd3d8'; g.lineWidth = 1.5 * px;
  const samples = samplePath(it.nodes, it.closed, 6);
  g.beginPath(); samples.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
  for (const m of pathMidpoints(it)) { g.fillStyle = '#d7f4f5'; g.beginPath(); g.arc(m.x, m.y, 3.5 * px, 0, 7); g.fill(); }
  it.nodes.forEach((n, i) => {
    g.fillStyle = i === nodeSel ? '#e2c487' : '#fff'; g.strokeStyle = '#2a7d83';
    g.beginPath(); g.arc(n.x, n.y, 5.5 * px, 0, 7); g.fill(); g.stroke();
  });
  if (it.nodes.length > 1) {
    for (const end of extendHandles(it)) {
      g.fillStyle = '#6b5124'; g.beginPath(); g.arc(end.x, end.y, 8 * px, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.font = `${12 * px}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('+', end.x, end.y);
    }
  }
  g.restore();
}
function drawRuler(g, px) {
  g.save(); g.strokeStyle = '#e2c487'; g.fillStyle = '#e2c487'; g.lineWidth = 2 * px;
  g.beginPath(); rulerPts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
  let km = 0;
  for (let i = 1; i < rulerPts.length; i++) km += segKm(rulerPts[i - 1], rulerPts[i]);
  const last = rulerPts[rulerPts.length - 1];
  g.font = `${14 * px}px "EB Garamond", serif`; g.fillText(formatDistance(km, doc.scale?.unit || 'km'), last.x + 8 * px, last.y - 8 * px);
  g.restore();
}
function kmPerPx() {
  const sc = doc.scale || defaultScale();
  return sc.kmPerPx || (sc.widthKm ? sc.widthKm / doc.width : 1);
}
function segKm(a, b) { return Math.hypot(b.x - a.x, b.y - a.y) * kmPerPx(); }
function deleteSelected() { const it = sel && findItem(sel.itemId); if (!it) return; const l = findItemLayer(it.id); if (l.locked) return; l.items = l.items.filter(i => i !== it); sel = null; markDirty(l); renderProps(); pushHistory(); }
function duplicateSelected() { const it = sel && findItem(sel.itemId); if (!it) return; const l = findItemLayer(it.id); const c = JSON.parse(JSON.stringify(it)); c.id = uid(); c.x += 20 * unit(); c.y += 20 * unit(); l.items.push(c); select(l, c); markDirty(l); pushHistory(); }

// ---------------- pointer input ----------------
let spaceDown = false;
const pointers = new Map();
view$.addEventListener('pointerdown', onDown);
view$.addEventListener('pointermove', onMove);
view$.addEventListener('pointerup', onUp);
view$.addEventListener('pointercancel', onUp);
view$.addEventListener('pointerleave', () => { hover = null; requestDraw(); });
view$.addEventListener('wheel', (e) => {
  e.preventDefault(); const r = view$.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top;
  if (e.ctrlKey && e.shiftKey) { e.stopPropagation(); stepUiFromWheel(e); return; }
  if (e.ctrlKey || !e.shiftKey) { const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)); zoomAt(sx, sy, f); }
  else { view.ox -= e.deltaX || e.deltaY; requestDraw(); }
}, { passive: false });
window.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  if (e.target === view$ || e.target === $('#stage')) return; // the canvas handler zooms the map, or scales the UI with Ctrl+Shift
  e.preventDefault();
  stepUiFromWheel(e);
}, { passive: false });
view$.addEventListener('contextmenu', e => e.preventDefault());
view$.addEventListener('dblclick', (e) => {
  const [sx, sy] = evPos(e); const [x, y] = toDoc(sx, sy);
  if (draft) { commitDraft(); return; }
  const it = sel && findItem(sel.itemId);
  if (it && it.type === 'path') {
    for (let i = 0; i < it.nodes.length; i++) if (Math.hypot(it.nodes[i].x - x, it.nodes[i].y - y) < 12 / view.zoom) {
      it.nodes[i].corner = !it.nodes[i].corner; markDirty(findItemLayer(it.id)); touchLand(); pushHistory(); requestDraw(); return;
    }
  }
});
function zoomAt(sx, sy, f) { const [x, y] = toDoc(sx, sy); view.zoom = clamp(view.zoom * f, 0.02, 8); view.ox = sx - x * view.zoom; view.oy = sy - y * view.zoom; requestDraw(); }
function evPos(e) { const r = view$.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

function onDown(e) {
  capturePointer(e.pointerId, e.pointerType); pointers.set(e.pointerId, evPos(e));
  const [sx, sy] = evPos(e); const [x, y] = toDoc(sx, sy);
  if (pointers.size === 2) { const ps = [...pointers.values()]; live = { kind: 'pinch', d0: Math.hypot(ps[0][0] - ps[1][0], ps[0][1] - ps[1][1]), z0: view.zoom, c0: [(ps[0][0] + ps[1][0]) / 2, (ps[0][1] + ps[1][1]) / 2], o0: [view.ox, view.oy] }; return; }
  if (e.button === 1 || e.button === 2 || spaceDown || tool === 'hand') { live = { kind: 'pan', sx, sy, ox: view.ox, oy: view.oy }; return; }
  if (e.button !== 0) return;
  if (calibPick) {
    const hit = hitTest(x, y);
    const name = hit && (hit.item.name || hit.item.text) || '';
    if (calibPick === 'A') doc.scale.placeA = { x, y, name, id: hit && hit.item.id };
    else doc.scale.placeB = { x, y, name, id: hit && hit.item.id };
    calibPick = null; buildMapPop(); pushHistory(); toast(t('calib')); return;
  }
  if (tool === 'select') {
    const it = sel && findItem(sel.itemId);
    if (it && (it.type === 'path' || it.type === 'region' || it.type === 'route')) {
      const handle = pathHandleAt(it, x, y);
      if (handle) {
        if (handle.kind === 'node' && e.altKey) { if (it.nodes.length > (it.type === 'region' ? 3 : 2)) { it.nodes.splice(handle.i, 1); markDirty(findItemLayer(it.id)); touchLand(); pushHistory(); renderProps(); } return; }
        live = { kind: 'node', item: it, layerId: findItemLayer(it.id).id, handle, moved: false };
        nodeSel = handle.kind === 'node' ? handle.i : -1; requestDraw(); return;
      }
    }
    const h = it && it.type !== 'path' && it.type !== 'region' && it.type !== 'route' ? handleHit(sx, sy) : null;
    if (h && it) { const b = itemBox(it); live = { kind: h, item: it, layerId: findItemLayer(it.id).id, cx: b.cx, cy: b.cy, sx: x, sy: y, w: it.w, h: it.h, size: it.size, rot: it.rot || 0 }; return; }
    const hit = hitTest(x, y);
    if (hit && (hit.item.type === 'path' || hit.item.type === 'region' || hit.item.type === 'route')) { select(hit.layer, hit.item); if (hit.item.type === 'route') showRoutePanel(hit.item); return; }
    if (hit) { select(hit.layer, hit.item); live = { kind: 'move', item: hit.item, layerId: hit.layer.id, sx: x, sy: y, ix: hit.item.x, iy: hit.item.y, moved: false }; }
    else select(null, null);
    return;
  }
  if (tool === 'route') { onRouteClick(x, y); return; }
  if (tool === 'region' && opts.region.mode === 'bucket') { makeBucketRegion(x, y); return; }
  if (tool === 'region' && opts.region.mode === 'brush') { startRegionBrush(x, y); return; }
  if (tool === 'paths' || tool === 'region') { startDraft(x, y, tool === 'region'); return; }
  if (tool === 'ruler') { addRulerPoint(x, y, e.shiftKey); return; }
  if (tool === 'pin') {
    const layer = doc.layers.find(l => l.role === 'labels') || activeLayer();
    const it = { id: uid(), type: 'pin', x: r1(x), y: r1(y), name: opts.pin.name || t('defText'), wiki: '' };
    layer.items.push(it); select(layer, it); markDirty(layer); pushHistory(); return;
  }
  if (tool === 'terrain') {
    const layer = activeLayer();
    if (!layer.visible || layer.locked) { toast(t(layer.locked ? 'layerLocked' : 'layerHidden').replace('%s', layer.name), 5000); return; }
    const item = { id: uid(), type: 'terrain', biome: opts.terrain.biome, size: opts.terrain.size, pts: [[r1(x), r1(y)]], opacity: 0.55 };
    startLiveCache(layer); live.kind = 'stroke'; live.item = item; liveStrokeRender(); return;
  }
  const channel = tool === 'river' && opts.river.mode === 'channel';
  const layer = channel ? (doc.layers.find(l => l.role === 'land') || activeLayer()) : (tool === 'land' ? landTarget() : activeLayer());
  if (!layer.visible || layer.locked) { toast((layer.locked ? '🔒 ' : '👁 ') + t(layer.locked ? 'layerLocked' : 'layerHidden').replace('%s', layer.name), 5000); return; }
  if (tool === 'text') {
    const hit = hitTest(x, y);
    if (hit && hit.item.type === 'text') { select(hit.layer, hit.item); live = { kind: 'move', item: hit.item, layerId: hit.layer.id, sx: x, sy: y, ix: hit.item.x, iy: hit.item.y }; return; }
    const o = opts.text; const size = o.size * unit() / 1.0;
    const it = { id: uid(), type: 'text', text: t('defText'), x: r1(x), y: r1(y), font: o.font, size: r1(size), color: o.color, halo: o.halo, haloColor: o.haloColor, bold: o.bold, italic: o.italic, curve: o.curve, spacing: o.spacing, rot: 0 };
    layer.items.push(it); select(layer, it); markDirty(layer); pushHistory();
    setTimeout(() => { const ta = $('#propText'); if (ta) { ta.focus(); ta.select(); } }, 30);
    return;
  }
  if (tool === 'stamp') {
    const key = opts.stamp.key; const def = STAMP_MAP[key];
    if (def && def.frame) { placeFrame(key); return; }
    if (opts.stamp.scatter) { startLiveCache(layer); live.kind = 'scatter'; live.acc = 1e9; live.last = [x, y]; live.batch = []; live.rng = mulberry32(Date.now() & 0xffffff); scatterAt(x, y); return; }
    const it = makeStampItem(x, y, key, Math.floor(Math.random() * 1e6)); if (!it) return;
    layer.items.push(it); select(layer, it); markDirty(layer); pushHistory(); return;
  }
  // brush-like tools
  const p = e.pointerType === 'pen' && opts.pen.pressure ? r1(e.pressure || 0.5) : 1;
  let item;
  if (tool === 'land') {
    const mode = e.altKey ? (opts.land.mode === 'add' ? 'erase' : 'add') : opts.land.mode;
    item = { id: uid(), type: 'land', mode, shape: opts.land.shape, size: opts.land.size, rough: opts.land.rough, seed: Math.floor(Math.random() * 1e6), pts: [[r1(x), r1(y)]] };
    if (opts.land.shape === 'lasso') { live = { kind: 'lasso', item, layerId: layer.id }; requestDraw(); return; }
  } else if (channel) {
    item = { id: uid(), type: 'land', mode: 'erase', shape: 'river', size: opts.river.chSize, taper: opts.river.taper, reverse: opts.river.reverse, seed: Math.floor(Math.random() * 1e6), pts: [[r1(x), r1(y)]] };
  } else {
    const o = opts[tool];
    item = { id: uid(), type: 'stroke', tool, size: o.size, opacity: o.opacity, color: o.color, pts: [[r1(x), r1(y), p]] };
    if (tool === 'road') item.roadStyle = o.roadStyle; if (tool === 'river') item.reverse = o.reverse; if (tool === 'water') item.soft = o.soft;
  }
  startLiveCache(layer); live.kind = 'stroke'; live.item = item; liveStrokeRender();
}
function startLiveCache(layer) {
  const c = ensureCache(layer); live = { layerId: layer.id, liveCache: true, base: makeCanvas(c.canvas.width, c.canvas.height) };
  live.base.getContext('2d').drawImage(c.canvas, 0, 0);
}
let liveTmp = null;
function liveStrokeRender() {
  const c = caches.get(live.layerId); const g = c.canvas.getContext('2d'); const ws = workScale();
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, c.canvas.width, c.canvas.height); g.drawImage(live.base, 0, 0);
  const it = live.item;
  if (it.type === 'land' && it.shape === 'river') {
    // quick preview: ink banks, then carve the pale channel
    const L = layerById(live.layerId).land || LAND_DEFAULTS[doc.style];
    g.save(); g.setTransform(ws, 0, 0, ws, 0, 0);
    g.fillStyle = L.coastColor; pathRiver(g, it, 2 * (L.coastWidth || 0));
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; pathRiver(g, it, 0); g.restore();
  } else if (it.type === 'land') {
    const L = layerById(live.layerId).land || LAND_DEFAULTS[doc.style];
    g.save(); g.setTransform(ws, 0, 0, ws, 0, 0); g.lineCap = g.lineJoin = 'round'; g.lineWidth = it.size;
    if (it.mode === 'erase') { g.globalCompositeOperation = 'destination-out'; g.strokeStyle = '#000'; } else { g.strokeStyle = L.color; g.globalAlpha = Math.max(0.6, L.alpha); }
    g.beginPath(); it.pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); if (it.pts.length === 1) g.lineTo(it.pts[0][0] + 0.1, it.pts[0][1]); g.stroke(); g.restore();
  } else {
    if (it.type === 'terrain') {
      g.save(); g.setTransform(ws, 0, 0, ws, 0, 0); g.lineCap = 'round'; g.lineWidth = it.size; g.strokeStyle = '#8aa56a'; g.globalAlpha = 0.55;
      g.beginPath(); it.pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); g.restore();
    } else {
      if (!liveTmp || liveTmp.width !== c.canvas.width || liveTmp.height !== c.canvas.height) liveTmp = makeCanvas(c.canvas.width, c.canvas.height);
      drawStroke(g, it, ws, () => liveTmp);
    }
  }
  requestDraw();
}
function scatterAt(x, y) {
  const o = opts.stamp; const layer = layerById(live.layerId);
  const baseKey = o.key; const def = STAMP_MAP[baseKey];
  const custom = baseKey.startsWith('custom:') ? doc.assets.stamps[baseKey.slice(7)] : null;
  const w = def ? def.w * unit() * o.size : custom ? Math.max(custom.w, custom.h) * 0.35 * o.size : 120 * unit() * o.size;
  const spacing = w * (1.25 - o.density * 0.95);
  const d = Math.hypot(x - live.last[0], y - live.last[1]); live.acc += d; live.last = [x, y];
  if (live.acc < spacing) return; live.acc = 0;
  const rng = live.rng; let key = baseKey;
  if (o.mix && def) { const pool = STAMPS.filter(s => s.cat === def.cat && !s.frame); key = pool[Math.floor(rng() * pool.length)].key; }
  const jx = (rng() - 0.5) * w * o.jitter * 1.4, jy = (rng() - 0.5) * w * o.jitter;
  const it = makeStampItem(x + jx, y + jy, key, Math.floor(rng() * 1e6), 1 + (rng() - 0.5) * o.jitter);
  if (!it) return; if (rng() < 0.3 && def && ['forests', 'hills', 'mountains'].includes(def.cat)) it.flipX = true;
  live.batch.push(it);
  const c = caches.get(live.layerId); const g = c.canvas.getContext('2d'); const ws = workScale();
  g.save(); g.setTransform(ws, 0, 0, ws, 0, 0); drawStamp(g, it, doc.style); g.restore(); requestDraw();
}
function onMove(e) {
  const [sx, sy] = evPos(e); if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [sx, sy]);
  const [x, y] = toDoc(sx, sy); hover = [x, y];
  if (checkLostRelease(e)) { requestDraw(); return; }
  if (!live) { updateRegionTip(x, y); requestDraw(); return; }
  if (live.kind === 'pinch' && pointers.size === 2) { const ps = [...pointers.values()]; const dd = Math.hypot(ps[0][0] - ps[1][0], ps[0][1] - ps[1][1]); const c = [(ps[0][0] + ps[1][0]) / 2, (ps[0][1] + ps[1][1]) / 2]; const z = clamp(live.z0 * dd / live.d0, 0.02, 8); const dx = (live.c0[0] - live.o0[0]) / live.z0, dy = (live.c0[1] - live.o0[1]) / live.z0; view.zoom = z; view.ox = c[0] - dx * z; view.oy = c[1] - dy * z; requestDraw(); return; }
  if (live.kind === 'pan') { view.ox = live.ox + sx - live.sx; view.oy = live.oy + sy - live.sy; requestDraw(); return; }
  if (live.kind === 'move') {
    if (live.item.type === 'path' || live.item.type === 'region') {
      const dx = x - live.sx, dy = y - live.sy;
      live.item.nodes = live.nodes0.map(n => ({ ...n, x: r1(n.x + dx), y: r1(n.y + dy) }));
    } else { live.item.x = r1(live.ix + x - live.sx); live.item.y = r1(live.iy + y - live.sy); }
    live.moved = true; markDirty(layerById(live.layerId)); if (live.item.kind === 'river') touchLand(); return;
  }
  if (live.kind === 'node') {
    const p = snapXY(x, y, live.item.id);
    if (live.handle.kind === 'node') {
      const snapped = live.item.type === 'region' ? snapToNeighbours(doc, p.x, p.y, live.item.id, 16 / view.zoom) : p;
      live.item.nodes[live.handle.i].x = r1(snapped.x); live.item.nodes[live.handle.i].y = r1(snapped.y);
    }
    else if (live.handle.kind === 'extend') {
      if (!live.extended) {
        if (live.handle.end === 0) { live.item.nodes.unshift({ x: r1(p.x), y: r1(p.y) }); live.handle.i = 0; }
        else { live.item.nodes.push({ x: r1(p.x), y: r1(p.y) }); live.handle.i = live.item.nodes.length - 1; }
        live.extended = true;
      } else { const n = live.item.nodes[live.handle.i]; n.x = r1(p.x); n.y = r1(p.y); }
    }
    live.moved = true; markDirty(layerById(live.layerId)); if (live.item.kind === 'river' || live.item.kind === 'stream') touchLand(); return;
  }
  if (live && live.kind === 'regionBrush') {
    live.pts.push({ x, y }); requestDraw(); return;
  }
  if (draft && draft.down) {
    draft.moved = draft.moved || Math.hypot(x - draft.x0, y - draft.y0) * view.zoom > 5;
    if (draft.moved) { draft.free = draft.free || []; draft.free.push({ x, y }); requestDraw(); }
    return;
  }
  updateRegionTip(x, y);
  if (live.kind === 'scale') {
    const f = Math.max(0.02, Math.hypot(x - live.cx, y - live.cy) / Math.max(1e-6, Math.hypot(live.sx - live.cx, live.sy - live.cy)));
    if (live.item.type === 'text') live.item.size = r1(Math.max(2, live.size * f)); else { live.item.w = r1(live.w * f); live.item.h = r1(live.h * f); }
    live.moved = true; markDirty(layerById(live.layerId)); renderPropsValues(); return;
  }
  if (live.kind === 'rotate') {
    let a = live.rot + (Math.atan2(y - live.cy, x - live.cx) - Math.atan2(live.sy - live.cy, live.sx - live.cx)) * 180 / Math.PI;
    if (e.shiftKey) a = Math.round(a / 15) * 15; a = ((a % 360) + 540) % 360 - 180;
    live.item.rot = r1(a); live.moved = true; markDirty(layerById(live.layerId)); renderPropsValues(); return;
  }
  if (live.kind === 'scatter') { scatterAt(x, y); return; }
  if (live.kind === 'stroke' || live.kind === 'lasso') {
    const pts = live.item.pts; const last = pts[pts.length - 1];
    if (Math.hypot(x - last[0], y - last[1]) * view.zoom < 2) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) { const [cx, cy] = toDoc(...evPos(ev)); const p = ev.pointerType === 'pen' && opts.pen.pressure ? r1(ev.pressure || 0.5) : 1; pts.push(live.item.type === 'land' ? [r1(cx), r1(cy)] : [r1(cx), r1(cy), p]); }
    if (live.kind === 'stroke') liveStrokeRender(); else requestDraw();
  }
}
function onUp(e) {
  pointers.delete(e.pointerId);
  finishLive();
}
// ---- robust pointer handling (pen / tablet drivers may drop capture or events) ----
let capturedId = null, lastPointerType = 'mouse';
function capturePointer(id, ptype) {
  lastPointerType = ptype || 'mouse';
  try { view$.setPointerCapture(id); capturedId = id; } catch (err) { capturedId = null; }
}
function endCapture() {
  if (capturedId == null) return;
  try { view$.releasePointerCapture(capturedId); } catch { }
  capturedId = null;
}
function onLostCapture(e) {
  capturedId = null;
  if (!live || live.kind === 'pinch' || live.kind === 'pan') { live = null; pointers.delete(e.pointerId); return; }
  // The stroke continues while the button is held; it is finished on pointerup (window) or when a move shows the button released.
  pointers.delete(e.pointerId);
}
view$.addEventListener('lostpointercapture', onLostCapture);
view$.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); finishLive(); endCapture(); });
window.addEventListener('pointerup', (e) => { if (e.target !== view$) { pointers.delete(e.pointerId); if (live) finishLive(); endCapture(); } });
window.addEventListener('blur', () => { if (live) finishLive(); pointers.clear(); endCapture(); });
// If a stroke is in progress but a move arrives with no button pressed, the release was lost -> finish the stroke.
function checkLostRelease(e) {
  if (live && live.kind !== 'pinch' && e.pointerType !== 'touch' && (e.buttons & 7) === 0 && e.buttons !== undefined) {
    pointers.clear(); finishLive(); endCapture(); return true;
  }
  return false;
}
function finishLive(opts_ = {}) {
  if (swPendingReload && (!live || live.kind === 'stroke' || live.kind === 'lasso' || live.kind === 'scatter')) setTimeout(() => { if (!live) tryUpdateReload(); }, 50);
  if (live && live.kind === 'regionBrush') { finishRegionBrush(); return; }
  if (draft && draft.down) { finishDraftPointer(); return; }
  if (!live) return; const L = live; live = null;
  if (L.kind === 'pinch' || L.kind === 'pan') { requestDraw(); return; }
  const layer = layerById(L.layerId);
  if (L.kind === 'stroke') { const it = L.item; if (it.pts && it.pts.every(p => p.length === 3 && p[2] === 1)) it.pts = it.pts.map(p => [p[0], p[1]]); layer.items.push(it); markDirty(layer); pushHistory(); if (it.type === 'land') warnLandIssues(layer, it); return; }
  if (L.kind === 'lasso') { if (L.item.pts.length > 2) { layer.items.push(L.item); markDirty(layer); pushHistory(); warnLandIssues(layer, L.item); } else toast(t('wLassoShort'), 4000); requestDraw(); return; }
  if (L.kind === 'scatter') { L.batch.sort((a, b) => a.y - b.y); layer.items.push(...L.batch); markDirty(layer); if (L.batch.length) pushHistory(); return; }
  if (L.moved) { markDirty(layer); if (L.item && (L.item.kind === 'river' || L.item.kind === 'stream')) touchLand(); pushHistory(); renderProps(); }
}

function extendHandles(it) {
  const n = it.nodes; if (n.length < 2) return [];
  const out = [];
  const place = (end, prev) => {
    const dx = end.x - prev.x, dy = end.y - prev.y, len = Math.hypot(dx, dy) || 1;
    const off = 18 / view.zoom;
    out.push({ x: end.x + dx / len * off, y: end.y + dy / len * off });
  };
  place(n[0], n[1]); place(n[n.length - 1], n[n.length - 2]);
  return out;
}
function pathHandleAt(it, x, y) {
  const tol = 10 / view.zoom;
  const ext = extendHandles(it);
  if (ext[1] && Math.hypot(ext[1].x - x, ext[1].y - y) <= tol * 1.2) return { kind: 'extend', end: 1 };
  if (ext[0] && Math.hypot(ext[0].x - x, ext[0].y - y) <= tol * 1.2) return { kind: 'extend', end: 0 };
  for (let i = 0; i < it.nodes.length; i++) if (Math.hypot(it.nodes[i].x - x, it.nodes[i].y - y) <= tol) return { kind: 'node', i };
  for (const m of pathMidpoints(it)) if (Math.hypot(m.x - x, m.y - y) <= tol) {
    it.nodes.splice(m.after + 1, 0, { x: m.x, y: m.y });
    markDirty(findItemLayer(it.id));
    return { kind: 'node', i: m.after + 1 };
  }
  return null;
}
function startDraft(x, y, region) {
  const p = snapXY(x, y);
  if (!draft) draft = { region, nodes: [], free: null, kind: region ? 'region' : opts.paths.kind };
  draft.down = true; draft.x0 = x; draft.y0 = y; draft.moved = false; draft.free = null;
  draft.pending = { x: r1(p.x), y: r1(p.y), hit: p.hit };
  requestDraw();
}
function finishDraftPointer() {
  if (!draft) return;
  draft.down = false;
  if (draft.moved && draft.free && draft.free.length > 2) {
    const eps = Math.max(3, 8 / Math.max(0.2, view.zoom) * (1.2 - (opts.paths.smooth || 0.6)));
    const nodes = nodesFromFreehand(draft.free.map(p => [p.x, p.y]), eps);
    draft.nodes.push(...nodes);
    draft.free = null;
    commitDraft();
    return;
  }
  if (draft.pending) draft.nodes.push({ x: draft.pending.x, y: draft.pending.y });
  draft.pending = null; draft.free = null; requestDraw();
}
function commitDraft() {
  if (!draft || draft.nodes.length < (draft.region ? 3 : 2)) { draft = null; requestDraw(); return; }
  const layer = draft.region ? (doc.layers.find(l => l.role === 'objects') || activeLayer()) : pathsLayer();
  let item;
  if (draft.region) {
    item = { id: uid(), type: 'region', nodes: draft.nodes, name: opts.region.name || '', clipToCoast: !!opts.region.clipToCoast, opacity: 1, closed: true, ...regionDefaults(allRegions(doc).length), color: opts.region.color || nextRegionColor(doc), fillOpacity: opts.region.fillOpacity, border: opts.region.border, borderWidth: opts.region.borderWidth, hatch: !!opts.region.hatch };
    snapRegionNodes(doc, item, 18 / view.zoom);
  }
  else {
    const kind = opts.paths.kind;
    item = { id: uid(), type: 'path', kind, nodes: draft.nodes, closed: false, width: kind === 'river' ? Math.max(opts.paths.width, opts.river.chSize || 28) : opts.paths.width, name: '', label: false, carve: kind === 'river', opacity: 1, seed: Math.floor(Math.random() * 1e6), bridges: true };
    const end = item.nodes[item.nodes.length - 1];
    const hit = snapTarget(doc, end.x, end.y, 16 / view.zoom, null);
    if (hit && hit.river && kind === 'river') { end.x = hit.x; end.y = hit.y; item.joinWidth = hit.width; }
  }
  if (item.type === 'region') layer.items.unshift(item); else layer.items.push(item);
  draft = null; select(layer, item); markDirty(layer); if (item.kind === 'river') touchLand(); pushHistory();
}
function addRegionItem(nodes, name) {
  if (!nodes || nodes.length < 3) { toast(t('regionEmpty'), 3000); return; }
  const layer = doc.layers.find(l => l.role === 'objects') || activeLayer();
  const item = { id: uid(), type: 'region', nodes, name: name || opts.region.name || '', clipToCoast: !!opts.region.clipToCoast, opacity: 1, closed: true, ...regionDefaults(allRegions(doc).length), color: opts.region.color || nextRegionColor(doc), fillOpacity: opts.region.fillOpacity, border: opts.region.border, borderWidth: opts.region.borderWidth, hatch: !!opts.region.hatch };
  snapRegionNodes(doc, item, 16 / view.zoom);
  layer.items.unshift(item); select(layer, item); markDirty(layer); pushHistory();
}
function makeBucketRegion(x, y) {
  addRegionItem(bucketRegion(doc, x, y, !!opts.region.clipToCoast));
}
function startRegionBrush(x, y) {
  live = { kind: 'regionBrush', pts: [{ x, y }] };
}
function finishRegionBrush() {
  const pts = live.pts; live = null;
  addRegionItem(brushRegion(doc, pts, opts.region.brush || 70, !!opts.region.clipToCoast));
}
let routeStart = null;
function onRouteClick(x, y) {
  const hit = hitTest(x, y);
  const place = hit && (hit.item.type === 'stamp' || hit.item.type === 'pin' || hit.item.type === 'text') ? { x: hit.item.x, y: hit.item.y, name: hit.item.name || hit.item.text || '' } : { x, y, name: '' };
  if (!routeStart) { routeStart = place; toast(t('routePickEnd'), 2500); requestDraw(); return; }
  const nodes = buildRouteNodes(doc, routeStart, place);
  const layer = pathsLayer();
  const item = { id: uid(), type: 'route', nodes, name: opts.route.name || ((routeStart.name && place.name) ? routeStart.name + ' — ' + place.name : t('routeDefault')), mode: opts.route.mode || 'horse', color: null, width: 2.6 };
  layer.items.push(item); routeStart = null; select(layer, item); markDirty(layer); pushHistory(); showRoutePanel(item);
}
function showRoutePanel(it) {
  const box = $('#routePop'); if (!box) return;
  box.hidden = false; box.innerHTML = '';
  doc.travel = doc.travel || { foot: 30, horse: 50, fast: 80, cart: 25, hours: 8 };
  const km = routeLengthPx(it.nodes || []) * kmPerPx();
  const mode = it.mode || 'horse';
  const speed = doc.travel[mode] || 50;
  const time = travelTime(km, speed * (doc.travel.tempo || 1), doc.travel.hours || 8);
  const h = document.createElement('h3'); h.textContent = t('routePanel'); box.appendChild(h);
  const name = document.createElement('input'); name.type = 'text'; name.value = it.name || ''; name.onkeydown = e => e.stopPropagation();
  name.onchange = () => { it.name = name.value; markDirty(findItemLayer(it.id)); pushHistory(); };
  box.appendChild(name);
  const dist = document.createElement('p'); dist.textContent = formatDistance(km, 'saeth'); box.appendChild(dist);
  const modes = document.createElement('div'); modes.className = 'aspects';
  for (const [k, key] of [['foot', 'modeFoot'], ['horse', 'modeHorse'], ['fast', 'modeFast'], ['cart', 'modeCart']]) {
    const b = document.createElement('button'); b.textContent = t(key); b.classList.toggle('on', mode === k);
    b.onclick = () => { it.mode = k; opts.route.mode = k; pushHistory(); showRoutePanel(it); };
    modes.appendChild(b);
  }
  box.appendChild(modes);
  const sp = document.createElement('label'); sp.textContent = t('speedDay');
  const inp = document.createElement('input'); inp.type = 'number'; inp.value = speed;
  inp.onchange = () => { doc.travel[mode] = +inp.value || speed; pushHistory(); showRoutePanel(it); };
  sp.appendChild(inp); box.appendChild(sp);
  const tm = document.createElement('p'); tm.textContent = t('travelTime') + ': ' + time.days + ' ' + t('daysShort') + ' ' + time.hours + ' ' + t('hoursShort'); box.appendChild(tm);
  const hide = document.createElement('button'); hide.textContent = doc.showRoutes === false ? t('showRoutes') : t('hideRoutes');
  hide.onclick = () => { doc.showRoutes = doc.showRoutes === false; markAllDirty(); pushHistory(); showRoutePanel(it); };
  box.appendChild(hide);
}
function updateRegionTip(x, y) {
  const tip = $('#regionTip'); if (!tip) return;
  if (doc.showRegions === false) { tip.hidden = true; return; }
  const region = hitRegion(doc, x, y);
  if (!region || (!region.name && !region.note)) { tip.hidden = true; return; }
  tip.hidden = false;
  tip.textContent = region.name + (region.note ? ' — ' + region.note : '');
  const [sx, sy] = toScreen(x, y);
  const r = view$.getBoundingClientRect();
  placeFixed(tip, r.left + sx + 14, r.top + sy + 14);
}
function cancelDraft() { draft = null; requestDraw(); }
function addRulerPoint(x, y, along) {
  if (along) {
    let best = null;
    for (const l of doc.layers) for (const it of l.items) if (it.type === 'path' && (it.kind === 'road' || it.kind === 'trail')) {
      const n = nearestOnPath(it, x, y); if (n && (!best || n.d < best.d)) best = { ...n, item: it };
    }
    if (best) { rulerPts.push({ x: best.x, y: best.y, road: best.item.id, t: best.t }); requestDraw(); showRulerStatus(); return; }
  }
  rulerPts.push({ x, y }); requestDraw(); showRulerStatus();
}
function showRulerStatus() {
  let km = 0;
  for (let i = 1; i < rulerPts.length; i++) {
    const a = rulerPts[i - 1], b = rulerPts[i];
    if (a.road && a.road === b.road) {
      const it = findItem(a.road); const samples = samplePath(it.nodes, false, 6);
      km += Math.abs(pathLength(samples) * (b.t - a.t)) * kmPerPx();
    } else km += segKm(a, b);
  }
  const days = doc.travel ? km / Math.max(1, (doc.travel[doc.travel.mode] || 30) * (doc.travel.tempo || 1)) : 0;
  status(formatDistance(km, doc.scale?.unit || 'km') + ' · ' + t('journey') + ': ' + (Math.round(days * 10) / 10));
}
function placeFrame(key) {
  let layer = activeLayer();
  const fl = doc.layers.find(l => l.role === 'frame' && !l.locked);
  if (fl && layer.role !== 'frame') { layer = fl; doc.activeLayer = fl.id; }
  const it = makeStampItem(0, 0, key, 11); layer.items.push(it); select(layer, it); markDirty(layer); pushHistory();
  if (doc.layers.some(l => l.role === 'above')) toast(t('frameHint'), 6000);
}

// ---------------- toolbar & options ----------------
const ICONS = {
  select: '<path d="M5 3l13 8-6 1.2 3.5 6.8-2.2 1.1-3.5-6.8L5 17z"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v8c0 4-3 7-7 7-2.6 0-4.4-1.6-5.6-3.6L2.6 14a1.5 1.5 0 0 1 2.6-1.5L8 15"/>',
  pen: '<path d="M4 20l3.5-1L19 7.5 16.5 5 5 16.5zM14.5 7l2.5 2.5"/>',
  land: '<path d="M5 14c-1-4 3-8 8-7.5s6.5 3.5 5.5 7-5 3-8 4-4.5 0-5.5-3.5z"/><path d="M2.5 15c.3 3 3 6 8 6M21.5 11c.5 3-1 6-4 7.5" stroke-dasharray="2 2"/>',
  water: '<path d="M12 3c3 5 6 8 6 11a6 6 0 0 1-12 0c0-3 3-6 6-11z"/>',
  eraser: '<path d="M4 15.5l8.5-8.5 6 6-6.5 6.5H8zM12 19.5h8"/>',
  river: '<path d="M3 5c5 0 4 5 9 5s5 4 9 9" stroke-width="2.6"/>',
  road: '<path d="M4 20L20 4" stroke-dasharray="3 3" stroke-width="2.4"/>',
  paths: '<path d="M4 18c4-8 6-2 10-8 2-3 4-2 6-6"/><circle cx="4" cy="18" r="1.4"/><circle cx="14" cy="10" r="1.4"/><circle cx="20" cy="4" r="1.4"/>',
  region: '<path d="M5 7l6-3 8 3-1 9-8 3-6-4z"/>',
  terrain: '<path d="M4 16c2-6 4-6 6 0M10 16c2-7 4-7 6 0M15 17c1.5-4 3-4 4.5 0"/>',
  ruler: '<path d="M4 16L16 4l4 4L8 20z"/><path d="M8 12l2 2M11 9l2 2"/>',
  route: '<path d="M5 18c3-8 5-2 8-8 2-4 4-3 6-6" stroke-dasharray="1.5 2.5"/><circle cx="5" cy="18" r="1.5"/><circle cx="19" cy="4" r="1.5"/>',
  pin: '<path d="M12 21s6-6.2 6-10a6 6 0 1 0-12 0c0 3.8 6 10 6 10z"/><circle cx="12" cy="11" r="1.6"/>',
  stamp: '<path d="M2.5 19l6.5-11 4 6.5 2.5-3.5 6 8z"/>',
  text: '<path d="M5 5h14M12 5v14M9 19h6"/>',
  export: '<path d="M12 4v10M8 8l4-4 4 4M5 16v3h14v-3"/>'
};
const TOOLS = ['select', 'hand', '|', 'pen', 'land', 'water', 'eraser', 'terrain', '|', 'paths', 'region', 'route', 'stamp', 'text', 'pin', 'ruler', '|', 'export'];
function buildToolbar() {
  const tb = $('#toolbar'); tb.innerHTML = '';
  for (const k of TOOLS) {
    if (k === '|') { tb.appendChild(document.createElement('hr')); continue; }
    const b = document.createElement('button'); b.dataset.tool = k; b.title = t('t_' + k);
    if (k === 'export') b.classList.add('exportish');
    b.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[k]}</svg>`;
    b.onclick = () => { if (k === 'export') { updateExportInfo(); $('#dlgExport').showModal(); } else setTool(k); };
    tb.appendChild(b);
  }
  markTool();
}
function markTool() { document.querySelectorAll('#toolbar button').forEach(b => b.classList.toggle('on', b.dataset.tool === tool)); view$.style.cursor = tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : 'crosshair'; }
function setTool(k) {
  if (k === 'river') { opts.paths.kind = 'river'; k = 'paths'; }
  if (k === 'road') { opts.paths.kind = 'road'; k = 'paths'; }
  tool = k; if (k !== 'paths' && k !== 'region') draft = null; markTool(); buildOptbar(); requestDraw();
}

function ctlRange(label, obj, key, min, max, step, onChange, fmt) {
  const l = document.createElement('label'); l.innerHTML = `<span>${label}</span>`;
  const i = document.createElement('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = obj[key];
  const v = document.createElement('span'); v.className = 'val'; const f = fmt || (x => (step < 1 ? Math.round(x * 100) + (max <= 1 ? '%' : '') : x));
  v.textContent = f(+obj[key]);
  i.oninput = () => { obj[key] = +i.value; v.textContent = f(+i.value); onChange && onChange(false); };
  i.onchange = () => { onChange && onChange(true); };
  l.append(i, v); return l;
}
function ctlColor(label, obj, key, onChange) { const l = document.createElement('label'); l.innerHTML = `<span>${label}</span>`; const i = document.createElement('input'); i.type = 'color'; i.value = obj[key] || '#000000'; i.oninput = () => { obj[key] = i.value; onChange && onChange(false); }; i.onchange = () => onChange && onChange(true); l.append(i); return l; }
function ctlCheck(label, obj, key, onChange) { const l = document.createElement('label'); const i = document.createElement('input'); i.type = 'checkbox'; i.checked = !!obj[key]; i.onchange = () => { obj[key] = i.checked; onChange && onChange(true); }; l.append(i, document.createTextNode(label)); return l; }
function ctlSelect(label, obj, key, options, onChange) { const l = document.createElement('label'); if (label) l.innerHTML = `<span>${label}</span>`; const s = document.createElement('select'); for (const [v, n] of options) { const o = document.createElement('option'); o.value = v; o.textContent = n; s.appendChild(o); } s.value = obj[key]; s.onchange = () => { obj[key] = s.value; onChange && onChange(true); }; l.append(s); return l; }
function ctlSeg(obj, key, options, onChange) { const d = document.createElement('div'); d.className = 'row tight'; for (const [v, n] of options) { const b = document.createElement('button'); b.textContent = n; b.classList.toggle('on', obj[key] === v); b.onclick = () => { obj[key] = v; d.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); onChange && onChange(true); }; d.appendChild(b); } return d; }
function ctlButton(label, fn, cls) { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; if (cls) b.className = cls; return b; }

function buildOptbar() {
  const ob = $('#optbar'); ob.innerHTML = '';
  const ttl = document.createElement('span'); ttl.className = 'ttl'; ttl.textContent = t('t_' + tool).replace(/\s*\(.*\)$/, ''); ob.appendChild(ttl);
  const o = opts[tool]; const sv = () => saveOpts();
  const maxSize = Math.round(Math.max(doc.width, doc.height) / 8);
  if (tool === 'pen') { ob.append(ctlRange(t('size'), o, 'size', 1, 60, 0.5, sv), ctlRange(t('opacity'), o, 'opacity', 0.05, 1, 0.01, sv), ctlColor(t('color'), o, 'color', sv), ctlCheck(t('pressure'), o, 'pressure', sv)); }
  if (tool === 'water') { ob.append(ctlRange(t('size'), o, 'size', 10, maxSize, 1, sv), ctlRange(t('opacity'), o, 'opacity', 0.05, 1, 0.01, sv), ctlRange(t('soft'), o, 'soft', 0, 0.5, 0.01, sv), ctlColor(t('color'), o, 'color', sv), ctlButton(t('fillLayer'), () => { const l = activeLayer(); if (l.locked) return; l.items.unshift({ id: uid(), type: 'fill', color: o.color, opacity: Math.min(1, o.opacity * 1.6) }); markDirty(l); pushHistory(); })); }
  if (tool === 'eraser') { ob.append(ctlRange(t('size'), o, 'size', 2, maxSize, 1, sv), ctlRange(t('opacity'), o, 'opacity', 0.05, 1, 0.01, sv)); }
  if (tool === 'river') {
    ob.append(ctlSeg(o, 'mode', [['channel', t('r_channel')], ['stream', t('r_stream')]], () => { sv(); buildOptbar(); requestDraw(); }));
    if (o.mode === 'channel') {
      ob.append(ctlRange(t('size'), o, 'chSize', 4, 160, 1, sv), ctlRange(t('taper'), o, 'taper', 0.03, 1, 0.01, sv), ctlCheck(t('reverse'), o, 'reverse', sv));
      const n = document.createElement('span'); n.className = 'note'; n.textContent = t('r_note'); ob.append(n);
    } else ob.append(ctlRange(t('size'), o, 'size', 1, 60, 0.5, sv), ctlRange(t('opacity'), o, 'opacity', 0.05, 1, 0.01, sv), ctlColor(t('color'), o, 'color', sv), ctlCheck(t('reverse'), o, 'reverse', sv));
  }
  if (tool === 'road') { ob.append(ctlRange(t('size'), o, 'size', 1, 30, 0.5, sv), ctlColor(t('color'), o, 'color', sv), ctlSeg(o, 'roadStyle', [['dashed', t('dashed')], ['dotted', t('dotted')], ['double', t('double')], ['solid', t('solid')]], sv)); }
  if (tool === 'land') {
    ob.append(ctlSeg(o, 'mode', [['add', t('add')], ['erase', t('erase')]], sv), ctlSeg(o, 'shape', [['brush', t('brush')], ['lasso', t('lasso')]], () => { sv(); buildOptbar(); }));
    if (o.shape === 'brush') ob.append(ctlRange(t('size'), o, 'size', 4, maxSize, 1, sv)); else ob.append(ctlRange(t('rough'), o, 'rough', 0, 1, 0.01, sv));
    const layer = landTarget();
    const L = layer.land ? layer.land : { ...(LAND_DEFAULTS[doc.style]) };
    const upd = (commit) => { layer.land = L; markDirty(layer); if (commit) pushHistory(); };
    const sep = document.createElement('span'); sep.className = 'ttl'; sep.textContent = '· ' + t('drawsOn') + ' «' + landTarget().name + '»'; ob.append(sep);
    ob.append(ctlColor(t('landColor'), L, 'color', upd), ctlRange(t('landAlpha'), L, 'alpha', 0, 1, 0.01, upd), ctlRange(t('coast'), L, 'coastWidth', 0, 12, 0.2, upd, x => x), ctlColor(t('coastColor'), L, 'coastColor', upd),
      ctlRange(t('rings'), L, 'rings', 0, 10, 1, upd), ctlRange(t('ringGap'), L, 'ringGap', 3, 60, 0.5, upd, x => x), ctlRange(t('ringWidth'), L, 'ringWidth', 0.3, 6, 0.1, upd, x => x), ctlColor(t('ringColor'), L, 'ringColor', upd),
      ctlCheck(t('glow'), L, 'glow', upd), ctlColor('', L, 'glowColor', upd), ctlCheck(t('shade'), L, 'shade', upd), ctlColor('', L, 'shadeColor', upd));
  }
  if (tool === 'stamp') { const n = document.createElement('span'); n.textContent = opts.stamp.key.startsWith('custom:') ? (doc.assets.stamps[opts.stamp.key.slice(7)]?.name || '') : stampName(opts.stamp.key); ob.append(n); buildStampOpts(ob); }
  if (tool === 'text') {
    ob.append(ctlRange(t('size'), o, 'size', 10, 400, 1, sv), ctlColor(t('color'), o, 'color', sv), ctlSelect(t('font'), o, 'font', fontOptions(), sv), ctlCheck(t('halo'), o, 'halo', sv), ctlRange(t('curve'), o, 'curve', -1, 1, 0.01, sv, x => Math.round(x * 100)));
  }
  if (tool === 'select' || tool === 'hand') { const n = document.createElement('span'); n.className = 'note'; n.textContent = t('helpText') + ' ' + t('nodeHint'); n.style.color = 'var(--muted)'; ob.append(n); }
  if (tool === 'paths') {
    ob.append(ctlSelect(t('pathKind'), opts.paths, 'kind', PATH_KINDS.map(k => [k, t('k_' + k)]), () => { sv(); buildOptbar(); }));
    ob.append(ctlRange(t('size'), opts.paths, 'width', 1, 40, 0.5, sv), ctlRange(t('smooth'), opts.paths, 'smooth', 0, 1, 0.05, sv), ctlCheck(t('snap'), opts.paths, 'snap', sv));
    const n = document.createElement('span'); n.className = 'note'; n.textContent = t('pathHint'); ob.append(n);
  }
  if (tool === 'region') {
    ob.append(ctlSeg(opts.region, 'mode', [['contour', t('regionContour')], ['brush', t('regionBrush')], ['bucket', t('regionBucket')]], () => { sv(); buildOptbar(); }));
    ob.append(ctlColor(t('color'), opts.region, 'color', sv), ctlRange(t('fillOpacity'), opts.region, 'fillOpacity', 0.08, 0.7, 0.01, sv));
    ob.append(ctlSelect(t('borderStyle'), opts.region, 'border', [['none', t('borderNone')], ['solid', t('solid')], ['dashed', t('dashed')], ['glow', t('borderGlow')]], sv));
    ob.append(ctlRange(t('borderWidth'), opts.region, 'borderWidth', 0.5, 8, 0.1, sv), ctlCheck(t('hatch'), opts.region, 'hatch', sv), ctlCheck(t('clipCoast'), opts.region, 'clipToCoast', sv));
    if (opts.region.mode === 'brush') ob.append(ctlRange(t('size'), opts.region, 'brush', 12, 240, 1, sv));
    ob.append(ctlCheck(t('showRegions'), doc, 'showRegions', () => { markAllDirty(); pushHistory(); }), ctlCheck(t('showLegend'), doc, 'showLegend', () => { requestDraw(); pushHistory(); }));
    const n = document.createElement('span'); n.className = 'note'; n.textContent = t('regionHint'); ob.append(n);
  }
  if (tool === 'terrain') ob.append(ctlSelect(t('t_terrain'), opts.terrain, 'biome', ['forest','pine','taiga','steppe','savanna','desert','dunes','swamp','marsh','snow','tundra','fields','orchard','heath','meadow','jungle','lava','scrub'].map(b => [b, stampName('biome-' + b)]), sv), ctlRange(t('size'), opts.terrain, 'size', 10, 240, 1, sv));
  if (tool === 'ruler') {
    doc.scale = doc.scale || defaultScale();
    ob.append(ctlSeg(doc.scale, 'unit', [['km', t('unit_km')], ['mi', t('unit_mi')], ['saeth', t('unit_saeth')]], () => { requestDraw(); buildOptbar(); }));
    const n = document.createElement('span'); n.className = 'note'; n.textContent = t('rulerHint'); ob.append(n);
  }
  if (tool === 'route') { const n = document.createElement('span'); n.className = 'note'; n.textContent = t('routeHint'); ob.append(n); }
  if (tool === 'pin') { const n = document.createElement('span'); n.className = 'note'; n.textContent = t('t_pin'); ob.append(n); }
}
function buildStampOpts(target) {
  const o = opts.stamp; const sv = () => { saveOpts(); };
  const box = target || $('#stampOpts');
  if (!target) box.innerHTML = '';
  box.append(ctlRange(t('stampSize'), o, 'size', 0.2, 5, 0.05, sv, x => Math.round(x * 100) + '%'), ctlCheck(t('scatter'), o, 'scatter', sv));
  if (target) box.append(ctlRange(t('density'), o, 'density', 0, 1, 0.01, sv), ctlRange(t('jitter'), o, 'jitter', 0, 1, 0.01, sv), ctlCheck(t('mix'), o, 'mix', sv));
}
function fontOptions() {
  const list = [...BUNDLED_FONTS, ...Object.keys(doc.assets.fonts || {}), 'Georgia', 'Times New Roman', 'serif', 'sans-serif'];
  return [...new Set(list)].map(f => [f, f]);
}

// ---------------- stamp palette ----------------
let curCat = opts.stamp.cat || 'mountains';
let replaceKey = null;
function customIdsFor(cat) {
  return Object.keys(doc.assets.stamps || {}).filter(id => cat === 'custom' || (doc.assets.stamps[id].cat || 'custom') === cat);
}
function addCustomTile(grid, id) {
  const a = doc.assets.stamps[id]; if (!a) return;
  const d = document.createElement('div'); d.className = 'st custom'; d.title = a.name; d.dataset.custom = id;
  const key = 'custom:' + id;
  d.classList.toggle('on', opts.stamp.key === key);
  const img = document.createElement('img'); img.src = a.data; d.appendChild(img);
  const mark = document.createElement('span'); mark.className = 'mine'; mark.textContent = t('ownMark'); d.appendChild(mark);
  const menu = document.createElement('button'); menu.className = 'x'; menu.textContent = '⋯'; menu.title = t('stampMenu');
  menu.onclick = (ev) => { ev.stopPropagation(); openStampMenu(id, menu); };
  d.appendChild(menu);
  d.onclick = () => { opts.stamp.key = key; saveOpts(); setTool('stamp'); buildStampPanel(); };
  d.oncontextmenu = (ev) => { ev.preventDefault(); openStampMenu(id, d); };
  grid.appendChild(d);
}
function addPlusTile(grid) {
  const d = document.createElement('div'); d.className = 'st add'; d.title = t('addOwn');
  d.innerHTML = '<b>+</b><span>' + t('addOwn') + '</span>';
  d.onclick = () => { uploadCat = curCat; $('#fileStamp').click(); };
  grid.appendChild(d);
}
function buildStampPanel() {
  const cats = $('#stampCats'); cats.innerHTML = '';
  for (const c of CATEGORIES) { const b = document.createElement('button'); b.textContent = t('cat_' + c); b.classList.toggle('on', c === curCat); b.onclick = () => { curCat = c; opts.stamp.cat = c; saveOpts(); buildStampPanel(); }; cats.appendChild(b); }
  const grid = $('#stampGrid'); grid.innerHTML = '';
  if (curCat !== 'custom') {
    for (const s of STAMPS.filter(s => s.cat === curCat)) {
      const d = document.createElement('div'); d.className = 'st'; d.title = stampName(s.key); d.dataset.key = s.key;
      d.classList.toggle('on', opts.stamp.key === s.key);
      d.appendChild(stampThumb(s.key, doc.style, 56));
      d.onclick = () => { opts.stamp.key = s.key; saveOpts(); setTool('stamp'); buildStampPanel(); };
      grid.appendChild(d);
    }
  }
  for (const id of customIdsFor(curCat)) addCustomTile(grid, id);
  addPlusTile(grid);
  bindStampDrop(grid);
  buildStampOpts();
}
let uploadCat = 'custom';
function bindStampDrop(grid) {
  grid.ondragover = (e) => { e.preventDefault(); grid.classList.add('drop'); };
  grid.ondragleave = () => grid.classList.remove('drop');
  grid.ondrop = async (e) => {
    e.preventDefault(); grid.classList.remove('drop');
    const files = [...(e.dataTransfer?.files || [])].filter(f => /image\/(png|svg\+xml|webp|jpeg)/.test(f.type) || /\.(png|svg|webp|jpe?g)$/i.test(f.name));
    if (files.length) await addCustomStamps(files, curCat);
  };
}
async function persistStampLibrary() {
  await store.saveStampLibrary(doc.assets.stamps || {});
}
async function mergeStampLibrary() {
  const lib = await store.loadStampLibrary();
  if (!lib) return;
  doc.assets.stamps = doc.assets.stamps || {};
  for (const [id, a] of Object.entries(lib)) if (!doc.assets.stamps[id]) doc.assets.stamps[id] = a;
}
async function addCustomStamps(files, cat = uploadCat || curCat) {
  for (const f of files) {
    const data = await readFileAs(f, 'dataurl');
    const img = new Image(); img.src = data; await img.decode().catch(() => { });
    let w = img.naturalWidth || 300, h = img.naturalHeight || 300;
    const id = uid(); doc.assets.stamps[id] = { name: f.name.replace(/\.[^.]+$/, ''), data, w, h, cat: cat || 'custom' }; imageCache.set(id, img);
    opts.stamp.key = 'custom:' + id;
  }
  if (cat) curCat = cat;
  buildStampPanel(); setTool('stamp'); pushHistory(); persistStampLibrary();
}
function openStampMenu(id, anchor) {
  document.querySelectorAll('.stampMenu').forEach(n => n.remove());
  const menu = document.createElement('div'); menu.className = 'stampMenu';
  const rename = document.createElement('button'); rename.textContent = t('renameStamp');
  rename.onclick = () => { menu.remove(); const name = prompt(t('renameStamp'), doc.assets.stamps[id]?.name || ''); if (name && name.trim()) { doc.assets.stamps[id].name = name.trim(); buildStampPanel(); scheduleAutosave(); persistStampLibrary(); } };
  const del = document.createElement('button'); del.textContent = t('deleteStamp');
  del.onclick = () => { menu.remove(); removeCustomStamp(id); };
  menu.append(rename, del);
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  placeFixed(menu, Math.min(r.left, window.innerWidth - 160 * uiScale), r.bottom + 4);
  setTimeout(() => document.addEventListener('pointerdown', function close(ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('pointerdown', close); } }), 0);
}
function removeCustomStamp(id) {
  if (!confirm(t('confirmDeleteStamp'))) return;
  for (const l of doc.layers) { const n = l.items.length; l.items = l.items.filter(i => i.custom !== id); if (l.items.length !== n) markDirty(l); }
  delete doc.assets.stamps[id]; imageCache.delete(id); buildStampPanel(); pushHistory(); persistStampLibrary();
}
async function loadAssets() {
  const ps = [];
  for (const [id, a] of Object.entries(doc.assets.stamps || {})) { const img = new Image(); img.src = a.data; imageCache.set(id, img); ps.push(img.decode().catch(() => { })); }
  for (const [fam, data] of Object.entries(doc.assets.fonts || {})) ps.push(registerFont(fam, data));
  await Promise.all(ps);
}
async function registerFont(fam, dataUrl) {
  try { const buf = await (await fetch(dataUrl)).arrayBuffer(); const ff = new FontFace(fam, buf); await ff.load(); document.fonts.add(ff); } catch (e) { console.warn('font', fam, e); }
}

// ---------------- layers panel ----------------
function renderLayers() {
  const ul = $('#layerList'); ul.innerHTML = '';
  for (const l of doc.layers) {
    const li = document.createElement('li'); li.classList.toggle('on', l.id === doc.activeLayer);
    const eye = document.createElement('button'); eye.textContent = '👁'; eye.title = t('visible'); eye.classList.toggle('off', !l.visible); eye.onclick = (e) => { e.stopPropagation(); l.visible = !l.visible; renderLayers(); requestDraw(); pushHistory(); };
    const lock = document.createElement('button'); lock.textContent = l.locked ? '🔒' : '🔓'; lock.title = t('lock'); lock.classList.toggle('off', !l.locked); lock.onclick = (e) => { e.stopPropagation(); l.locked = !l.locked; renderLayers(); pushHistory(); };
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = l.name + (l.items.length ? ` · ${l.items.length}` : ''); nm.title = t('rename');
    nm.ondblclick = () => { const inp = document.createElement('input'); inp.type = 'text'; inp.value = l.name; nm.replaceWith(inp); inp.focus(); inp.select(); const done = () => { l.name = inp.value.trim() || l.name; renderLayers(); pushHistory(); if (tool === 'land') buildOptbar(); }; inp.onblur = done; inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); e.stopPropagation(); }; };
    li.append(eye, lock, nm);
    li.onclick = () => { doc.activeLayer = l.id; landLayerChosenByUser = true; renderLayers(); if (tool === 'land' || tool === 'river') buildOptbar(); };
    ul.appendChild(li);
  }
  $('#lyOpacity').value = activeLayer().opacity ?? 1;
}
function moveLayer(dir) { const i = doc.layers.indexOf(activeLayer()); const j = i + dir; if (j < 0 || j >= doc.layers.length) return; const a = doc.layers; [a[i], a[j]] = [a[j], a[i]]; renderLayers(); requestDraw(); pushHistory(); }

// ---------------- properties panel ----------------
function renderProps() {
  const body = $('#propsBody'); body.innerHTML = '';
  const it = sel && findItem(sel.itemId);
  if (!it) { const p = document.createElement('p'); p.className = 'note'; p.textContent = t('noSel'); body.appendChild(p); return; }
  const layer = findItemLayer(it.id);
  const upd = (commit) => { markDirty(layer); if (commit) pushHistory(); };
  const row = (...els) => { const r = document.createElement('div'); r.className = 'row'; r.append(...els); body.appendChild(r); return r; };
  if (it.type === 'text') {
    const ta = document.createElement('textarea'); ta.id = 'propText'; ta.value = it.text; ta.oninput = () => { it.text = ta.value; upd(false); }; ta.onchange = () => upd(true); ta.onkeydown = e => e.stopPropagation(); body.appendChild(ta);
    row(ctlSelect(t('font'), it, 'font', fontOptions().concat(fontOptions().some(f => f[0] === it.font) ? [] : [[it.font, it.font]]), upd));
    const cf = document.createElement('input'); cf.type = 'text'; cf.placeholder = t('customFont'); cf.style.flex = '1'; cf.onkeydown = e => e.stopPropagation(); cf.onchange = () => { if (cf.value.trim()) { it.font = cf.value.trim(); renderProps(); upd(true); } };
    row(cf, ctlButton(t('uploadFont'), () => { $('#fileFont').click(); }));
    row(ctlRange(t('size'), it, 'size', 4, Math.round(Math.min(doc.width, doc.height) / 4), 1, upd), ctlColor(t('color'), it, 'color', upd));
    row(ctlCheck(t('bold'), it, 'bold', upd), ctlCheck(t('italic'), it, 'italic', upd), ctlCheck(t('halo'), it, 'halo', upd), ctlColor('', it, 'haloColor', upd));
    row(ctlRange(t('curve'), it, 'curve', -1, 1, 0.01, upd, x => Math.round(x * 100)), ctlRange(t('spacing'), it, 'spacing', -0.1, 0.6, 0.01, upd, x => Math.round(x * 100)));
  } else if (it.type === 'path') {
    const nm = document.createElement('input'); nm.type = 'text'; nm.value = it.name || ''; nm.placeholder = t('text'); nm.onkeydown = e => e.stopPropagation();
    nm.oninput = () => { it.name = nm.value; upd(false); }; nm.onchange = () => upd(true); body.appendChild(nm);
    row(ctlSelect(t('pathKind'), it, 'kind', PATH_KINDS.map(k => [k, t('k_' + k)]), (c) => { it.carve = it.kind === 'river'; upd(c); touchLand(); }));
    row(ctlRange(t('size'), it, 'width', 1, 60, 0.5, (c) => { upd(c); touchLand(); }));
    row(ctlCheck(t('labelAlong'), it, 'label', upd), ctlCheck(t('carve'), it, 'carve', (c) => { upd(c); touchLand(); }));
    row(ctlButton(t('reverseLine'), () => { it.nodes.reverse(); upd(true); touchLand(); }));
    const hint = document.createElement('p'); hint.className = 'note'; hint.textContent = t('nodeHint'); body.appendChild(hint);
  } else if (it.type === 'region') {
    const nm = document.createElement('input'); nm.type = 'text'; nm.value = it.name || ''; nm.placeholder = t('regionName'); nm.onkeydown = e => e.stopPropagation();
    nm.oninput = () => { it.name = nm.value; upd(false); }; nm.onchange = () => upd(true); body.appendChild(nm);
    row(ctlCheck(t('clipCoast'), it, 'clipToCoast', upd));
    const note = document.createElement('input'); note.type = 'text'; note.value = it.note || ''; note.placeholder = t('regionNote'); note.onkeydown = e => e.stopPropagation();
    note.onchange = () => { it.note = note.value; upd(true); }; body.appendChild(note);
    if (!it.color) it.color = '#c45c4a';
    if (it.fillOpacity == null) it.fillOpacity = 0.26;
    if (!it.border) it.border = 'none';
    row(ctlColor(t('color'), it, 'color', upd), ctlRange(t('fillOpacity'), it, 'fillOpacity', 0.05, 0.8, 0.01, upd));
    row(ctlSelect(t('borderStyle'), it, 'border', [['none', t('borderNone')], ['solid', t('solid')], ['dashed', t('dashed')], ['glow', t('borderGlow')]], upd));
    row(ctlRange(t('borderWidth'), it, 'borderWidth', 0.5, 8, 0.1, upd), ctlCheck(t('hatch'), it, 'hatch', upd), ctlCheck(t('regionLabel'), it, 'label', upd));
  } else if (it.type === 'route') {
    const nm = document.createElement('input'); nm.type = 'text'; nm.value = it.name || ''; nm.onkeydown = e => e.stopPropagation();
    nm.onchange = () => { it.name = nm.value; upd(true); showRoutePanel(it); }; body.appendChild(nm);
    row(ctlButton(t('routePanel'), () => showRoutePanel(it)));
  } else if (it.type === 'pin') {
    const nm = document.createElement('input'); nm.type = 'text'; nm.value = it.name || ''; nm.onkeydown = e => e.stopPropagation();
    nm.oninput = () => { it.name = nm.value; upd(false); }; nm.onchange = () => upd(true); body.appendChild(nm);
    const wiki = document.createElement('input'); wiki.type = 'text'; wiki.value = it.wiki || ''; wiki.placeholder = 'wiki'; wiki.onkeydown = e => e.stopPropagation();
    wiki.onchange = () => { it.wiki = wiki.value; upd(true); }; body.appendChild(wiki);
  } else if (it.type === 'stamp') {
    const nm = document.createElement('b'); nm.textContent = it.custom ? (doc.assets.stamps[it.custom]?.name || '') : stampName(it.key); row(nm);
    const sc = { v: 1 }; const w0 = it.w, h0 = it.h;
    if (!STAMP_MAP[it.key]?.frame) row(ctlRange(t('scale'), sc, 'v', 0.2, 3, 0.01, (c) => { it.w = r1(w0 * sc.v); it.h = r1(h0 * sc.v); upd(c); if (c) renderProps(); }, x => Math.round(x * 100) + '%'));
    row(ctlButton(t('flipH'), () => { it.flipX = !it.flipX; upd(true); }), ctlButton(t('flipV'), () => { it.flipY = !it.flipY; upd(true); }));
    { const ink = { ink: it.ink || PALETTES[doc.style].ink }; row(ctlColor(t('inkColor'), ink, 'ink', (c) => { it.ink = ink.ink; upd(c); }), ctlButton(t('resetInk'), () => { delete it.ink; upd(true); renderProps(); })); }
    if (!it.custom && it.key) row(ctlButton(t('replaceStamp'), () => { replaceKey = it.key; $('#fileStamp').click(); }));
  }
  const rot = row(ctlRange(t('rot'), it, 'rot', -180, 180, 1, upd, x => x + '°'));
  if (it.opacity == null) it.opacity = 1;
  rot.append(ctlRange(t('opacity'), it, 'opacity', 0.05, 1, 0.01, upd));
  // move to layer
  const lsel = document.createElement('select'); for (const l of doc.layers.slice().reverse()) { const o = document.createElement('option'); o.value = l.id; o.textContent = l.name; lsel.appendChild(o); } lsel.value = layer.id;
  lsel.onchange = () => { const to = layerById(lsel.value); if (to.locked) { lsel.value = layer.id; return; } layer.items = layer.items.filter(i => i !== it); to.items.push(it); markDirty(layer); markDirty(to); select(to, it); pushHistory(); };
  const lab = document.createElement('label'); lab.append(t('moveLayer') + ' ', lsel);
  row(lab);
  row(ctlButton(t('back'), () => { const a = layer.items; const i = a.indexOf(it); if (i > 0) { [a[i - 1], a[i]] = [a[i], a[i - 1]]; upd(true); } }), ctlButton(t('front'), () => { const a = layer.items; const i = a.indexOf(it); if (i < a.length - 1) { [a[i + 1], a[i]] = [a[i], a[i + 1]]; upd(true); } }), ctlButton(t('dup'), duplicateSelected), ctlButton(t('del'), deleteSelected));
}
function renderPropsValues() { /* lightweight: re-render props occasionally during drag */ clearTimeout(renderPropsValues._t); renderPropsValues._t = setTimeout(renderProps, 120); }

// ---------------- dialogs ----------------
function info(title, text) { $('#infoTitle').textContent = title; $('#infoText').textContent = text; $('#dlgInfo').showModal(); }
$('#infoOk').onclick = () => $('#dlgInfo').close();
let canvasMode = 'new';
function openCanvasDlg(mode) {
  canvasMode = mode; const d = $('#dlgCanvas');
  $('#cvTitle').textContent = mode === 'new' ? t('newDoc') : t('resize');
  const ps = $('#cvPreset'); ps.innerHTML = ''; for (const [k, n, w, h] of PRESETS) { const o = document.createElement('option'); o.value = k; o.textContent = n || t('custom'); ps.appendChild(o); }
  const w = mode === 'new' ? 3508 : doc.width, h = mode === 'new' ? 2480 : doc.height;
  $('#cvW').value = w; $('#cvH').value = h; $('#cvName').value = mode === 'new' ? t('untitled') : doc.title;
  const m = PRESETS.find(p => p[2] === w && p[3] === h); ps.value = m ? m[0] : 'custom';
  $('#cvStyleRow').style.display = mode === 'new' ? '' : 'none'; $('#cvNote').style.display = mode === 'new' ? 'none' : '';
  const cvs = $('#cvStyle'); cvs.innerHTML = ''; for (const k of STYLE_KEYS) { const o = document.createElement('option'); o.value = k; o.textContent = styleName(k, getLang()); cvs.appendChild(o); }
  cvs.value = doc ? doc.style : 'ink';
  d.showModal();
}
$('#cvPreset').onchange = () => { const p = PRESETS.find(p => p[0] === $('#cvPreset').value); if (p && p[2]) { $('#cvW').value = p[2]; $('#cvH').value = p[3]; } };
$('#cvCancel').onclick = () => $('#dlgCanvas').close();
$('#cvOk').onclick = async () => {
  const w = clamp(Math.round(+$('#cvW').value || 3508), 200, 12000), h = clamp(Math.round(+$('#cvH').value || 2480), 200, 12000);
  $('#dlgCanvas').close();
  if (canvasMode === 'new') { const st = $('#cvStyle').value; setDoc(newDoc(w, h, st, $('#cvName').value.trim() || t('untitled'))); await mergeStampLibrary(); await loadAssets(); applyToolColors(st); fileHandle = null; pushHistory(); buildStampPanel(); }
  else { resizeCanvas(w, h); doc.title = $('#cvName').value.trim() || doc.title; pushHistory(); }
};
function resizeCanvas(w, h) {
  const dx = (w - doc.width) / 2, dy = (h - doc.height) / 2;
  for (const l of doc.layers) for (const it of l.items) {
    if (it.type === 'stamp' && STAMP_MAP[it.key]?.frame) { it.x = w / 2; it.y = h / 2; it.w = w; it.h = h; continue; }
    if (it.x != null) { it.x = r1(it.x + dx); it.y = r1(it.y + dy); }
    if (it.pts) it.pts = it.pts.map(p => { const q = p.slice(); q[0] = r1(p[0] + dx); q[1] = r1(p[1] + dy); return q; });
    if (it.nodes) it.nodes = it.nodes.map(n => ({ ...n, x: r1(n.x + dx), y: r1(n.y + dy) }));
  }
  doc.width = w; doc.height = h; caches.clear(); paperCache = null; fitView(); updateStatusSize(); buildOptbar();
}
// paper
function paperSwatch(k) {
  const c = makeCanvas(220, 120); renderPaper(c.getContext('2d'), 220, 120, { type: k, seed: doc.paper.seed }, 700);
  if (PAPERS[k].none) { const x = c.getContext('2d'); for (let i = 0; i < 22; i++) for (let j = 0; j < 12; j++) { x.fillStyle = (i + j) % 2 ? '#ccc' : '#fff'; x.fillRect(i * 10, j * 10, 10, 10); } }
  return c;
}
function refreshPaperPreview() {
  const host = $('#paperPreview'); if (!host) return;
  host.innerHTML = '';
  const scale = 420 / Math.max(doc.width, doc.height);
  const previewDoc = { ...doc, paper: { ...doc.paper }, scale: { ...(doc.scale || {}), showBar: false } };
  host.appendChild(renderDocument(previewDoc, scale, { hidePins: true }));
}
function openPaperDlg() {
  const g = $('#paperGrid'); g.innerHTML = '';
  for (const k of PAPER_CHOICES) {
    const d = document.createElement('div'); d.className = 'pp'; d.classList.toggle('on', doc.paper.type === k);
    d.append(paperSwatch(k), document.createTextNode(t('paper_' + k)));
    d.onclick = () => { doc.paper.type = k; doc.paper.color = null; paperCache = null; openPaperDlg(); requestDraw(); };
    g.appendChild(d);
  }
  $('#ppColor').value = paperBaseColor(doc.paper);
  refreshPaperPreview();
  if (!$('#dlgPaper').open) $('#dlgPaper').showModal();
}
$('#ppColor').oninput = () => { doc.paper.color = $('#ppColor').value; paperCache = null; requestDraw(); refreshPaperPreview(); };
$('#ppColorReset').onclick = () => { doc.paper.color = null; paperCache = null; openPaperDlg(); requestDraw(); };
$('#ppReseed').onclick = () => { doc.paper.seed = Math.floor(Math.random() * 1e6); paperCache = null; openPaperDlg(); requestDraw(); };
$('#ppOk').onclick = () => { $('#dlgPaper').close(); pushHistory(); };
// export
function fillPrintSelect() {
  const s = $('#exPrint'); if (!s || s.options.length) return;
  for (const [k, n] of PRINTS) { const o = document.createElement('option'); o.value = k; o.textContent = n || t('canvas'); s.appendChild(o); }
}
function exportPixels() {
  const dpi = +$('#exDpi').value; const pr = PRINTS.find(p => p[0] === $('#exPrint').value);
  const bleed = Math.max(0, +$('#exBleed').value || 0);
  if (dpi && pr && pr[2]) {
    const land = doc.width >= doc.height;
    const wmm = (land ? Math.max(pr[2], pr[3]) : Math.min(pr[2], pr[3])) + bleed * 2;
    const hmm = (land ? Math.min(pr[2], pr[3]) : Math.max(pr[2], pr[3])) + bleed * 2;
    return { w: Math.round(wmm / 25.4 * dpi), h: Math.round(hmm / 25.4 * dpi), wmm, hmm, bleed, dpi };
  }
  const s = +$('#exScale').value;
  return { w: Math.round(doc.width * s), h: Math.round(doc.height * s), scale: s, bleed: 0 };
}
function updateExportInfo() {
  fillPrintSelect();
  const px = exportPixels(); const f = $('#exFormat').value;
  $('#exSize').textContent = `${px.w} × ${px.h} px`;
  $('#exQRow').style.display = f === 'png' ? 'none' : ''; $('#exTRow').style.display = f === 'png' ? '' : 'none';
  $('#exQVal').textContent = Math.round(+$('#exQuality').value * 100);
}
['exScale', 'exFormat', 'exQuality', 'exDpi', 'exPrint', 'exBleed'].forEach(id => $('#' + id) && $('#' + id).addEventListener('input', updateExportInfo));
$('#exCancel').onclick = () => $('#dlgExport').close();
$('#exGo').onclick = async () => {
  const f = $('#exFormat').value, q = +$('#exQuality').value, tr = $('#exTransparent').checked && f === 'png';
  const px = exportPixels();
  $('#dlgExport').close(); await exportImage(f, px.scale || (px.w / doc.width), q, tr, px);
};
async function exportImage(format = 'png', scale = 1, quality = 0.92, transparent = false, px = null) {
  const hidePins = $('#exHidePins') ? $('#exHidePins').checked : false;
  const W = px ? px.w : Math.round(doc.width * scale), H = px ? px.h : Math.round(doc.height * scale);
  if (W > 16000 || H > 16000 || W * H > 220e6) { toast(t('tooBig'), 4000); return null; }
  toast(t('exporting'), 60000); await new Promise(r => setTimeout(r, 30));
  await document.fonts.ready;
  const bg = (format === 'jpg' || format === 'pdf') && PAPERS[doc.paper.type]?.none ? '#ffffff' : null;
  const drawScale = W / doc.width;
  let c = renderDocument(doc, drawScale, { transparent, background: bg, hidePins });
  if (c.width !== W || c.height !== H) {
    const out = document.createElement('canvas'); out.width = W; out.height = H; const g = out.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(c, 0, 0, W, H); c = out;
  }
  let blob;
  if (format === 'pdf') {
    const jpg = await canvasJpeg(c, quality);
    const wmm = px && px.wmm ? px.wmm : W / 300 * 25.4;
    const hmm = px && px.hmm ? px.hmm : H / 300 * 25.4;
    blob = jpegPdf(jpg, wmm, hmm);
  } else blob = await new Promise(r => c.toBlob(r, format === 'jpg' ? 'image/jpeg' : 'image/png', quality));
  const ext = format === 'jpg' ? '.jpg' : format === 'pdf' ? '.pdf' : '.png';
  const name = safeName(doc.title) + ext;
  window.__lastExport = { size: blob.size, type: blob.type, w: W, h: H, name };
  downloadBlob(blob, name); toast(t('exported'));
  return blob;
}
const safeName = (s) => (s || 'map').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'map';

// ---------------- file ops ----------------
async function saveProject(as = false) {
  const data = serialize(); const name = safeName(doc.title) + '.fmap.json';
  try {
    if (window.showSaveFilePicker && window.isSecureContext && !window.__noFSA) {
      if (!fileHandle || as) fileHandle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Fantasy map project', accept: { 'application/json': ['.json'] } }] });
      const w = await fileHandle.createWritable(); await w.write(data); await w.close();
    } else downloadBlob(new Blob([data], { type: 'application/json' }), name);
    await store.saveAutosave(data); toast(t('saved'));
  } catch (e) { if (e.name !== 'AbortError') { console.warn(e); downloadBlob(new Blob([data], { type: 'application/json' }), name); } }
}
async function openProjectText(txt) {
  let o; try { o = JSON.parse(txt); } catch { toast(t('badFile'), 3000); return false; }
  if (!o || !Array.isArray(o.layers) || !o.width) { toast(t('badFile'), 3000); return false; }
  migrateDoc(o);
  setDoc(o); await mergeStampLibrary(); await loadAssets(); markAllDirty(); history = []; hIdx = -1; pushHistory(); persistStampLibrary(); buildStampPanel();
  if (o._migratedPaths) toast(t('migrated'), 5000);
  return true;
}
$('#fileOpen').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const txt = await readFileAs(f); if (await openProjectText(txt)) fileHandle = null; e.target.value = ''; };
async function openProject() {
  if (window.showOpenFilePicker && !window.__noFSA) {
    try { const [h] = await window.showOpenFilePicker({ types: [{ description: 'Fantasy map project', accept: { 'application/json': ['.json'] } }] }); const f = await h.getFile(); if (await openProjectText(await f.text())) fileHandle = h; return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  $('#fileOpen').click();
}
$('#fileStamp').onchange = async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  if (replaceKey && files[0]) {
    const f = files[0]; const data = await readFileAs(f, 'dataurl');
    const img = new Image(); img.src = data; await img.decode().catch(() => { });
    const id = uid(); doc.assets.stamps[id] = { name: f.name.replace(/\.[^.]+$/, ''), data, w: img.naturalWidth || 300, h: img.naturalHeight || 300 };
    doc.assets.overrides = doc.assets.overrides || {}; doc.assets.overrides[replaceKey] = id;
    imageCache.set(id, img); replaceKey = null; markAllDirty(); buildStampPanel(); pushHistory(); persistStampLibrary(); return;
  }
  await addCustomStamps(files, uploadCat || curCat);
};
$('#fileFont').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return; const fam = f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
  const data = await readFileAs(f, 'dataurl'); doc.assets.fonts[fam] = data; await registerFont(fam, data);
  const it = sel && findItem(sel.itemId); if (it && it.type === 'text') { it.font = fam; markDirty(findItemLayer(it.id)); pushHistory(); } else opts.text.font = fam;
  renderProps(); buildOptbar(); e.target.value = ''; scheduleAutosave();
};

// ---------------- misc UI ----------------
let toastT = null;
function toast(msg, ms = 2200) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), ms); }
function status(msg) { $('#stMsg').textContent = msg; clearTimeout(status._t); status._t = setTimeout(() => ($('#stMsg').textContent = ''), 2500); }
function updateStatusSize() { $('#stSize').textContent = `${doc.width} × ${doc.height} px`; }
function applyToolColors(style) { const c = THEME_TOOL_COLORS[style] || THEME_TOOL_COLORS.ink; opts.pen.color = c.pen; opts.water.color = c.water; opts.river.color = c.river; opts.road.color = c.road; opts.text.color = c.text; opts.text.haloColor = c.halo; saveOpts(); }
function refreshAll() { renderLayers(); renderProps(); buildStampPanel(); buildOptbar(); updateStatusSize(); requestDraw(); scheduleThumbs(); }
function setDoc(d) { doc = d; sel = null; caches.clear(); paperCache = null; refreshAll(); fitView(); }
function applyLangUI() { applyI18n(); buildToolbar(); refreshAll(); $('#btnLang').textContent = getLang() === 'ru' ? 'RU · en' : 'EN · ru'; }

$('#btnNew').onclick = () => { if (confirm(t('confirmNew'))) openCanvasDlg('new'); };
$('#btnOpen').onclick = openProject;
$('#btnSave').onclick = () => saveProject(false);
$('#btnSaveAs').onclick = () => saveProject(true);
$('#btnExport').onclick = () => { updateExportInfo(); $('#dlgExport').showModal(); };
$('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo;
$('#btnCanvas').onclick = () => openCanvasDlg('resize');
$('#btnPaper').onclick = openPaperDlg;
$('#btnHelp').onclick = () => info(t('help'), t('helpText') + '\n\n' + t('storage'));
$('#btnLang').onclick = () => { setLang(getLang() === 'ru' ? 'en' : 'ru'); applyLangUI(); };
$('#btnStyle').onclick = () => { const p = $('#stylePop'); p.hidden = !p.hidden; if (!p.hidden) buildStylePop(); };
$('#btnMapSettings').onclick = () => { const p = $('#mapPop'); p.hidden = !p.hidden; if (!p.hidden) buildMapPop(); };
function applyStyle(key) {
  doc.style = key;
  applyStylePaper(doc, key);
  for (const l of doc.layers) if (l.role === 'land') delete l.land;
  applyToolColors(doc.style);
  caches.clear(); paperCache = null; refreshAll(); pushHistory();
  toast(t('rasterNote'), 5000);
}
let thumbT = null;
function scheduleThumbs() { clearTimeout(thumbT); thumbT = setTimeout(() => { if (!$('#stylePop').hidden) buildStylePop(); }, 400); }
function buildStylePop() {
  const box = $('#stylePop'); box.innerHTML = '';
  const h = document.createElement('h3'); h.textContent = t('stylePick'); box.appendChild(h);
  const grid = document.createElement('div'); grid.className = 'styleGrid';
  const scale = 180 / Math.max(doc.width, doc.height);
  for (const key of STYLE_KEYS) {
    const card = document.createElement('div'); card.className = 'styleCard'; card.classList.toggle('on', doc.style === key);
    const thumbDoc = { ...doc, scale: { ...(doc.scale || {}), showBar: false }, pinsHidden: true };
    const c = renderDocument(thumbDoc, scale, { style: key, hidePins: true });
    card.appendChild(c);
    const lab = document.createElement('span'); lab.textContent = styleName(key, getLang()); card.appendChild(lab);
    card.onclick = () => { applyStyle(key); buildStylePop(); };
    grid.appendChild(card);
  }
  box.appendChild(grid);
  const note = document.createElement('p'); note.className = 'hintline'; note.textContent = t('rasterNote'); box.appendChild(note);
}
function buildMapPop() {
  const box = $('#mapPop'); box.innerHTML = '';
  doc.scale = doc.scale || defaultScale(); doc.travel = doc.travel || defaultTravel();
  const h = document.createElement('h3'); h.textContent = t('mapSettings'); box.appendChild(h);
  const uiRow = document.createElement('div'); uiRow.className = 'uiScaleRow';
  const uiLab = document.createElement('span'); uiLab.textContent = t('uiScale');
  const uiRange = document.createElement('input'); uiRange.type = 'range'; uiRange.id = 'uiScaleRange'; uiRange.min = 75; uiRange.max = 200; uiRange.step = 5; uiRange.value = String(Math.round(uiScale * 100));
  const uiVal = document.createElement('b'); uiVal.id = 'uiScaleVal'; uiVal.textContent = Math.round(uiScale * 100) + '%';
  const uiReset = document.createElement('button'); uiReset.textContent = t('uiScaleReset');
  uiRange.oninput = () => setUiScale(+uiRange.value / 100, false);
  uiRange.onchange = () => setUiScale(+uiRange.value / 100, true);
  uiReset.onclick = () => setUiScale(1);
  uiRow.append(uiLab, uiRange, uiVal, uiReset); box.appendChild(uiRow);
  const uiHint = document.createElement('p'); uiHint.className = 'hintline'; uiHint.textContent = t('uiScaleHint'); box.appendChild(uiHint);
  const tabs = document.createElement('div'); tabs.className = 'mapTabs';
  for (const [id, key] of [['scale', 'tabScale'], ['path', 'tabPath']]) {
    const b = document.createElement('button'); b.textContent = t(key); b.classList.toggle('on', mapTab === id); b.onclick = () => { mapTab = id; buildMapPop(); }; tabs.appendChild(b);
  }
  box.appendChild(tabs);
  if (mapTab === 'scale') { buildScaleTab(box); buildPaperChoices(box); } else buildPathTab(box);
}
function buildPaperChoices(box) {
  const h = document.createElement('p'); h.className = 'hintline'; h.textContent = t('paperPick'); box.appendChild(h);
  const grid = document.createElement('div'); grid.className = 'paperPick';
  for (const k of PAPER_CHOICES) {
    const b = document.createElement('button'); b.textContent = t('paper_' + k); b.classList.toggle('on', doc.paper.type === k);
    b.onclick = () => { doc.paper.type = k; doc.paper.color = null; paperCache = null; requestDraw(); pushHistory(); buildMapPop(); };
    grid.appendChild(b);
  }
  box.appendChild(grid);
}
function buildScaleTab(box) {
  const sc = doc.scale;
  const kmPer = kmPerPx();
  const w = sc.widthKm || doc.width * kmPer;
  const hgt = w * doc.height / doc.width;
  const size = document.createElement('div'); size.textContent = t('mapSize') + ': ' + formatDistance(w, sc.unit) + ' × ' + formatDistance(hgt, sc.unit); box.appendChild(size);
  const asp = document.createElement('div'); asp.className = 'aspects';
  const aspects = [['3:2', 3 / 2], ['4:3', 4 / 3], ['16:9', 16 / 9], ['1:1', 1], ['2:3', 2 / 3], ['spread', 2], ['free', 0]];
  for (const [id, ratio] of aspects) {
    const b = document.createElement('button'); b.textContent = t('asp_' + id.replace(':', '')); b.classList.toggle('on', sc.aspect === id);
    b.onclick = () => { sc.aspect = id; if (ratio) { const nh = Math.round(doc.width / ratio); resizeCanvas(doc.width, nh); } pushHistory(); buildMapPop(); };
    asp.appendChild(b);
  }
  box.appendChild(asp);
  const units = document.createElement('div'); units.className = 'aspects';
  for (const u of ['km', 'mi', 'saeth', 'league', 'u']) { const b = document.createElement('button'); b.textContent = t('unit_' + u); b.classList.toggle('on', sc.unit === u); b.onclick = () => { sc.unit = u; buildMapPop(); requestDraw(); }; units.appendChild(b); }
  box.appendChild(units);
  const row = document.createElement('label'); row.textContent = t('widthKm');
  const range = document.createElement('input'); range.type = 'range'; range.min = 20; range.max = 8000; range.step = 10; range.value = Math.round(w);
  const num = document.createElement('input'); num.type = 'number'; num.value = Math.round(w);
  const setW = (v) => { sc.widthKm = +v; sc.kmPerPx = sc.widthKm / doc.width; sc.calibrated = false; requestDraw(); };
  range.oninput = () => { num.value = range.value; setW(range.value); };
  num.onchange = () => { range.value = num.value; setW(num.value); buildMapPop(); };
  row.append(range, num); box.appendChild(row);
  const bar = document.createElement('label'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!sc.showBar; cb.onchange = () => { sc.showBar = cb.checked; requestDraw(); pushHistory(); }; bar.append(cb, document.createTextNode(t('showBar'))); box.appendChild(bar);
  const hint = document.createElement('p'); hint.className = 'hintline'; hint.textContent = t('calibHint'); box.appendChild(hint);
  const pa = document.createElement('button'); pa.textContent = t('pickA') + (sc.placeA ? ' ✓' : ''); pa.onclick = () => { calibPick = 'A'; toast(t('pickA')); }; 
  const pb = document.createElement('button'); pb.textContent = t('pickB') + (sc.placeB ? ' ✓' : ''); pb.onclick = () => { calibPick = 'B'; toast(t('pickB')); };
  box.append(pa, pb);
  const dist = document.createElement('input'); dist.type = 'number'; dist.value = sc.distanceKm || 65; dist.onchange = () => { sc.distanceKm = +dist.value || 65; };
  const dl = document.createElement('label'); dl.append(t('distKm'), dist); box.appendChild(dl);
  const go = document.createElement('button'); go.className = 'accent'; go.textContent = t('applyCalib');
  go.onclick = () => {
    if (!sc.placeA || !sc.placeB) { toast(t('calibHint'), 4000); return; }
    const px = Math.hypot(sc.placeB.x - sc.placeA.x, sc.placeB.y - sc.placeA.y) || 1;
    const km = sc.distanceKm || 65;
    sc.kmPerPx = km / px; sc.widthKm = sc.kmPerPx * doc.width; sc.calibrated = true; pushHistory(); buildMapPop(); requestDraw();
  };
  box.appendChild(go);
}
function buildPathTab(box) {
  const tr = doc.travel;
  for (const [k, key] of [['foot', 'travelFoot'], ['horse', 'travelHorse'], ['fast', 'travelFast'], ['cart', 'travelCart'], ['ship', 'travelShip']]) {
    const lab = document.createElement('label'); lab.textContent = t(key);
    const inp = document.createElement('input'); inp.type = 'number'; inp.value = tr[k]; inp.onchange = () => { tr[k] = +inp.value || tr[k]; pushHistory(); };
    lab.appendChild(inp); box.appendChild(lab);
  }
  const tempo = document.createElement('label'); tempo.textContent = t('tempo');
  const ts = document.createElement('input'); ts.type = 'range'; ts.min = 0.75; ts.max = 1.3; ts.step = 0.05; ts.value = tr.tempo || 1; ts.onchange = () => { tr.tempo = +ts.value; };
  tempo.appendChild(ts); box.appendChild(tempo);
}
$('#lyAdd').onclick = () => { const l = makeLayer(`${t('layer')} ${doc.layers.length + 1}`, null); const i = doc.layers.indexOf(activeLayer()); doc.layers.splice(i + 1, 0, l); doc.activeLayer = l.id; renderLayers(); pushHistory(); };
$('#lyDup').onclick = () => { const a = activeLayer(); const l = JSON.parse(JSON.stringify(a)); l.id = uid(); l.name = a.name + ' +'; l.role = null; l.items.forEach(i => (i.id = uid())); doc.layers.splice(doc.layers.indexOf(a) + 1, 0, l); doc.activeLayer = l.id; renderLayers(); requestDraw(); pushHistory(); };
$('#lyDel').onclick = () => { if (doc.layers.length <= 1) return; const a = activeLayer(); if (a.items.length && !confirm(t('delLayer') + ' «' + a.name + '»?')) return; const i = doc.layers.indexOf(a); doc.layers.splice(i, 1); caches.delete(a.id); doc.activeLayer = doc.layers[Math.max(0, i - 1)].id; sel = null; renderLayers(); renderProps(); requestDraw(); pushHistory(); };
$('#lyUp').onclick = () => moveLayer(1); $('#lyDown').onclick = () => moveLayer(-1);
$('#lyOpacity').oninput = () => { activeLayer().opacity = +$('#lyOpacity').value; requestDraw(); };
$('#lyOpacity').onchange = () => pushHistory();

// keyboard
window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && (e.key === '=' || e.key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd')) { e.preventDefault(); bumpUiScale(1); return; }
  if (mod && (e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract')) { e.preventDefault(); bumpUiScale(-1); return; }
  if (mod && (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') && !e.shiftKey) { e.preventDefault(); setUiScale(1); return; }
  const tag = (e.target.tagName || '').toLowerCase(); if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
  const k = e.key.toLowerCase();
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k === 's') { e.preventDefault(); saveProject(e.shiftKey); return; }
  if (mod && k === 'o') { e.preventDefault(); openProject(); return; }
  if (mod && k === 'd') { e.preventDefault(); duplicateSelected(); return; }
  if (mod && k === 'e') { e.preventDefault(); $('#btnExport').click(); return; }
  if (mod) return;
  if (e.code === 'Space') { spaceDown = true; view$.style.cursor = 'grab'; e.preventDefault(); return; }
  if (e.key === 'Enter') { if (draft) { commitDraft(); return; } if (tool === 'ruler') { rulerPts = []; requestDraw(); return; } }
  if (e.key === 'Escape') { if (draft) { cancelDraft(); return; } select(null, null); $('#stylePop').hidden = true; $('#mapPop').hidden = true; return; }
  if (k === 'delete' || k === 'backspace') {
    if (draft && draft.nodes.length) { draft.nodes.pop(); requestDraw(); return; }
    const it = sel && findItem(sel.itemId);
    if (it && it.type === 'path' && nodeSel >= 0 && it.nodes.length > 2) { it.nodes.splice(nodeSel, 1); nodeSel = -1; markDirty(findItemLayer(it.id)); touchLand(); pushHistory(); return; }
    deleteSelected(); return;
  }
  const map = { v: 'select', h: 'hand', p: 'pen', b: 'pen', l: 'land', w: 'water', e: 'eraser', r: 'river', d: 'road', s: 'stamp', t: 'text' };
  if (map[k]) { setTool(map[k]); return; }
  if (k === '[' || k === ']') { const o = opts[tool]; if (o && o.size != null && tool !== 'stamp') { const key = tool === 'river' && o.mode === 'channel' ? 'chSize' : 'size'; o[key] = Math.max(1, Math.round(o[key] * (k === ']' ? 1.2 : 1 / 1.2))); saveOpts(); buildOptbar(); requestDraw(); } return; }
  if (k === '0') { fitView(); return; }
  if (k === '+' || k === '=') { const r = view$.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1.25); }
  if (k === '-') { const r = view$.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 0.8); }
  const it = sel && findItem(sel.itemId);
  if (it && e.key.startsWith('Arrow')) { const st = (e.shiftKey ? 10 : 1) * unit() * 2; if (e.key === 'ArrowLeft') it.x -= st; if (e.key === 'ArrowRight') it.x += st; if (e.key === 'ArrowUp') it.y -= st; if (e.key === 'ArrowDown') it.y += st; markDirty(findItemLayer(it.id)); e.preventDefault(); clearTimeout(window.__nudgeT); window.__nudgeT = setTimeout(pushHistory, 400); }
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; markTool(); } });
window.addEventListener('resize', resizeView);
document.fonts.addEventListener('loadingdone', () => markAllDirty());


// ---------------- reset tool settings (keeps the map) ----------------
$('#btnResetTools').onclick = () => {
  opts = defaultsOpts(); applyToolColors(doc.style);
  localStorage.removeItem('fmap-opts'); saveOpts();
  landLayerChosenByUser = false;
  const land = doc.layers.find(l => l.role === 'land');
  if (land) doc.activeLayer = land.id;
  let changedLayers = false;
  for (const l of doc.layers) { if (!l.visible || l.locked || (l.opacity ?? 1) < 1) changedLayers = true; l.visible = true; l.locked = false; l.opacity = 1; }
  fitView(); refreshAll(); if (changedLayers) pushHistory();
  toast(t('resetDone'), 4000);
};

// ---------------- PWA ----------------
let deferredPrompt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; window.__installable = true; $('#btnInstall').style.display = ''; });
window.addEventListener('appinstalled', () => { deferredPrompt = null; $('#btnInstall').style.display = 'none'; toast(t('installed')); });
$('#btnInstall').onclick = async () => {
  if (deferredPrompt) { deferredPrompt.prompt(); const r = await deferredPrompt.userChoice.catch(() => null); deferredPrompt = null; if (r && r.outcome === 'accepted') $('#btnInstall').style.display = 'none'; }
  else info(t('install'), t('installHelp'));
};
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(watchRegistration).catch(e => console.warn('SW', e));
}

// ---------------- service worker updates ----------------
let updateShown = false;
function showUpdateBar() { if (updateShown) return; updateShown = true; $('#updateBar').hidden = false; }
function watchRegistration(reg) {
  window.__swReg = reg;
  if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar();
  reg.addEventListener('updatefound', () => {
    const nw = reg.installing; if (!nw) return;
    nw.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdateBar(); });
  });
  const check = () => reg.update().catch(() => { });
  setInterval(check, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
let reloadingForUpdate = false; const hadController = 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;
let swPendingReload = false;
function tryUpdateReload() {
  if (reloadingForUpdate) return;
  if (live) { swPendingReload = true; return; } // never interrupt a stroke
  reloadingForUpdate = true;
  let done = false; const go = () => { if (!done) { done = true; location.reload(); } };
  setTimeout(go, 1500); // never hang if storage is slow
  Promise.resolve(store.saveAutosave(serialize())).then(go, go);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('controllerchange', () => {
  if (!hadController) return; // first install on a fresh visit: nothing to update
  tryUpdateReload();
});
$('#btnUpdateReload').onclick = () => {
  const reg = window.__swReg;
  if (reg && reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' }); else location.reload();
};
$('#btnUpdateLater').onclick = () => { $('#updateBar').hidden = true; };

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (params) => { if (params.files && params.files.length) { const h = params.files[0]; const f = await h.getFile(); if (await openProjectText(await f.text())) fileHandle = h; } });
}

// ---------------- boot ----------------
async function boot() {
  setLang(getLang()); applyI18n(); buildToolbar();
  if (standalone()) $('#btnInstall').style.display = 'none';
  await Promise.all(BUNDLED_FONTS.map(f => document.fonts.load(`400 24px "${f}"`).catch(() => { })));
  resizeView();
  let restored = false;
  try {
    const saved = await store.loadAutosave();
    if (saved && !new URLSearchParams(location.search).has('fresh')) restored = await openProjectText(saved);
    if (restored) toast(t('restored'));
  } catch (e) { console.warn(e); }
  if (!restored) { setDoc(newDoc()); await mergeStampLibrary(); await loadAssets(); history = []; hIdx = -1; pushHistory(); buildStampPanel(); }
  applyLangUI(); setTool(tool); fitView();
  new ResizeObserver(resizeView).observe($('#stage'));
}
boot();

// test / automation hook
window.__fmap = {
  get doc() { return doc; }, setTool, select, undo, redo, exportImage, serialize, openProjectText, view, fitView, toDoc, toScreen, applyStyle, commitDraft, showRoutePanel,
  layers: () => doc.layers.map(l => ({ name: l.name, items: l.items.length, visible: l.visible, locked: l.locked })),
  history: () => ({ idx: hIdx, len: history.length }),   get opts() { return opts; }, get uiScale() { return uiScale; }, setUiScale
};
