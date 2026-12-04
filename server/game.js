// Jungle Front – authoritative game simulation (runs on the server, 10 ticks per second).
'use strict';
const D = require('../shared/defs');
const { generate } = require('./map');
const { GRASS, JUNGLE, WATER, ROCK, SAND } = D.T;
const UT = Object.keys(D.UNITS), BT = Object.keys(D.BUILDINGS);
const N = D.MAP, DT = D.TICK / 1000;
const FX = { bullet: 0, rocket: 1, shell: 2, boom: 3, bigboom: 4, upgrade: 5, bomb: 6 };

class Game {
  constructor(seed, names, mapId = 'valley') {
    this.map = generate(mapId, seed);
    this.tick = 0; this.nextId = 1; this.over = null;
    this.units = new Map(); this.buildings = new Map();
    this.players = [0, 1].map(i => ({ i, name: names[i], money: D.START_MONEY, prod: 0, used: 0, income: 0, low: false, vis: new Uint8Array(N * N), seen: new Set(), fx: [], msgs: [], surrendered: false }));
    this.occ = new Int32Array(N * N);                 // building id per tile (0 = free)
    for (const p of this.players) {
      const b = this.map.bases[p.i];
      const hq = this.addBuilding(p.i, 'hq', b.x, b.y, true);
      const dir = p.i === 0 ? 1 : -1;
      this.addUnit(p.i, 'jeep', b.x + 1 + 3 * dir, b.y + 1 - 2 * dir);
      for (let k = 0; k < 3; k++) this.addUnit(p.i, 'rifle', b.x + 1 + 2 * dir + k * 0.7 * dir, b.y + 1 - 3 * dir);
    }
    this.updateEconomy(); this.updateVision();
  }
  // ---------- terrain helpers ----------
  terrain(x, y) { return x < 0 || y < 0 || x >= N || y >= N ? ROCK : this.map.tiles[y * N + x]; }
  blocked(x, y, cls) { const t = this.terrain(x, y); if (t === WATER || t === ROCK) return true; if (cls === 1 && t === JUNGLE) return true; return this.occ[y * N + x] !== 0; }
  isOilTile(x, y) { return this.map.oil.some(o => x >= o.x && x < o.x + 2 && y >= o.y && y < o.y + 2); }

  // ---------- entities ----------
  addUnit(owner, type, x, y) {
    const d = D.UNITS[type], u = { id: this.nextId++, owner, type, d, x, y, hp: d.hp, pass: 0, ang: owner ? Math.PI * 0.75 : -Math.PI * 0.25, tang: 0, cd: 0, order: null, path: null, target: null, guard: { x, y }, stuckT: 0, lastX: x, lastY: y, repaths: 0, flash: 0 };
    u.tang = u.ang; this.units.set(u.id, u); return u;
  }
  addBuilding(owner, type, tx, ty, done) {
    const d = D.BUILDINGS[type], b = { id: this.nextId++, owner, type, d, tx, ty, size: d.size, hp: done ? d.hp : Math.max(1, d.hp * 0.1), progress: done ? 1 : 0, queue: [], qp: 0, cd: 0, tang: 0, lvl: 1, up: -1, spent: d.cost };
    for (let y = ty; y < ty + d.size; y++) for (let x = tx; x < tx + d.size; x++) this.occ[y * N + x] = b.id;
    this.buildings.set(b.id, b);
    // push units out of the footprint
    for (const u of this.units.values()) if (u.x >= tx - 0.2 && u.x <= tx + d.size + 0.2 && u.y >= ty - 0.2 && u.y <= ty + d.size + 0.2) { const p = this.freeSpotNear(tx, ty, d.size, u.d.cls); if (p) { u.x = p.x; u.y = p.y; u.path = null; } }
    return b;
  }
  removeBuilding(b) {
    for (let y = b.ty; y < b.ty + b.size; y++) for (let x = b.tx; x < b.tx + b.size; x++) this.occ[y * N + x] = 0;
    this.buildings.delete(b.id);
  }
  bcenter(b) { return { x: b.tx + b.size / 2, y: b.ty + b.size / 2 }; }
  // distance from point to entity edge
  dist(x, y, e) {
    if (e.size) { const cx = Math.max(e.tx, Math.min(x, e.tx + e.size)), cy = Math.max(e.ty, Math.min(y, e.ty + e.size)); return Math.hypot(x - cx, y - cy); }
    return Math.hypot(x - e.x, y - e.y) - e.d.r;
  }
  entity(id) { return this.units.get(id) || this.buildings.get(id); }
  freeSpotNear(tx, ty, size, cls) {
    for (let r = 1; r < 8; r++) for (let y = ty - r; y < ty + size + r; y++) for (let x = tx - r; x < tx + size + r; x++) {
      if (x > tx - r && x < tx + size + r - 1 && y > ty - r && y < ty + size + r - 1) continue;
      if (!this.blocked(x, y, cls)) return { x: x + 0.5, y: y + 0.5 };
    }
    return null;
  }

