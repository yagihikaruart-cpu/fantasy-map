// Tiny IndexedDB key/value store for autosave (with localStorage fallback)
const DB = 'fantasy-map-studio', ST = 'kv';
function open() { return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function put(k, v) { const db = await open(); return new Promise((res, rej) => { const tx = db.transaction(ST, 'readwrite'); tx.objectStore(ST).put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }
async function get(k) { const db = await open(); return new Promise((res, rej) => { const tx = db.transaction(ST, 'readonly'); const q = tx.objectStore(ST).get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
let lastRotate = 0;
export async function saveAutosave(json) {
  try {
    // keep one older copy (rotated every 10 minutes) as a safety net
    if (Date.now() - lastRotate > 600000) { const cur = await get('autosave'); if (cur) await put('autosave-prev', cur); lastRotate = Date.now(); }
    await put('autosave', json); await put('autosave-time', Date.now());
  } catch (e) { try { localStorage.setItem('fmap-autosave', json); } catch { } }
}
export async function loadAutosave() {
  try { const v = await get('autosave'); if (v) return v; } catch { }
  return localStorage.getItem('fmap-autosave');
}
export async function loadPrevious() { try { return await get('autosave-prev'); } catch { return null; } }
export async function saveStampLibrary(stamps) {
  try { await put('stamp-library', stamps || {}); } catch { try { localStorage.setItem('fmap-stamps', JSON.stringify(stamps || {})); } catch { } }
}
export async function loadStampLibrary() {
  try { const v = await get('stamp-library'); if (v) return v; } catch { }
  try { return JSON.parse(localStorage.getItem('fmap-stamps') || 'null'); } catch { return null; }
}
