// Travel routes: follow a nearby road when one exists, otherwise a straight editable path.
import { samplePath, nearestOnPath, pathLength } from './paths.js';

export function routeLengthPx(nodes) {
  let L = 0;
  for (let i = 1; i < nodes.length; i++) L += Math.hypot(nodes[i].x - nodes[i - 1].x, nodes[i].y - nodes[i - 1].y);
  return L;
}

function roadsOf(doc) {
  const out = [];
  for (const layer of doc.layers) for (const it of layer.items) if (it.type === 'path' && (it.kind === 'road' || it.kind === 'trail')) out.push(it);
  return out;
}

function sliceRoad(road, t0, t1) {
  const samples = samplePath(road.nodes, false, 5);
  const a = Math.min(t0, t1), b = Math.max(t0, t1);
  const pts = samples.filter(p => p.t >= a && p.t <= b).map(p => ({ x: p.x, y: p.y }));
  if (t0 > t1) pts.reverse();
  return pts;
}

export function buildRouteNodes(doc, start, end) {
  const roads = roadsOf(doc);
  let best = null;
  for (const road of roads) {
    const a = nearestOnPath(road, start.x, start.y);
    const b = nearestOnPath(road, end.x, end.y);
    if (!a || !b) continue;
    const score = a.d + b.d;
    if (a.d < 80 && b.d < 80 && (!best || score < best.score)) best = { road, a, b, score };
  }
  const nodes = [{ x: start.x, y: start.y }];
  if (best) {
    nodes.push({ x: best.a.x, y: best.a.y });
    for (const p of sliceRoad(best.road, best.a.t, best.b.t)) nodes.push(p);
    nodes.push({ x: best.b.x, y: best.b.y });
  } else {
    nodes.push({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });
  }
  nodes.push({ x: end.x, y: end.y });
  // drop near-duplicates
  const clean = [nodes[0]];
  for (let i = 1; i < nodes.length; i++) if (Math.hypot(nodes[i].x - clean[clean.length - 1].x, nodes[i].y - clean[clean.length - 1].y) > 2) clean.push(nodes[i]);
  return clean;
}

export function travelTime(km, kmPerDay, hoursPerDay) {
  const daysFloat = km / Math.max(1, kmPerDay);
  const hoursTotal = daysFloat * Math.max(1, hoursPerDay || 8);
  const days = Math.floor(hoursTotal / Math.max(1, hoursPerDay || 8));
  const hours = Math.round((hoursTotal - days * (hoursPerDay || 8)) * 10) / 10;
  return { days, hours, daysFloat: Math.round(daysFloat * 10) / 10 };
}

export { pathLength };