  // ---------- pathfinding (A*, 8 directions, no corner cutting) ----------
  findPath(u, gx, gy, reach) {
    if (u.d.cls === 3) { const d = Math.hypot(gx - u.x, gy - u.y); if (d <= reach) return []; const k = (d - Math.max(0, reach)) / d; return [{ x: u.x + (gx - u.x) * k, y: u.y + (gy - u.y) * k }]; }   // aircraft fly straight
    const cls = u.d.cls, sx = Math.floor(u.x), sy = Math.floor(u.y);
    const goal = (x, y) => Math.hypot(x + 0.5 - gx, y + 0.5 - gy) <= reach;
    if (goal(sx, sy)) return [];
    const g = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1), closed = new Uint8Array(N * N);
    const heap = []; const push = (i, f) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    const h = (x, y) => { const dx = Math.abs(x + 0.5 - gx), dy = Math.abs(y + 0.5 - gy); return Math.max(0, Math.max(dx, dy) + 0.414 * Math.min(dx, dy) - reach); };
    const s = sy * N + sx; g[s] = 0; push(s, h(sx, sy));
    let best = s, bestH = h(sx, sy), n = 0, found = -1;
    while (heap.length && n++ < 4000) {
      const [, i] = pop(); if (closed[i]) continue; closed[i] = 1;
      const x = i % N, y = (i / N) | 0;
      if (goal(x, y)) { found = i; break; }
      const hh = h(x, y); if (hh < bestH) { bestH = hh; best = i; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const j = ny * N + nx; if (closed[j] || this.blocked(nx, ny, cls)) continue;
        if (dx && dy && (this.blocked(x + dx, y, cls) || this.blocked(x, y + dy, cls))) continue;
        const cost = g[i] + (dx && dy ? 1.414 : 1) * (this.terrain(nx, ny) === JUNGLE ? 1.4 : 1);
        if (cost < g[j]) { g[j] = cost; from[j] = i; push(j, cost + h(nx, ny)); }
      }
    }
    let end = found >= 0 ? found : best; const path = [];
    while (end !== s && end >= 0) { path.push({ x: end % N + 0.5, y: ((end / N) | 0) + 0.5 }); end = from[end]; }
    path.reverse();
    if (found >= 0 && path.length && reach < 0.8 && !this.blocked(Math.floor(gx), Math.floor(gy), cls)) path[path.length - 1] = { x: gx, y: gy };
    return path;
  }

  // ---------- commands (validated – same API for humans and the bot) ----------
  command(pi, c) {
    if (this.over) return;
    const P = this.players[pi], mine = id => { const u = this.units.get(id); return u && u.owner === pi ? u : null; };
    const ids = Array.isArray(c.ids) ? c.ids.slice(0, 60).map(mine).filter(Boolean) : [];
    switch (c.k) {
      case 'move': {
        const x = +c.x, y = +c.y; if (!(x >= 0 && y >= 0 && x < N && y < N)) return;
        const slots = formation(ids.length);
        ids.forEach((u, k) => { const o = slots[k]; u.order = { k: 'move', x: Math.max(0.5, Math.min(N - 0.5, x + o.x)), y: Math.max(0.5, Math.min(N - 0.5, y + o.y)), atk: !!c.atk }; u.path = null; u.target = null; u.repaths = 0; });
        break;
      }
      case 'attack': { const t = this.entity(c.target); if (!t || t.owner === pi) return; const can = ids.filter(u => this.canHit(u.d, t)); if (!can.length) return P.msgs.push(t.d.cls === 3 ? 'Those units can\'t hit aircraft' : 'Can\'t attack that'); can.forEach(u => { u.order = { k: 'attack', id: t.id }; u.path = null; u.target = t.id; u.repaths = 0; }); break; }
      case 'stop': ids.forEach(u => { u.order = null; u.path = null; u.target = null; u.guard = { x: u.x, y: u.y }; }); break;
      case 'build': {
        const err = this.canPlace(pi, c.type, c.tx | 0, c.ty | 0); if (err) return P.msgs.push(err);
        const d = D.BUILDINGS[c.type]; P.money -= d.cost; this.addBuilding(pi, c.type, c.tx | 0, c.ty | 0, false); this.updateEconomy(); break;
      }
      case 'train': {
        const b = this.buildings.get(c.bid); if (!b || b.owner !== pi || b.progress < 1 || !b.d.trains || !b.d.trains.includes(c.unit)) return;
        const d = D.UNITS[c.unit]; if (b.queue.length >= 5) return P.msgs.push('Queue is full');
        if (P.money < d.cost) return P.msgs.push('Not enough money');
        P.money -= d.cost; b.queue.push(c.unit); break;
      }
      case 'cancel': { const b = this.buildings.get(c.bid); if (!b || b.owner !== pi || !b.queue.length) return; const t = b.queue.pop(); P.money += D.UNITS[t].cost; if (!b.queue.length) b.qp = 0; break; }
      case 'upgrade': {
        const b = this.buildings.get(c.bid); if (!b || b.owner !== pi || b.progress < 1) return;
        if (b.up >= 0) return P.msgs.push('Already upgrading'); if (b.lvl >= D.UPGRADE.max) return P.msgs.push('Maximum level');
        const cost = D.UPGRADE.cost[b.type][b.lvl - 1]; if (P.money < cost) return P.msgs.push('Not enough money');
        P.money -= cost; b.spent += cost; b.up = 0; break;
      }
      case 'sell': { const b = this.buildings.get(c.bid); if (!b || b.owner !== pi || b.type === 'hq') return; P.money += Math.floor(b.spent * 0.5 * b.progress * b.hp / D.stats(b.type, b.lvl).hp); this.removeBuilding(b); this.fx(FX.boom, b.tx + b.size / 2, b.ty + b.size / 2); this.updateEconomy(); break; }
      case 'surrender': P.surrendered = true; break;
    }
  }
  canPlace(pi, type, tx, ty) {
    const d = D.BUILDINGS[type]; if (!d || type === 'hq') return 'Unknown building';
    const P = this.players[pi]; if (P.money < d.cost) return 'Not enough money';
    const mineB = [...this.buildings.values()].filter(b => b.owner === pi);
    if (mineB.filter(b => b.progress < 1).length >= D.MAX_CONSTRUCT) return 'Wait for construction to finish';
    if (d.needs && !mineB.some(b => b.type === d.needs && b.progress >= 1)) return 'Needs ' + D.BUILDINGS[d.needs].name;
    for (let y = ty; y < ty + d.size; y++) for (let x = tx; x < tx + d.size; x++) {
      const t = this.terrain(x, y); if (t !== GRASS && t !== SAND) return 'Can\'t build there';
      if (this.occ[y * N + x]) return 'Space is occupied';
      if (!d.onOil && this.isOilTile(x, y)) return 'Only Oil Pumps go on oil';
      for (const u of this.units.values()) if (u.owner !== pi && Math.floor(u.x) === x && Math.floor(u.y) === y) return 'Enemy in the way';
    }
    if (d.onOil && !this.map.oil.some(o => o.x === tx && o.y === ty)) return 'Oil Pumps must go on an oil field';
    const cx = tx + d.size / 2, cy = ty + d.size / 2;
    if (!mineB.some(b => b.progress >= 1 && Math.hypot(b.tx + b.size / 2 - cx, b.ty + b.size / 2 - cy) <= D.BUILD_RADIUS + (b.type === 'hq' ? 1 + D.stats('hq', b.lvl).radius : 0))) return 'Too far from your base';
    return null;
  }

  // ---------- simulation ----------
  step() {
    if (this.over) return;
    this.tick++;
    for (const p of this.players) p.fx = [];
    if (this.tick % 10 === 0) { this.updateEconomy(); for (const p of this.players) p.money += p.income; }
    this.updateBuildings(); this.updateUnits(); this.separate();
    if (this.tick % 2 === 0) this.updateVision();
    for (const p of this.players) {
      const hq = [...this.buildings.values()].some(b => b.owner === p.i && b.type === 'hq');
      if (!hq || p.surrendered) { this.over = { winner: 1 - p.i, reason: p.surrendered ? 'surrender' : 'hq' }; break; }
    }
  }
  updateEconomy() {
    for (const p of this.players) { p.prod = 0; p.used = 0; p.income = 0; }
    for (const b of this.buildings.values()) {
      const p = this.players[b.owner];
      const st = D.stats(b.type, b.lvl);
      if (st.power > 0) { if (b.progress >= 1) p.prod += st.power; } else if (st.power < 0) p.used -= st.power;
      if (st.income && b.progress >= 1) p.income += st.income;
    }
    for (const p of this.players) p.low = p.used > p.prod;
  }
  updateBuildings() {
    for (const b of this.buildings.values()) {
      const P = this.players[b.owner], speed = P.low ? 0.5 : 1;
      if (b.progress < 1) {
        const inc = DT / b.d.time * speed; b.progress = Math.min(1, b.progress + inc); b.hp = Math.min(b.d.hp, b.hp + b.d.hp * 0.9 * inc);
        if (b.progress >= 1) { this.updateEconomy(); P.msgs.push(b.d.name + ' ready'); }
        continue;
      }
      const st = D.stats(b.type, b.lvl);
      if (b.up >= 0) {                                            // upgrading (the building keeps working meanwhile)
        b.up += DT / D.UPGRADE.time[b.lvl - 1] * speed;
        if (b.up >= 1) { const frac = b.hp / st.hp; b.lvl++; b.up = -1; b.hp = frac * D.stats(b.type, b.lvl).hp; this.updateEconomy(); P.msgs.push(`${b.d.name} upgraded to level ${b.lvl}`); this.fx(5, b.tx + b.size / 2, b.ty + b.size / 2); }
      }
      if (b.queue.length) {
        const ud = D.UNITS[b.queue[0]];
        b.qp = Math.min(1, b.qp + DT / ud.time * speed * st.speed);
        if (b.qp >= 1 && this.countUnits(b.owner) < D.UNIT_CAP) {
          const spot = ud.cls === 3 ? { x: b.tx + b.size / 2, y: b.ty + b.size / 2 } : this.freeSpotNear(b.tx, b.ty, b.size, ud.cls);
          if (spot) {
            const u = this.addUnit(b.owner, b.queue.shift(), spot.x, spot.y); b.qp = 0;
            const toC = Math.atan2(N / 2 - spot.y, N / 2 - spot.x);
            const rx = spot.x + Math.cos(toC) * 2, ry = spot.y + Math.sin(toC) * 2;
            if (b.rally) u.order = { k: 'move', x: b.rally.x, y: b.rally.y, atk: true };
            else if (ud.cls === 3 || !this.blocked(Math.floor(rx), Math.floor(ry), ud.cls)) u.order = { k: 'move', x: rx, y: ry };
          }
        }
      }
      if (b.d.dmg) {                                      // turret
        b.cd -= DT * (P.low ? 0.5 : 1);
        const c = this.bcenter(b); let t = this.entity(b.target);
        if (!t || t.owner === b.owner || this.dist(c.x, c.y, t) > st.range) t = this.nearestEnemy(b.owner, c.x, c.y, st.range, b.d);
        b.target = t ? t.id : null;
        if (t) { const tc = t.size ? this.bcenter(t) : t; b.tang = Math.atan2(tc.y - c.y, tc.x - c.x); if (b.cd <= 0) { b.cd = b.d.cd; this.shoot(b, c, t); } }
      }
    }
  }
  countUnits(pi) { let n = 0; for (const u of this.units.values()) if (u.owner === pi) n++; return n; }
  canHit(wd, t) { return (wd.mult[t.size ? 2 : t.d.cls] || 0) > 0; }
  nearestEnemy(pi, x, y, range, wd) {
    let best = null, bd = range;
    for (const u of this.units.values()) if (u.owner !== pi && (!wd || this.canHit(wd, u))) { const d = this.dist(x, y, u); if (d <= bd) { bd = d; best = u; } }
    if (!best && (!wd || wd.mult[2] > 0)) for (const b of this.buildings.values()) if (b.owner !== pi) { const d = this.dist(x, y, b); if (d <= bd) { bd = d; best = b; } }
    return best;
  }
  splash(owner, x, y, r, dmg, wd) {                            // area damage (bombs) on ground units and buildings
    for (const u of [...this.units.values()]) { if (u.owner === owner || u.d.cls === 3) continue; const d = Math.hypot(u.x - x, u.y - y); if (d <= r) { u.hp -= dmg * wd.mult[u.d.cls] * (1 - 0.5 * d / r); if (u.hp <= 0) this.kill(u); } }
    for (const b of [...this.buildings.values()]) { if (b.owner === owner) continue; const d = this.dist(x, y, b); if (d <= r) { b.hp -= dmg * wd.mult[2] * (1 - 0.4 * d / r); if (b.hp <= 0) this.kill(b); } }
  }
  shoot(src, from, t) {
    const d = src.d, mult = d.mult[t.size ? 2 : t.d.cls], dmg = src.size ? D.stats(src.type, src.lvl).dmg : d.dmg;
    const tc = t.size ? this.bcenter(t) : t;
    this.fx(FX[d.shot], from.x, from.y, tc.x + (Math.random() - 0.5) * 0.3, tc.y + (Math.random() - 0.5) * 0.3);
    t.hp -= dmg * mult * (0.85 + Math.random() * 0.3);
    if (src.flash !== undefined) src.flash = 2;
    if (t.hp <= 0) this.kill(t);
  }
  kill(t) {
    if (t.size) { const c = this.bcenter(t); this.removeBuilding(t); this.fx(FX.bigboom, c.x, c.y); this.updateEconomy(); }
    else { this.units.delete(t.id); this.fx(t.d.cls ? FX.bigboom : FX.boom, t.x, t.y); if (t.d.cls === 3) this.splash(t.owner, t.x, t.y, 0.6, 40, { mult: [1, 0.5, 0.3, 0] }); }
  }
  fx(kind, x1, y1, x2, y2) { const e = [kind, Math.round(x1 * 10), Math.round(y1 * 10), Math.round((x2 ?? x1) * 10), Math.round((y2 ?? y1) * 10)]; for (const p of this.players) p.fx.push(e); }

  updateBomber(u) {
    const o = u.order, sp = u.d.speed * DT; let tp = null, attackMode = false;
    let t = u.target ? this.entity(u.target) : null; if (t && (t.owner === u.owner || !this.canHit(u.d, t))) t = null;
    if (o && o.k === 'attack') { if (!t) { u.order = null; u.target = null; u.guard = { x: u.x, y: u.y }; } else { tp = t.size ? this.bcenter(t) : t; attackMode = true; } }
    else if (o && o.k === 'move') { tp = o; if (Math.hypot(u.x - o.x, u.y - o.y) < 1 && !o.atk) { u.order = null; u.guard = { x: o.x, y: o.y }; } }
    if (!u.order) { const a = (this.tick * 0.03 + u.id) % (Math.PI * 2); tp = { x: u.guard.x + Math.cos(a) * 2.5, y: u.guard.y + Math.sin(a) * 2.5 }; }
    // after dropping, keep flying straight for a moment, then turn back for another pass
    if (u.pass > 0) u.pass--; else if (tp) u.ang = turn(u.ang, Math.atan2(tp.y - u.y, tp.x - u.x), 0.09);
    u.x = Math.max(0.3, Math.min(N - 0.3, u.x + Math.cos(u.ang) * sp)); u.y = Math.max(0.3, Math.min(N - 0.3, u.y + Math.sin(u.ang) * sp));
    if (u.x <= 0.31 || u.y <= 0.31 || u.x >= N - 0.31 || u.y >= N - 0.31) u.pass = 0;
    u.tang = u.ang;
    if (u.cd > 0) return;
    let drop = attackMode && Math.hypot(u.x - tp.x, u.y - tp.y) <= u.d.range + (t && t.size ? 0.8 : 0.2);
    if (!drop && (!o || o.atk)) { const e = this.nearestEnemy(u.owner, u.x, u.y, 0.9, u.d); drop = !!e; }
    if (drop) { u.cd = u.d.cd; u.pass = 14; u.flash = 2; this.fx(FX.bomb, u.x, u.y, u.x + Math.cos(u.ang) * 0.5, u.y + Math.sin(u.ang) * 0.5); this.splash(u.owner, u.x + Math.cos(u.ang) * 0.5, u.y + Math.sin(u.ang) * 0.5, u.d.splash, u.d.dmg, u.d); }
  }
  updateUnits() {
    for (const u of this.units.values()) {
      if (!this.units.has(u.id)) continue;
      u.cd -= DT; if (u.flash > 0) u.flash--;
      if (u.type === 'bomber') { this.updateBomber(u); continue; }
      const o = u.order;
      let t = u.target ? this.entity(u.target) : null;
      if (t && (t.owner === u.owner || !this.canHit(u.d, t))) t = null;
      if (!t && u.target) { u.target = null; if (o && o.k === 'attack') { u.order = null; u.guard = { x: u.x, y: u.y }; } }
      // pick targets automatically when idle or attack-moving
      if (!t && (!o || (o.k === 'move' && o.atk))) {
        const range = o ? u.d.range + 0.5 : u.d.sight * 0.8;
        t = this.nearestEnemy(u.owner, u.x, u.y, range, u.d); if (t) u.target = t.id;
      }
      if (t) {
        const d = this.dist(u.x, u.y, t);
        if (!o && Math.hypot(u.x - u.guard.x, u.y - u.guard.y) > 7) { u.target = null; u.order = { k: 'move', x: u.guard.x, y: u.guard.y, back: true }; u.path = null; continue; }
        const tc = t.size ? this.bcenter(t) : t;
        if (d <= u.d.range) {
          u.path = null; u.tang = turn(u.tang, Math.atan2(tc.y - u.y, tc.x - u.x), 0.5); if (!u.d.cls || u.d.cls === 3) u.ang = u.tang;
          if (u.cd <= 0 && Math.abs(angDiff(u.tang, Math.atan2(tc.y - u.y, tc.x - u.x))) < 0.3) { u.cd = u.d.cd; this.shoot(u, u, t); }
          continue;
        }
        // chase
        if (!u.path || !u.path.length || (this.tick % 10 === u.id % 10)) u.path = this.findPath(u, tc.x, tc.y, u.d.range - 0.3 + (t.size ? t.size / 2 : 0));
        this.follow(u); continue;
      }
      if (o && o.k === 'move') {
        if (Math.hypot(u.x - o.x, u.y - o.y) < 0.25) { u.order = null; u.path = null; u.guard = { x: u.x, y: u.y }; continue; }
        if (!u.path) u.path = this.findPath(u, o.x, o.y, 0.2);
        if (!u.path.length) { u.order = null; u.guard = { x: u.x, y: u.y }; continue; }
        this.follow(u);
      }
    }
  }
  follow(u) {
    const p = u.path; if (!p || !p.length) return;
    const wp = p[0], dx = wp.x - u.x, dy = wp.y - u.y, dist = Math.hypot(dx, dy);
    const ter = this.terrain(Math.floor(u.x), Math.floor(u.y));
    const step = u.d.speed * DT * (ter === JUNGLE && u.d.cls !== 3 ? 0.65 : 1);
    const want = Math.atan2(dy, dx);
    if (u.d.cls === 1) { u.ang = turn(u.ang, want, 0.45); if (Math.abs(angDiff(u.ang, want)) > 0.9) return; } else u.ang = want;
    if (!u.target) u.tang = turn(u.tang, u.ang, 0.35);
    if (dist <= step) { u.x = wp.x; u.y = wp.y; p.shift(); }
    else { const nx = u.x + dx / dist * step, ny = u.y + dy / dist * step; if (u.d.cls === 3 || !this.blocked(Math.floor(nx), Math.floor(ny), u.d.cls)) { u.x = nx; u.y = ny; } else u.path = null; }
    // stuck detection
    if (this.tick % 15 === 0) {
      if (Math.hypot(u.x - u.lastX, u.y - u.lastY) < 0.1 && u.order) { u.path = null; if (++u.repaths > 4 && u.order.k === 'move') { u.order = null; u.guard = { x: u.x, y: u.y }; } }
      else u.repaths = 0;
      u.lastX = u.x; u.lastY = u.y;
    }
  }
  separate() {
    const cells = new Map();
    for (const u of this.units.values()) { const k = Math.floor(u.x) + Math.floor(u.y) * N; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(u); }
    for (const u of this.units.values()) {
      const cx = Math.floor(u.x), cy = Math.floor(u.y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const list = cells.get(cx + dx + (cy + dy) * N); if (!list) continue;
        for (const v of list) {
          if (v.id <= u.id || (u.d.cls === 3) !== (v.d.cls === 3) || u.type === 'bomber' || v.type === 'bomber') continue;
          const ddx = v.x - u.x, ddy = v.y - u.y, d = Math.hypot(ddx, ddy) || 0.01, min = (u.d.r + v.d.r) * 0.9;
          if (d >= min) continue;
          const push = (min - d) / 2, px = ddx / d * push, py = ddy / d * push;
          const um = u.path && u.path.length ? 0.4 : 1, vm = v.path && v.path.length ? 0.4 : 1;
          this.nudge(u, -px * um, -py * um); this.nudge(v, px * vm, py * vm);
        }
      }
    }
  }
  nudge(u, dx, dy) { const nx = u.x + dx, ny = u.y + dy; if ((u.d.cls === 3 || !this.blocked(Math.floor(nx), Math.floor(ny), u.d.cls)) && nx > 0.3 && ny > 0.3 && nx < N - 0.3 && ny < N - 0.3) { u.x = nx; u.y = ny; } }
  updateVision() {
    for (const p of this.players) p.vis.fill(0);
    const mark = (p, x, y, r) => { const r2 = r * r; for (let yy = Math.max(0, Math.floor(y - r)); yy <= Math.min(N - 1, Math.ceil(y + r)); yy++) for (let xx = Math.max(0, Math.floor(x - r)); xx <= Math.min(N - 1, Math.ceil(x + r)); xx++) { const dx = xx + 0.5 - x, dy = yy + 0.5 - y; if (dx * dx + dy * dy <= r2) p.vis[yy * N + xx] = 1; } };
    for (const u of this.units.values()) mark(this.players[u.owner], u.x, u.y, u.d.sight);
    for (const b of this.buildings.values()) { const c = this.bcenter(b); mark(this.players[b.owner], c.x, c.y, b.d.sight); }
    for (const p of this.players) for (const b of this.buildings.values()) if (b.owner !== p.i && !p.seen.has(b.id)) {
      outer: for (let y = b.ty; y < b.ty + b.size; y++) for (let x = b.tx; x < b.tx + b.size; x++) if (p.vis[y * N + x]) { p.seen.add(b.id); break outer; }
    }
  }
  visible(p, x, y) { const xi = Math.floor(x), yi = Math.floor(y); return xi >= 0 && yi >= 0 && xi < N && yi < N && p.vis[yi * N + xi] === 1; }

  // ---------- what each player is allowed to see ----------
  snapshot(pi) {
    const P = this.players[pi], u = [], b = [];
    for (const e of this.units.values()) {
      if (e.owner !== pi && !this.visible(P, e.x, e.y)) continue;
      u.push([e.id, e.owner, UT.indexOf(e.type), Math.round(e.x * 100), Math.round(e.y * 100), Math.ceil(e.hp), Math.round(e.ang * 100), Math.round(e.tang * 100), (e.flash > 0 ? 1 : 0) | (e.order || e.target ? 2 : 0)]);
    }
    for (const e of this.buildings.values()) {
      if (e.owner !== pi && !P.seen.has(e.id)) continue;
      b.push([e.id, e.owner, BT.indexOf(e.type), e.tx, e.ty, Math.ceil(e.hp), Math.round(e.progress * 100), e.owner === pi ? e.queue.map(q => UT.indexOf(q)) : [], Math.round(e.qp * 100), Math.round(e.tang * 100), e.lvl, e.up >= 0 ? Math.round(e.up * 100) : -1]);
    }
    const fx = P.fx.filter(f => this.visible(P, f[1] / 10, f[2] / 10) || this.visible(P, f[3] / 10, f[4] / 10));
    const s = { t: 's', k: this.tick, m: [Math.floor(P.money), P.prod, P.used, P.income], u, b, fx };
    if (this.tick % 2 === 0) s.v = Buffer.from(packBits(P.vis)).toString('base64');
    if (P.msgs.length) { s.msg = P.msgs.slice(-3); P.msgs = []; }
    return s;
  }
}
function packBits(a) { const o = new Uint8Array(Math.ceil(a.length / 8)); for (let i = 0; i < a.length; i++) if (a[i]) o[i >> 3] |= 1 << (i & 7); return o; }
function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
function turn(a, b, max) { const d = angDiff(a, b); return a + Math.max(-max, Math.min(max, d)); }
function formation(n) {                                  // spiral offsets so a group spreads around the target
  const out = [{ x: 0, y: 0 }]; let r = 1;
  while (out.length < n) { const k = Math.max(6, Math.round(2 * Math.PI * r / 0.9)); for (let i = 0; i < k && out.length < n; i++) out.push({ x: Math.cos(i / k * 2 * Math.PI) * r * 0.9, y: Math.sin(i / k * 2 * Math.PI) * r * 0.9 }); r++; }
  return out;
}
module.exports = { Game, UT, BT };
