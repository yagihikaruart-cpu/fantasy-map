#!/usr/bin/env python3
"""Regenerates sw.js with the list of files to precache and a content hash as version."""
import hashlib, os
root = os.path.dirname(os.path.abspath(__file__))
files = []
for d in ['', 'css', 'js', 'fonts', 'icons']:
    for f in sorted(os.listdir(os.path.join(root, d) if d else root)):
        p = os.path.join(d, f) if d else f
        full = os.path.join(root, p)
        if os.path.isdir(full): continue
        if d == '' and f not in ('index.html', 'manifest.webmanifest'): continue
        files.append(p)
h = hashlib.sha256()
for p in files: h.update(open(os.path.join(root, p), 'rb').read())
ver = h.hexdigest()[:10]
assets = ',\n  '.join("'./%s'" % p for p in files)
sw = f"""// Service worker: precaches the whole app so it works fully offline.
const VERSION = 'fmap-{ver}';
const ASSETS = [
  './',
  {assets}
];
self.addEventListener('install', (e) => {{
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS.map((u) => new Request(u, {{ cache: 'reload' }})))).then(() => self.skipWaiting()));
}});
self.addEventListener('activate', (e) => {{
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
}});
// Pages of the app are served cache-first from this version's cache, so HTML/JS/CSS always match.
self.addEventListener('fetch', (e) => {{
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then((cache) => cache.match(req, {{ ignoreSearch: true }}).then((hit) => hit || fetch(req).then((res) => {{
      if (res.ok) cache.put(req, res.clone());
      return res;
    }}).catch(() => (req.mode === 'navigate' ? cache.match('./index.html') : undefined))))
  );
}});
self.addEventListener('message', (e) => {{ if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); }});
"""
open(os.path.join(root, 'sw.js'), 'w').write(sw)
print('sw.js version', ver, 'files', len(files))
