// Seeded, point-symmetric map so both players get an identical start.
'use strict';
const D = require('../shared/defs');
const { GRASS, JUNGLE, WATER, ROCK, SAND } = D.T;

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

function generate(seed) {
  const N = D.MAP, R = rng(seed), t = new Uint8Array(N * N);
  const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < N && y < N) { t[y * N + x] = v; t[(N - 1 - y) * N + (N - 1 - x)] = v; } };
  const blob = (cx, cy, r, v) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r * (0.6 + R() * 0.5)) set(cx + x, cy + y, v); };
  for (let i = 0; i < 16; i++) blob((R() * N) | 0, (R() * N / 2 + N / 4) | 0, 2 + ((R() * 4) | 0), JUNGLE);
  for (let i = 0; i < 6; i++) blob((R() * N) | 0, (R() * N) | 0, 1 + ((R() * 2) | 0), ROCK);
  for (let i = 0; i < 3; i++) blob((R() * N) | 0, (R() * N / 2 + 4) | 0, 2 + ((R() * 2) | 0), WATER);
  const bases = [{ x: 7, y: N - 8 }, { x: N - 9, y: 7 }];
  // clear the bases
  for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) if (x * x + y * y <= 64) set(bases[0].x + x, bases[0].y + y, GRASS);
  // oil spots (2x2), mirrored: two per base and two in the middle
  const oil = [];
  const addOil = (x, y) => { oil.push({ x, y }); oil.push({ x: N - 2 - x, y: N - 2 - y }); for (const o of [[x, y], [N - 2 - x, N - 2 - y]]) for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) { const xx = o[0] + dx, yy = o[1] + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N) t[yy * N + xx] = GRASS; } };
  addOil(bases[0].x + 5, bases[0].y - 4); addOil(bases[0].x - 4, bases[0].y - 6);
  addOil(N / 2 - 6, N / 2 + 2);
  // sand shores around water
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t[y * N + x] === GRASS) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N && t[yy * N + xx] === WATER) { t[y * N + x] = SAND; break; } }
  // guarantee a vehicle road between the bases and to every oil spot
  const carve = (a, b) => {
    let x = a.x, y = a.y;
    while (x !== b.x || y !== b.y) {
      if (t[y * N + x] !== GRASS && t[y * N + x] !== SAND) set(x, y, SAND);
      if (Math.abs(b.x - x) > Math.abs(b.y - y)) x += Math.sign(b.x - x); else y += Math.sign(b.y - y);
      if (R() < 0.3 && y !== b.y) y += Math.sign(b.y - y);
    }
  };
  if (!vehicleReachable(t, bases[0], bases[1])) carve({ x: bases[0].x + 1, y: bases[0].y }, { x: N / 2, y: N / 2 });
  for (const o of oil) if (!vehicleReachable(t, bases[0], o) && !vehicleReachable(t, bases[1], o)) carve(bases[0], o);
  return { w: N, h: N, tiles: Array.from(t), oil, bases, seed };
}
function vehicleReachable(t, a, b) {
  const N = D.MAP, seen = new Uint8Array(N * N), q = [a.y * N + a.x]; seen[q[0]] = 1;
  while (q.length) { const i = q.pop(), x = i % N, y = (i / N) | 0; if (Math.abs(x - b.x) <= 1 && Math.abs(y - b.y) <= 1) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy, j = yy * N + xx; if (xx < 0 || yy < 0 || xx >= N || yy >= N || seen[j]) continue; const v = t[j]; if (v === GRASS || v === SAND) { seen[j] = 1; q.push(j); } } }
  return false;
}
module.exports = { generate, rng };
