// Jungle Front – map generators. Every map is point-symmetric so both players get an identical start.
'use strict';
const D = require('../shared/defs');
const { GRASS, JUNGLE, WATER, ROCK, SAND } = D.T;
const N = D.MAP;

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// ---------- shared building blocks ----------
function canvas(seed, fill = GRASS) {
  const R = rng(seed), t = new Uint8Array(N * N).fill(fill);
  const inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
  const set = (x, y, v) => { x = Math.round(x); y = Math.round(y); if (inside(x, y)) { t[y * N + x] = v; t[(N - 1 - y) * N + (N - 1 - x)] = v; } };
  const get = (x, y) => (inside(x, y) ? t[y * N + x] : ROCK);
  const blob = (cx, cy, r, v) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r * (0.6 + R() * 0.5)) set(cx + x, cy + y, v); };
  const disc = (cx, cy, r, v) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) set(cx + x, cy + y, v); };
  const line = (x0, y0, x1, y1, w, v, wobble = 0) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2); for (let i = 0; i <= n; i++) { const k = i / n, ox = (R() - 0.5) * wobble, oy = (R() - 0.5) * wobble; disc(x0 + (x1 - x0) * k + ox, y0 + (y1 - y0) * k + oy, w, v); } };
  return { R, t, set, get, blob, disc, line };
}
const BASES = [{ x: 7, y: N - 8 }, { x: N - 9, y: 7 }];
function finish(c, opt = {}) {
  const { t, set, R } = c, bases = BASES;
  // clear both bases (radius 8)
  for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) if (x * x + y * y <= 64) set(bases[0].x + 1 + x, bases[0].y + 1 + y, GRASS);
  // oil fields (2x2, mirrored)
  const oil = [];
  const addOil = (x, y) => { oil.push({ x, y }, { x: N - 2 - x, y: N - 2 - y }); for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) set(x + dx, y + dy, GRASS); };
  for (const [x, y] of opt.oil || [[bases[0].x + 5, bases[0].y - 4], [bases[0].x - 4, bases[0].y - 6], [N / 2 - 6, N / 2 + 2]]) addOil(x, y);
  // shores
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t[y * N + x] === GRASS) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N && t[yy * N + xx] === WATER) { t[y * N + x] = SAND; break; } }
  // guarantee vehicle routes: base ↔ base and base ↔ every oil field (sand fords / bridges are carved if needed)
  const carve = (a, b) => { let x = a.x, y = a.y; while (x !== b.x || y !== b.y) { const v = t[y * N + x]; if (v !== GRASS && v !== SAND) { set(x, y, SAND); set(x + 1, y, SAND); } if (Math.abs(b.x - x) > Math.abs(b.y - y)) x += Math.sign(b.x - x); else y += Math.sign(b.y - y); if (R() < 0.25 && y !== b.y) y += Math.sign(b.y - y); } };
  const hub = { x: N / 2, y: N / 2 };
  if (!reachable(t, bases[0], bases[1])) { carve({ x: bases[0].x + 1, y: bases[0].y }, hub); }
  for (const o of oil) if (!reachable(t, bases[0], o) && !reachable(t, bases[1], o)) carve({ x: bases[0].x + 1, y: bases[0].y }, o);
  if (!reachable(t, bases[0], bases[1])) carve(bases[0], bases[1]);
  return { w: N, h: N, tiles: Array.from(t), oil, bases };
}
function reachable(t, a, b) {
  const seen = new Uint8Array(N * N), q = [a.y * N + a.x]; seen[q[0]] = 1;
  while (q.length) { const i = q.pop(), x = i % N, y = (i / N) | 0; if (Math.abs(x - b.x) <= 1 && Math.abs(y - b.y) <= 1) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy, j = yy * N + xx; if (xx < 0 || yy < 0 || xx >= N || yy >= N || seen[j]) continue; const v = t[j]; if (v === GRASS || v === SAND) { seen[j] = 1; q.push(j); } } }
  return false;
}

