// Open older .fmap.json files. Hand-painted strokes stay as strokes; baked rivers and roads become editable curves.
import { uid } from './utils.js';
import { nodesFromFreehand } from './paths.js';
import { defaultScale, defaultTravel } from './paths.js';
import { regionDefaults } from './regions.js';
import { styleOf } from './styles.js';

function strokeToPath(it, kind) {
  const pts = (it.pts || []).map(p => [p[0], p[1]]);
  const eps = Math.max(2.5, (it.size || 4) * 0.45);
  const nodes = pts.length ? nodesFromFreehand(pts, eps) : [{ x: 0, y: 0 }];
  if (it.reverse && nodes.length > 1) nodes.reverse();
  return {
    id: it.id || uid(),
    type: 'path',
    kind,
    nodes,
    closed: false,
    width: kind === 'river' ? Math.max(6, (it.size || 8) * 1.1) : (it.size || 4),
    sourceWidth: kind === 'river' ? Math.max(1.2, (it.size || 8) * 0.2) : undefined,
    roadStyle: it.roadStyle,
    name: '',
    label: false,
    carve: kind === 'river',
    opacity: it.opacity ?? 1,
    seed: it.seed || 1,
    migratedFrom: it.tool || it.shape || 'stroke'
  };
}

export function migrateDoc(o) {
  o.assets = o.assets || { stamps: {}, fonts: {} };
  o.assets.stamps = o.assets.stamps || {};
  o.assets.fonts = o.assets.fonts || {};
  o.assets.overrides = o.assets.overrides || {};
  o.paper = o.paper || { type: 'parchment', seed: 1 };
  o.style = o.style || 'ink';
  o.scale = o.scale || defaultScale();
  o.travel = o.travel || defaultTravel();
  o.pinsHidden = !!o.pinsHidden;
  if (o.showRegions == null) o.showRegions = true;
  if (o.showLegend == null) o.showLegend = true;
  if (o.showRoutes == null) o.showRoutes = true;
  o.travel = Object.assign(defaultTravel(), o.travel || {});
  if (!o.version || o.version < 2) o.version = 2;

  for (const l of o.layers || []) {
    l.id = l.id || uid();
    l.items = l.items || [];
    if (l.visible == null) l.visible = true;
    const next = [];
    for (const it of l.items) {
      it.id = it.id || uid();
      if (it.type === 'stroke' && it.tool === 'road') { next.push(strokeToPath(it, 'road')); continue; }
      if (it.type === 'stroke' && it.tool === 'river') { next.push(strokeToPath(it, 'stream')); continue; }
      if (it.type === 'land' && it.shape === 'river') { next.push(strokeToPath(it, 'river')); continue; }
      if (it.type === 'region') {
        const d = regionDefaults(0);
        if (!it.color) it.color = d.color;
        if (it.fillOpacity == null) it.fillOpacity = 0.32;
        if (!it.border) it.border = 'solid';
        if (it.borderWidth == null) it.borderWidth = 2;
        if (it.label == null) it.label = true;
      }
      next.push(it);
    }
    l.items = next;
  }
  if (!o.layers.find(l => l.id === o.activeLayer)) o.activeLayer = o.layers[o.layers.length - 1]?.id;
  // Remember that conversion happened so the editor can mention it once.
  o._migratedPaths = (o.layers || []).some(l => l.items.some(it => it.migratedFrom));
  return o;
}

export function applyStylePaper(doc, styleKey) {
  const st = styleOf(styleKey);
  if (st.paper) doc.paper.type = st.paper;
  doc.paper.color = null;
}
