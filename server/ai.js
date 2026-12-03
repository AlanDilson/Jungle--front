// Jungle Front – computer opponent. Uses exactly the same commands as a human player.
'use strict';
const D = require('../shared/defs');
const N = D.MAP;
const PLAN0 = ['power', 'barracks', 'pump', 'factory', 'pump', 'turret', 'power', 'pump', 'turret', 'pump'];

class Bot {
  constructor(game, pi, level = 1) { this.g = game; this.pi = pi; this.level = level; this.wave = 6; this.next = 0; this.attacking = new Set(); this.plan = PLAN0.slice(); this.lastAttack = 0; }
  mine(kind) { const out = []; for (const e of (kind === 'u' ? this.g.units : this.g.buildings).values()) if (e.owner === this.pi) out.push(e); return out; }
  think() {
    const g = this.g; if (g.over || g.tick % (this.level >= 2 ? 8 : 12) !== 0) return;
    const P = g.players[this.pi], bs = this.mine('b'), us = this.mine('u');
    const hq = bs.find(b => b.type === 'hq'); if (!hq) return;
    const count = t => bs.filter(b => b.type === t).length;
    // ---- build ----
    const building = bs.filter(b => b.progress < 1).length;
    let want = null;
    {
      const planned = {}; let idx = 0;
      for (const t of this.plan) { planned[t] = (planned[t] || 0) + 1; if (count(t) < planned[t]) { want = t; break; } idx++; }
      if (P.used + 3 > P.prod && count('power') <= this.plan.filter(p => p === 'power').length + 1 && want !== 'power') want = 'power';
      if (want && building < D.MAX_CONSTRUCT && P.money >= D.BUILDINGS[want].cost) {
        const spot = want === 'pump' ? this.oilSpot(hq) : this.spotNear(hq, want);
        if (spot) g.command(this.pi, { k: 'build', type: want, tx: spot.x, ty: spot.y });
        else if (want === 'pump') this.plan.splice(this.plan.indexOf('pump'), 1);
      }
    }
    // ---- train ----
    const army = us.length;
    for (const b of bs) {
      if (b.progress < 1 || !b.d.trains || b.queue.length >= 2 || army >= D.UNIT_CAP - 2) continue;
      const reserve = want && army >= 4 ? D.BUILDINGS[want].cost : 0;   // save up for the next building
      const pick = b.type === 'barracks' ? (Math.random() < 0.62 ? 'rifle' : 'rocket') : (Math.random() < 0.6 ? 'tank' : 'jeep');
      if (P.money >= D.UNITS[pick].cost + reserve) g.command(this.pi, { k: 'train', bid: b.id, unit: pick });
    }
    // ---- defend ----
    const hc = g.bcenter(hq);
    let threat = null;
    for (const u of g.units.values()) if (u.owner !== this.pi && Math.hypot(u.x - hc.x, u.y - hc.y) < 11) { threat = u; break; }
    const idle = us.filter(u => !this.attacking.has(u.id) && !u.order && !u.target);
    if (threat) { const def = us.filter(u => !this.attacking.has(u.id)).map(u => u.id); if (def.length) g.command(this.pi, { k: 'move', ids: def, x: threat.x, y: threat.y, atk: true }); return; }
    // ---- attack in waves ----
    for (const id of this.attacking) if (!g.units.has(id)) this.attacking.delete(id);
    if (idle.length >= this.wave) {
      const enemyHq = [...g.buildings.values()].find(b => b.owner !== this.pi && b.type === 'hq');
      const tgt = enemyHq ? g.bcenter(enemyHq) : g.map.bases[1 - this.pi];
      g.command(this.pi, { k: 'move', ids: idle.map(u => u.id), x: tgt.x, y: tgt.y, atk: true });
      idle.forEach(u => this.attacking.add(u.id)); this.wave = Math.min(12, this.wave + 1); this.lastAttack = g.tick;
    }
    // keep attackers moving toward the enemy once they finished a fight
    if (g.tick % 50 === 0) {
      const enemyHq = [...g.buildings.values()].find(b => b.owner !== this.pi && b.type === 'hq');
      if (enemyHq) { const c = g.bcenter(enemyHq); const lost = [...this.attacking].map(id => g.units.get(id)).filter(u => u && !u.order && !u.target).map(u => u.id); if (lost.length) g.command(this.pi, { k: 'move', ids: lost, x: c.x, y: c.y, atk: true }); }
    }
  }
  spotNear(hq, type) {
    const g = this.g, size = D.BUILDINGS[type].size, c = g.bcenter(hq);
    const toward = this.pi === 0 ? 1 : -1;
    const tries = [];
    for (let y = 1; y < N - size; y++) for (let x = 1; x < N - size; x++) {
      const d = Math.hypot(x + size / 2 - c.x, y + size / 2 - c.y);
      if (d < 2.5 || d > D.BUILD_RADIUS - 0.5) continue;
      tries.push({ x, y, s: d + (type === 'turret' ? -((x - c.x) * toward - (y - c.y) * toward) * 0.4 : Math.random() * 1.5) });
    }
    tries.sort((a, b) => a.s - b.s);
    for (const t of tries) {
      if (g.canPlace(this.pi, type, t.x, t.y)) continue;
      // keep a free ring so units can still walk around buildings
      let ok = true;
      for (let y = t.y - 1; y <= t.y + size && ok; y++) for (let x = t.x - 1; x <= t.x + size; x++) if (g.occ[y * N + x] || g.isOilTile(x, y)) { ok = false; break; }
      if (ok) return t;
    }
    return null;
  }
  oilSpot(hq) {
    const g = this.g, c = g.bcenter(hq);
    return g.map.oil.slice().sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y)).find(o => !g.canPlace(this.pi, 'pump', o.x, o.y)) || null;
  }
}
module.exports = { Bot };