// ---------- the maps ----------
function valley(seed) {
  const c = canvas(seed), { R, blob } = c;
  for (let i = 0; i < 16; i++) blob((R() * N) | 0, (R() * N / 2 + N / 4) | 0, 2 + ((R() * 4) | 0), JUNGLE);
  for (let i = 0; i < 6; i++) blob((R() * N) | 0, (R() * N) | 0, 1 + ((R() * 2) | 0), ROCK);
  for (let i = 0; i < 3; i++) blob((R() * N) | 0, (R() * N / 2 + 4) | 0, 2 + ((R() * 2) | 0), WATER);
  return finish(c);
}
function river(seed) {
  const c = canvas(seed), { R, blob, line, disc, set } = c;
  // the river runs corner to corner between the two bases
  line(-2, -2, N / 2, N / 2, 2, WATER, 3);
  for (let i = 0; i < 10; i++) { const k = 6 + R() * 16; blob(k + 4 + R() * 4, k - 6 - R() * 3, 2 + ((R() * 2) | 0), JUNGLE); blob(k - 6 - R() * 3, k + 5 + R() * 4, 2 + ((R() * 2) | 0), JUNGLE); }
  for (let i = 0; i < 4; i++) blob((R() * N) | 0, (R() * N) | 0, 1, ROCK);
  // three fords: the centre and one on each side
  for (const k of [N / 2 - 0.5, 12]) for (let d = -2; d <= 2; d++) { disc(k + d, k - d, 1, SAND); }
  return finish(c, { oil: [[BASES[0].x + 5, BASES[0].y - 4], [BASES[0].x - 4, BASES[0].y - 6], [N / 2 + 3, N / 2 + 4]] });
}
function canyon(seed) {
  const c = canvas(seed), { R, blob, line } = c;
  // long rock ridges across the battlefield with gaps that form lanes
  for (const off of [-9, 0, 9]) {
    const a = { x: 6 + off, y: 6 - off }, b = { x: N / 2 + off * 0.2, y: N / 2 - off * 0.2 };
    line(a.x - 2, a.y + 2 + off * 0.3, a.x + (b.x - a.x) * 0.55, a.y + (b.y - a.y) * 0.55, 1, ROCK, 1.5);
  }
  line(N / 2 - 9, N / 2 + 5, N / 2 - 3, N / 2 + 9, 1, ROCK, 1);
  for (let i = 0; i < 12; i++) blob((R() * N) | 0, (R() * N) | 0, 1 + ((R() * 2) | 0), JUNGLE);   // desert scrub
  blob(N / 2 - 2, N / 2 - 2, 2, WATER);                                                              // central oasis
  return finish(c, { oil: [[BASES[0].x + 6, BASES[0].y - 3], [BASES[0].x - 3, BASES[0].y - 7], [N / 2 - 7, N / 2 + 3], [N / 2 - 2, N / 2 + 6]] });
}
function frozen(seed) {
  const c = canvas(seed), { R, blob, disc } = c;
  // frozen lakes along the flanks, pine forests and a rocky central pass
  for (let i = 0; i < 4; i++) blob(4 + ((R() * 14) | 0), 4 + ((R() * 14) | 0), 3 + ((R() * 2) | 0), WATER);
  for (let i = 0; i < 4; i++) blob(N - 6 - ((R() * 12) | 0), 6 + ((R() * 12) | 0), 2 + ((R() * 2) | 0), WATER);
  for (let i = 0; i < 18; i++) blob((R() * N) | 0, (R() * N) | 0, 2 + ((R() * 3) | 0), JUNGLE);
  for (const [x, y] of [[N / 2 - 6, N / 2 - 6], [N / 2 + 2, N / 2 + 2]]) { disc(x, y, 3, ROCK); disc(x + 2, y - 1, 2, ROCK); }
  return finish(c);
}
function islands(seed) {
  const c = canvas(seed, WATER), { R, blob, disc } = c;
  disc(BASES[0].x + 1, BASES[0].y + 1, 10, GRASS);                                                  // home islands
  for (const [x, y, r] of [[N / 2, N / 2, 6], [14, 18, 4], [24, 34, 4], [8, 24, 3]]) { disc(x, y, r, GRASS); blob(x, y, r - 1, GRASS); }
  for (let i = 0; i < 10; i++) { const x = (R() * N) | 0, y = (R() * N) | 0; if (c.get(x, y) === GRASS) blob(x, y, 1 + ((R() * 2) | 0), JUNGLE); }
  // sandbars linking the islands
  c.line(BASES[0].x + 6, BASES[0].y - 6, 14, 18, 1, SAND); c.line(14, 18, N / 2, N / 2, 1, SAND); c.line(BASES[0].x + 8, BASES[0].y - 2, 24, 34, 1, SAND); c.line(24, 34, N / 2, N / 2, 1, SAND);
  return finish(c, { oil: [[BASES[0].x + 5, BASES[0].y - 4], [13, 17], [N / 2 - 1, N / 2 + 2]] });
}

const MAPS = {
  valley:  { name: 'Jungle Valley',  theme: 'jungle', seed: 12345, desc: 'Dense jungle and lakes. The classic.', gen: valley },
  river:   { name: 'River Crossing', theme: 'jungle', seed: 777,   desc: 'A wide river splits the map – hold the three fords.', gen: river },
  canyon:  { name: 'Desert Canyon',  theme: 'desert', seed: 4242,  desc: 'Rock ridges form lanes. Extra oil in the middle.', gen: canyon },
  frozen:  { name: 'Frozen Pass',    theme: 'snow',   seed: 999,   desc: 'Frozen lakes and pine forests around a rocky pass.', gen: frozen },
  islands: { name: 'Archipelago',    theme: 'jungle', seed: 31337, desc: 'Islands linked by narrow sandbars.', gen: islands },
  random:  { name: 'Random',         theme: 'random', seed: 0,     desc: 'A new layout and landscape every match.' },
};
const MAP_IDS = Object.keys(MAPS);

function generate(id, seed) {
  let m = MAPS[id] || MAPS.valley, theme = m.theme, gen = m.gen, useSeed = m.seed;
  if (id === 'random') {
    const R = rng(seed || 1); const pool = ['valley', 'river', 'canyon', 'frozen', 'islands'];
    gen = MAPS[pool[(R() * pool.length) | 0]].gen; theme = ['jungle', 'desert', 'snow'][(R() * 3) | 0]; useSeed = (seed % 1000003) + 17;
  }
  const map = gen(useSeed);
  return { ...map, id: MAPS[id] ? id : 'valley', name: (MAPS[id] || MAPS.valley).name, theme, seed: useSeed };
}
function catalog() {                     // map list + preview tiles for the lobby
  return MAP_IDS.map(id => { const m = MAPS[id]; const p = id === 'random' ? null : generate(id, 0); return { id, name: m.name, desc: m.desc, theme: m.theme, preview: p && { tiles: Buffer.from(p.tiles).toString('base64'), oil: p.oil, bases: p.bases } }; });
}
module.exports = { generate, catalog, MAP_IDS, rng };
