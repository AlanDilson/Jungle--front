// Jungle Front – browser client: lobby, rendering loop, touch controls, HUD.
'use strict';
const D = window.DEFS, N = D.MAP, UT = Object.keys(D.UNITS), BT = Object.keys(D.BUILDINGS);
const $ = id => document.getElementById(id);
const tg = window.Telegram && Telegram.WebApp && Telegram.WebApp.initData ? Telegram.WebApp : null;
if (tg) { tg.ready(); tg.expand(); try { tg.disableVerticalSwipes(); tg.setHeaderColor('#0f140c'); tg.setBackgroundColor('#0f140c'); } catch (e) {} }
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
const qs = new URLSearchParams(location.search);
let room = ((tg && tg.initDataUnsafe.start_param) || qs.get('room') || store.get('jf_room') || Math.random().toString(36).slice(2, 7)).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
store.set('jf_room', room);
let uid = store.get('jf_uid'); if (!uid) { uid = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('jf_uid', uid); }
$('roomCode').textContent = room;

// ================= networking =================
let ws, me = 0, lobby = null, inGame = false, retry = 0, stopped = false;
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onopen = () => { retry = 0; $('conn').textContent = 'online'; ws.send(JSON.stringify({ t: 'hello', room, uid, name: qs.get('name') || 'Player', initData: tg ? tg.initData : '' })); };
  ws.onmessage = ev => { const m = JSON.parse(ev.data); handlers[m.t] && handlers[m.t](m); };
  ws.onclose = () => { if (stopped) return; $('conn').textContent = 'reconnecting…'; setTimeout(connect, Math.min(5000, 500 * ++retry)); };
}
const sendMsg = o => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
const cmd = c => sendMsg({ t: 'cmd', c });
const handlers = {
  lobby(m) { lobby = m; me = m.you; renderLobby(); },
  start(m) { startMatch(m); },
  s(m) { onSnap(m); },
  over(m) { onOver(m); },
  error(m) {
    stopped = true; $('conn').textContent = 'not connected';
    $('slots').innerHTML = ''; const d = document.createElement('div'); d.className = 'slot'; d.textContent = m.text; $('slots').append(d);
    $('readyBtn').textContent = 'Start a new room'; $('readyBtn').onclick = () => { store.set('jf_room', ''); location.href = location.pathname; };
  },
  toast(m) { toast(m.text); },
};
connect();

// ================= lobby =================
function renderLobby() {
  const L = lobby; const box = $('slots'); box.innerHTML = '';
  L.players.forEach((p, i) => {
    const d = document.createElement('div'); d.className = 'slot';
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = D.COLORS[i];
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = p ? p.name + (i === me ? ' (you)' : '') : 'Waiting for a friend…';
    const st = document.createElement('span'); st.className = 'st'; st.textContent = !p ? '' : p.bot ? 'computer' : !p.online ? 'offline' : p.ready ? '✅ ready' : 'not ready';
    d.append(dot, nm, st); box.append(d);
  });
  const mine = L.players[me];
  $('readyBtn').textContent = mine && mine.ready ? 'Cancel ready' : 'Ready';
  const friendHere = L.players.some((p, i) => i !== me && p && !p.bot && p.online);
  $('botEasy').disabled = $('botHard').disabled = friendHere || L.state === 'game';
  if (L.state !== 'game' && inGame && $('overlay').classList.contains('hide')) leaveMatchUI();
}
$('readyBtn').onclick = () => { const mine = lobby && lobby.players[me]; sendMsg({ t: 'ready', on: !(mine && mine.ready) }); };
$('botEasy').onclick = () => sendMsg({ t: 'bot', level: 1 });
$('botHard').onclick = () => sendMsg({ t: 'bot', level: 2 });
$('inviteBtn').onclick = async () => {
  let cfg = {}; try { cfg = await (await fetch('/config.json')).json(); } catch (e) {}
  const link = cfg.bot ? `https://t.me/${cfg.bot}/${cfg.app}?startapp=${room}` : `${location.origin}/?room=${room}`;
  const text = `⚔️ Join my Jungle Front battle! Room ${room}`;
  if (tg) tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(text));
  else if (navigator.share) navigator.share({ title: 'Jungle Front', text, url: link }).catch(() => {});
  else { try { await navigator.clipboard.writeText(link); } catch (e) {} toastLobby('Invite link copied: ' + link); }
};
function toastLobby(t) { $('conn').textContent = t; }

// ================= match state =================
const cv = $('cv'), g = cv.getContext('2d'), mini = $('mini'), mg = mini.getContext('2d');
let map, terrainCanvas, miniBase, fogCanvas, fogCtx, explored, visible;
let snapPrev = null, snapCur = null, snapAt = 0, units = new Map(), blds = new Map(), stats = [0, 0, 0, 0];
let cam = { x: 0, y: 0, z: 1 }, dpr = 1, W = 0, H = 0;
let sel = new Set(), selB = null, placing = null, atkMove = false, effects = [], markers = [], names = [];
const TILE = D.TILE;

function startMatch(m) {
  me = m.you; names = m.names; inGame = true;
  const bin = atob(m.map.tiles); map = { tiles: new Uint8Array(bin.length), oil: m.map.oil, bases: m.map.bases };
  for (let i = 0; i < bin.length; i++) map.tiles[i] = bin.charCodeAt(i);
  terrainCanvas = R.terrain(map); miniBase = R.minimapBase(map);
  fogCanvas = document.createElement('canvas'); fogCanvas.width = fogCanvas.height = N; fogCtx = fogCanvas.getContext('2d');
  explored = new Uint8Array(N * N); visible = new Uint8Array(N * N);
  snapPrev = snapCur = null; units.clear(); blds.clear(); sel.clear(); selB = null; placing = null; effects = []; markers = [];
  $('lobby').classList.add('hide'); $('game').classList.remove('hide'); $('overlay').classList.add('hide'); $('menuBox').classList.add('hide');
  $('vs').textContent = '';
  const vs = document.createElement('span'); vs.textContent = names[me]; vs.style.color = D.COLORS[me];
  const vs2 = document.createElement('span'); vs2.textContent = names[1 - me]; vs2.style.color = D.COLORS[1 - me];
  $('vs').append(vs, ' vs ', vs2);
  resize(); const b = map.bases[me]; cam.z = 1; centerOn(b.x + 1, b.y + 1);
  if (tg) try { tg.enableClosingConfirmation(); } catch (e) {}
  buildBar(); requestAnimationFrame(frame);
}
function leaveMatchUI() { inGame = false; $('game').classList.add('hide'); $('lobby').classList.remove('hide'); if (tg) try { tg.disableClosingConfirmation(); } catch (e) {} }
function onOver(m) {
  const win = m.winner === m.you;
  $('ovTitle').textContent = win ? '🏆 VICTORY' : '💥 DEFEAT'; $('ovTitle').style.color = win ? '#ffd25a' : '#ff6b6b';
  const why = { hq: win ? 'The enemy HQ was destroyed.' : 'Your HQ was destroyed.', surrender: win ? 'Your opponent surrendered.' : 'You surrendered.', left: win ? 'Your opponent left the game.' : 'You were away too long.' }[m.reason] || '';
  $('ovText').textContent = `${why} Match time ${Math.floor(m.time / 60)}:${String(m.time % 60).padStart(2, '0')}.`;
  $('overlay').classList.remove('hide'); sfx(win ? 'win' : 'lose');
}
$('ovBtn').onclick = () => { $('overlay').classList.add('hide'); leaveMatchUI(); renderLobby(); };

function onSnap(s) {
  snapPrev = snapCur; snapCur = s; snapAt = performance.now();
  stats = s.m;
  const now = performance.now();
  const nu = new Map(); for (const a of s.u) nu.set(a[0], { id: a[0], o: a[1], type: UT[a[2]], x: a[3] / 100, y: a[4] / 100, hp: a[5], ang: a[6] / 100, tang: a[7] / 100, flash: a[8] & 1, busy: a[8] & 2 });
  for (const [id, u] of nu) { const old = units.get(id); u.px = old ? old.x : u.x; u.py = old ? old.y : u.y; u.pang = old ? old.ang : u.ang; u.ptang = old ? old.tang : u.tang; }
  units = nu;
  const nb = new Map(); for (const a of s.b) nb.set(a[0], { id: a[0], o: a[1], type: BT[a[2]], tx: a[3], ty: a[4], hp: a[5], prog: a[6] / 100, queue: a[7].map(i => UT[i]), qp: a[8] / 100, tang: a[9] / 100 });
  for (const [id, b] of blds) if (!nb.has(id) && b.o !== me && explored && !visible[b.ty * N + b.tx]) nb.set(id, b);   // remember enemy buildings in the fog
  blds = nb;
  const hadSel = sel.size, hadB = selB;
  for (const id of sel) if (!units.has(id)) sel.delete(id);
  if (selB && !blds.has(selB)) selB = null;
  if ((hadSel && !sel.size) || (hadB && !selB)) buildBar();
  for (const e of s.fx) { const k = e[0]; effects.push({ e: [k, e[1] / 10, e[2] / 10, e[3] / 10, e[4] / 10], t0: now, dur: [140, 380, 240, 450, 800][k] }); sfxFx(k, e[1] / 10, e[2] / 10); }
  if (s.v) { const bin = atob(s.v); for (let i = 0; i < N * N; i++) { visible[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1; if (visible[i]) explored[i] = 1; } drawFog(); }
  if (s.msg) s.msg.forEach(t => toast(t));
  updateHud();
}
function drawFog() {
  const img = fogCtx.createImageData(N, N);
  for (let i = 0; i < N * N; i++) img.data[i * 4 + 3] = visible[i] ? 0 : explored[i] ? 120 : 235;
  fogCtx.putImageData(img, 0, 0);
}

// ================= camera =================
function resize() { dpr = Math.min(window.devicePixelRatio || 1, 2.5); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; clampCam(); }
addEventListener('resize', () => { resize(); });
const scale = () => TILE * cam.z;                               // css px per tile
function centerOn(x, y) { cam.x = x - W / scale() / 2; cam.y = y - H / scale() / 2; clampCam(); }
function clampCam() { const s = scale(); cam.x = Math.max(-2, Math.min(N + 2 - W / s, cam.x)); cam.y = Math.max(-4, Math.min(N + 5 - H / s, cam.y)); }
const toWorld = (sx, sy) => ({ x: cam.x + sx / scale(), y: cam.y + sy / scale() });

// ================= render loop =================
function frame(now) {
  if (!inGame) return;
  requestAnimationFrame(frame);
  const s = scale() * dpr, a = Math.min(1, (now - snapAt) / D.TICK);
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0b0f08'; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(s, 0, 0, s, -cam.x * s, -cam.y * s);
  g.imageSmoothingEnabled = true; g.drawImage(terrainCanvas, 0, 0, N, N);
  const x0 = cam.x - 2, y0 = cam.y - 2, x1 = cam.x + W / scale() + 2, y1 = cam.y + H / scale() + 2;
  const vis = (x, y) => x > x0 && x < x1 && y > y0 && y < y1;
  // placement grid
  if (placing) drawPlacement();
  // buildings
  for (const b of blds.values()) if (vis(b.tx, b.ty)) {
    R.building(g, b.type, b.o, b.tx, b.ty, b.prog, b.tang, now);
    const sz = D.BUILDINGS[b.type].size;
    if (selB === b.id) { g.strokeStyle = '#fff'; g.lineWidth = 0.05; g.setLineDash([0.2, 0.12]); g.strokeRect(b.tx - 0.05, b.ty - 0.05, sz + 0.1, sz + 0.1); g.setLineDash([]); }
    if (b.hp < D.BUILDINGS[b.type].hp * 0.999 || selB === b.id) R.hpBar(g, b.tx + 0.15, b.ty - 0.2, sz - 0.3, b.hp / D.BUILDINGS[b.type].hp, b.o);
  }
  // markers (move/attack feedback)
  markers = markers.filter(m => now - m.t < 600);
  for (const m of markers) { const t = (now - m.t) / 600; g.strokeStyle = m.c; g.globalAlpha = 1 - t; g.lineWidth = 0.06; g.beginPath(); g.arc(m.x, m.y, 0.15 + t * 0.4, 0, 7); g.stroke(); g.globalAlpha = 1; }
  // units (interpolated)
  const list = [...units.values()].sort((p, q) => p.y - q.y);
  for (const u of list) {
    const x = u.px + (u.x - u.px) * a, y = u.py + (u.y - u.py) * a; u.rx = x; u.ry = y;
    if (!vis(x, y)) continue;
    if (sel.has(u.id)) { g.strokeStyle = '#7CFC9A'; g.lineWidth = 0.05; g.beginPath(); g.ellipse(x, y + 0.05, D.UNITS[u.type].r + 0.12, (D.UNITS[u.type].r + 0.12) * 0.75, 0, 0, 7); g.stroke(); }
    R.unit(g, u.type, u.o, x, y, lerpAng(u.pang, u.ang, a), lerpAng(u.ptang, u.tang, a), u.flash, u.busy ? now : 0);
    const ud = D.UNITS[u.type];
    if (u.hp < ud.hp || sel.has(u.id)) R.hpBar(g, x - 0.3, y - ud.r - 0.3, 0.6, u.hp / ud.hp, u.o);
  }
  // effects
  effects = effects.filter(f => R.effect(g, f, now));
  // fog of war (soft edges)
  g.imageSmoothingEnabled = true; g.drawImage(fogCanvas, 0, 0, N, N);
  drawMinimap();
  if (selB) updateBuildingPanel();
}
function lerpAng(p, q, a) { let d = q - p; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return p + d * a; }
function drawMinimap() {
  const k = mini.width / N; mg.setTransform(1, 0, 0, 1, 0, 0); mg.imageSmoothingEnabled = false;
  mg.drawImage(miniBase, 0, 0, mini.width, mini.height);
  for (const b of blds.values()) { mg.fillStyle = D.COLORS[b.o]; const s = D.BUILDINGS[b.type].size; mg.fillRect(b.tx * k, b.ty * k, s * k + 1, s * k + 1); }
  for (const u of units.values()) { mg.fillStyle = u.o === me ? D.COLORS_LIGHT[u.o] : D.COLORS[u.o]; mg.fillRect(u.x * k - 1, u.y * k - 1, 3, 3); }
  mg.imageSmoothingEnabled = true; mg.drawImage(fogCanvas, 0, 0, mini.width, mini.height);
  mg.strokeStyle = '#fff'; mg.lineWidth = 1.5; mg.strokeRect(cam.x * k, cam.y * k, W / scale() * k, H / scale() * k);
}

// ================= placement =================
function placeCheck(type, tx, ty) {
  const d = D.BUILDINGS[type];
  if (stats[0] < d.cost) return 'Not enough money';
  const mine = [...blds.values()].filter(b => b.o === me);
  if (mine.filter(b => b.prog < 1).length >= D.MAX_CONSTRUCT) return 'Wait for construction to finish';
  if (d.needs && !mine.some(b => b.type === d.needs && b.prog >= 1)) return 'Needs ' + D.BUILDINGS[d.needs].name;
  const isOil = (x, y) => map.oil.some(o => x >= o.x && x < o.x + 2 && y >= o.y && y < o.y + 2);
  for (let y = ty; y < ty + d.size; y++) for (let x = tx; x < tx + d.size; x++) {
    if (x < 0 || y < 0 || x >= N || y >= N) return 'Out of the map';
    const t = map.tiles[y * N + x]; if (t !== D.T.GRASS && t !== D.T.SAND) return 'Can\'t build there';
    for (const b of blds.values()) { const s = D.BUILDINGS[b.type].size; if (x >= b.tx && x < b.tx + s && y >= b.ty && y < b.ty + s) return 'Space is occupied'; }
    if (!d.onOil && isOil(x, y)) return 'Only Oil Pumps go on oil';
  }
  if (d.onOil && !map.oil.some(o => o.x === tx && o.y === ty)) return 'Put the pump on a black oil field';
  const cx = tx + d.size / 2, cy = ty + d.size / 2;
  if (!mine.some(b => b.prog >= 1 && Math.hypot(b.tx + D.BUILDINGS[b.type].size / 2 - cx, b.ty + D.BUILDINGS[b.type].size / 2 - cy) <= D.BUILD_RADIUS + (b.type === 'hq' ? 1 : 0))) return 'Too far from your base';
  return null;
}
function drawPlacement() {
  const d = D.BUILDINGS[placing.type];
  // build radius
  g.fillStyle = 'rgba(255,255,255,.06)';
  for (const b of blds.values()) if (b.o === me && b.prog >= 1) { const s = D.BUILDINGS[b.type].size; g.beginPath(); g.arc(b.tx + s / 2, b.ty + s / 2, D.BUILD_RADIUS + (b.type === 'hq' ? 1 : 0), 0, 7); g.fill(); }
  if (d.onOil) for (const o of map.oil) { g.strokeStyle = 'rgba(255,210,90,.7)'; g.lineWidth = 0.06; g.setLineDash([0.15, 0.1]); g.strokeRect(o.x, o.y, 2, 2); g.setLineDash([]); }
  if (placing.tx == null) return;
  const err = placeCheck(placing.type, placing.tx, placing.ty); placing.err = err;
  g.globalAlpha = 0.7; R.building(g, placing.type, me, placing.tx, placing.ty, 1, 0, performance.now()); g.globalAlpha = 1;
  g.fillStyle = err ? 'rgba(239,68,68,.35)' : 'rgba(74,222,128,.3)'; g.fillRect(placing.tx, placing.ty, d.size, d.size);
}

// ================= HUD =================
function updateHud() {
  $('money').textContent = '$' + stats[0] + '  +' + stats[3] + '/s';
  $('power').textContent = '⚡ ' + stats[1] + ' / ' + stats[2]; $('power').classList.toggle('low', stats[2] > stats[1]);
  if (!placing && !selB && !sel.size) refreshBuildAvailability();
}
function iconCanvas(drawFn) { const c = document.createElement('canvas'); c.width = c.height = 80; const x = c.getContext('2d'); drawFn(x); return c; }
function buildingIcon(type) { return iconCanvas(x => { const s = D.BUILDINGS[type].size; const k = 80 / (s + 0.4); x.scale(k, k); x.translate(0.2, 0.2); R.building(x, type, me, 0, 0, 1, -0.6, 0); }); }
function unitIcon(type) { return iconCanvas(x => { x.scale(80, 80); x.translate(0.5, 0.5); x.scale(1.1, 1.1); R.unit(x, type, me, 0, 0, -0.6, -0.6, 0, 0); }); }
function tile(icon, label, cost, onclick) {
  const t = document.createElement('button'); t.className = 'tile'; if (icon) t.append(icon);
  const l = document.createElement('span'); l.textContent = label; t.append(l);
  if (cost != null) { const c = document.createElement('span'); c.className = 'cost'; c.textContent = '$' + cost; t.append(c); }
  t.onclick = onclick; return t;
}
function wide(label, onclick, on) { const t = document.createElement('button'); t.className = 'tile wide' + (on ? ' on' : ''); t.textContent = label; t.onclick = onclick; return t; }
function info(text) { $('info').textContent = text || ''; $('info').classList.toggle('hide', !text); }
function buildBar() {
  const bar = $('bar'); bar.innerHTML = ''; info('');
  if (placing) {
    const d = D.BUILDINGS[placing.type];
    info(placing.tx == null ? `Tap where to place the ${d.name}` : (placing.err || `Tap ✓ to build the ${d.name}`));
    const ok = wide('✓ Build', () => { if (placing.tx == null) return; const err = placeCheck(placing.type, placing.tx, placing.ty); if (err) return toast(err); cmd({ k: 'build', type: placing.type, tx: placing.tx, ty: placing.ty }); sfx('click'); placing = null; buildBar(); });
    ok.classList.add('on'); bar.append(ok, wide('✕ Cancel', () => { placing = null; buildBar(); }));
    return;
  }
  if (sel.size) {
    const counts = {}; for (const id of sel) { const u = units.get(id); if (u) counts[u.type] = (counts[u.type] || 0) + 1; }
    info(Object.entries(counts).map(([t, n]) => `${n} × ${D.UNITS[t].name}`).join(' · ') + ' — tap ground to move, enemy to attack');
    bar.append(wide(atkMove ? '⚔ Attack-move ON' : '⚔ Attack-move', () => { atkMove = !atkMove; buildBar(); }, atkMove),
      wide('■ Stop', () => { cmd({ k: 'stop', ids: [...sel] }); }),
      wide('👥 Army', selectArmy), wide('✕ Deselect', () => { sel.clear(); buildBar(); }));
    return;
  }
  if (selB) { buildingPanel(); return; }
  for (const type of D.BUILD_ORDER) {
    const d = D.BUILDINGS[type];
    const t = tile(buildingIcon(type), d.name, d.cost, () => { placing = { type }; sel.clear(); selB = null; buildBar(); if (d.onOil) toast('Tap a black oil field'); });
    t.dataset.type = type; bar.append(t);
  }
  bar.append(wide('👥 Army', selectArmy));
  refreshBuildAvailability();
}
function refreshBuildAvailability() {
  const mine = [...blds.values()].filter(b => b.o === me);
  for (const t of $('bar').querySelectorAll('.tile[data-type]')) {
    const d = D.BUILDINGS[t.dataset.type];
    const ok = stats[0] >= d.cost && (!d.needs || mine.some(b => b.type === d.needs && b.prog >= 1));
    t.classList.toggle('dis', !ok);
  }
}
let panelSig = '';
function buildingPanel() {
  const b = blds.get(selB); if (!b) return; const d = D.BUILDINGS[b.type]; const bar = $('bar'); bar.innerHTML = '';
  info(`${d.name} — ${Math.ceil(b.hp)}/${d.hp} HP` + (b.prog < 1 ? ` — building ${Math.round(b.prog * 100)}%` : '') + (d.power ? ` — ⚡${d.power > 0 ? '+' : ''}${d.power}` : '') + (d.income ? ` — +$${d.income}/s` : ''));
  if (b.o === me && d.trains && b.prog >= 1) for (const ut of d.trains) {
    const u = D.UNITS[ut]; const t = tile(unitIcon(ut), u.name, u.cost, () => { cmd({ k: 'train', bid: b.id, unit: ut }); sfx('click'); });
    t.dataset.unit = ut; const q = document.createElement('span'); q.className = 'q hide'; t.append(q); const p = document.createElement('span'); p.className = 'prog hide'; p.append(document.createElement('i')); t.append(p); bar.append(t);
  }
  if (b.o === me && d.trains && b.prog >= 1) bar.append(wide('↶ Cancel last', () => cmd({ k: 'cancel', bid: b.id })));
  if (b.o === me && b.type !== 'hq') bar.append(wide('💲 Sell', () => { if (confirm(`Sell ${d.name} for half its price?`)) { cmd({ k: 'sell', bid: b.id }); selB = null; buildBar(); } }));
  bar.append(wide('✕ Close', () => { selB = null; buildBar(); }));
  panelSig = ''; updateBuildingPanel();
}
function updateBuildingPanel() {
  const b = blds.get(selB); if (!b) return;
  const sig = b.queue.join() + '|' + Math.round(b.qp * 20) + '|' + stats[0] + '|' + Math.round(b.hp) + '|' + b.prog;
  if (sig === panelSig) return; panelSig = sig;
  const d = D.BUILDINGS[b.type];
  if (b.o === me && d.trains && b.prog >= 1 && !$('bar').querySelector('.tile[data-unit]')) return buildingPanel();
  info(`${d.name} — ${Math.ceil(b.hp)}/${d.hp} HP` + (b.prog < 1 ? ` — building ${Math.round(b.prog * 100)}%` : '') + (d.power ? ` — ⚡${d.power > 0 ? '+' : ''}${d.power}` : '') + (d.income ? ` — +$${d.income}/s` : ''));
  for (const t of $('bar').querySelectorAll('.tile[data-unit]')) {
    const ut = t.dataset.unit, n = b.queue.filter(q => q === ut).length, q = t.querySelector('.q'), p = t.querySelector('.prog');
    q.textContent = n; q.classList.toggle('hide', !n);
    p.classList.toggle('hide', b.queue[0] !== ut); p.firstChild.style.width = Math.round(b.qp * 100) + '%';
    t.classList.toggle('dis', stats[0] < D.UNITS[ut].cost);
  }
}
function selectArmy() { sel = new Set([...units.values()].filter(u => u.o === me).map(u => u.id)); selB = null; $('menuBox').classList.add('hide'); buildBar(); if (!sel.size) toast('You have no units'); }
let toastT; function toast(t) { const el = $('toast'); el.textContent = t; el.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => (el.style.opacity = 0), 1800); }

// menu
$('menuBtn').onclick = () => $('menuBox').classList.toggle('hide');
$('closeMenu').onclick = () => $('menuBox').classList.add('hide');
$('armyBtn2').onclick = selectArmy;
$('surrBtn').onclick = () => { if (confirm('Surrender this match?')) sendMsg({ t: 'leave' }); $('menuBox').classList.add('hide'); };

// ================= input: touch & mouse =================
const ptrs = new Map(); let gesture = null, lastTap = { t: 0, type: null };
cv.addEventListener('pointerdown', e => {
  cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); audioUnlock();
  $('menuBox').classList.add('hide');
  if (ptrs.size === 1) {
    gesture = { kind: 'tap', sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y, t: performance.now() };
    gesture.lp = setTimeout(() => { if (gesture && gesture.kind === 'tap') { gesture.kind = 'box'; sfx('click'); if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light'); updateBox(e.clientX, e.clientY); } }, 420);
  } else if (ptrs.size === 2) {
    clearTimeout(gesture && gesture.lp); $('selBox').classList.add('hide');
    const [a, b] = [...ptrs.values()]; gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: cam.z, mid: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
  }
});
cv.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!gesture) return;
  if (gesture.kind === 'tap' && Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) > 9) { gesture.kind = 'pan'; clearTimeout(gesture.lp); }
  if (gesture.kind === 'pan') { cam.x = gesture.cx - (e.clientX - gesture.sx) / scale(); cam.y = gesture.cy - (e.clientY - gesture.sy) / scale(); clampCam(); }
  else if (gesture.kind === 'box') updateBox(e.clientX, e.clientY);
  else if (gesture.kind === 'pinch' && ptrs.size === 2) {
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    cam.z = Math.max(0.55, Math.min(2.6, gesture.z0 * d / gesture.d0));
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; cam.x = gesture.mid.x - mx / scale(); cam.y = gesture.mid.y - my / scale(); clampCam();
  }
});
const endPtr = e => {
  if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
  if (!gesture) return;
  if (gesture.kind === 'pinch') { if (ptrs.size === 0) gesture = null; return; }
  clearTimeout(gesture.lp);
  if (gesture.kind === 'tap' && e.type === 'pointerup') onTap(e.clientX, e.clientY);
  if (gesture.kind === 'box') finishBox(e.clientX, e.clientY);
  gesture = null;
};
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('wheel', e => { e.preventDefault(); const p = toWorld(e.clientX, e.clientY); cam.z = Math.max(0.55, Math.min(2.6, cam.z * (e.deltaY > 0 ? 0.9 : 1.1))); cam.x = p.x - e.clientX / scale(); cam.y = p.y - e.clientY / scale(); clampCam(); }, { passive: false });
addEventListener('keydown', e => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (k && inGame) { cam.x += k[0] * 2; cam.y += k[1] * 2; clampCam(); } if (e.key === 'Escape') { sel.clear(); selB = null; placing = null; buildBar(); } });
function updateBox(x, y) { const b = $('selBox'), sx = gesture.sx, sy = gesture.sy; Object.assign(b.style, { left: Math.min(x, sx) + 'px', top: Math.min(y, sy) + 'px', width: Math.abs(x - sx) + 'px', height: Math.abs(y - sy) + 'px' }); b.classList.remove('hide'); }
function finishBox(x, y) {
  $('selBox').classList.add('hide');
  const a = toWorld(Math.min(x, gesture.sx), Math.min(y, gesture.sy)), b = toWorld(Math.max(x, gesture.sx), Math.max(y, gesture.sy));
  const picked = [...units.values()].filter(u => u.o === me && u.x >= a.x - 0.3 && u.x <= b.x + 0.3 && u.y >= a.y - 0.3 && u.y <= b.y + 0.3);
  if (picked.length) { sel = new Set(picked.map(u => u.id)); selB = null; sfx('select'); } else if (Math.hypot(x - gesture.sx, y - gesture.sy) < 12) onTap(x, y);
  buildBar();
}
function entityAt(w) {
  let best = null, bd = 1e9;
  for (const u of units.values()) { const x = u.rx ?? u.x, y = u.ry ?? u.y, d = Math.hypot(w.x - x, w.y - y), r = Math.max(0.55, D.UNITS[u.type].r + 0.25) * Math.max(1, 0.9 / cam.z); if (d < r && d < bd) { bd = d; best = { u }; } }
  if (best) return best;
  for (const b of blds.values()) { const s = D.BUILDINGS[b.type].size; if (w.x >= b.tx && w.x < b.tx + s && w.y >= b.ty && w.y < b.ty + s) return { b }; }
  return null;
}
function onTap(sx, sy) {
  const w = toWorld(sx, sy), now = performance.now();
  if (placing) {
    const d = D.BUILDINGS[placing.type];
    let tx = Math.floor(w.x - d.size / 2 + 0.5), ty = Math.floor(w.y - d.size / 2 + 0.5);
    if (d.onOil) { const o = map.oil.slice().sort((p, q) => Math.hypot(p.x + 1 - w.x, p.y + 1 - w.y) - Math.hypot(q.x + 1 - w.x, q.y + 1 - w.y))[0]; if (o && Math.hypot(o.x + 1 - w.x, o.y + 1 - w.y) < 3) { tx = o.x; ty = o.y; } }
    placing.tx = tx; placing.ty = ty; buildBar(); return;
  }
  const hit = entityAt(w);
  if (hit && hit.u && hit.u.o === me) {
    const u = hit.u;
    if (now - lastTap.t < 380 && lastTap.type === u.type) {               // double tap → all of this type on screen
      const a = toWorld(0, 0), b = toWorld(W, H);
      sel = new Set([...units.values()].filter(v => v.o === me && v.type === u.type && v.x >= a.x && v.x <= b.x && v.y >= a.y && v.y <= b.y).map(v => v.id));
    } else sel = new Set([u.id]);
    lastTap = { t: now, type: u.type }; selB = null; sfx('select'); buildBar(); return;
  }
  const enemy = hit && ((hit.u && hit.u.o !== me) || (hit.b && hit.b.o !== me));
  if (sel.size && enemy) { const t = hit.u || hit.b; cmd({ k: 'attack', ids: [...sel], target: t.id }); markers.push({ x: hit.u ? t.x : t.tx + 1, y: hit.u ? t.y : t.ty + 1, t: now, c: '#ff5050' }); sfx('order'); return; }
  if (hit && hit.b && hit.b.o === me) { selB = hit.b.id; sel.clear(); sfx('select'); buildBar(); return; }
  if (sel.size) { cmd({ k: 'move', ids: [...sel], x: w.x, y: w.y, atk: atkMove }); markers.push({ x: w.x, y: w.y, t: now, c: atkMove ? '#ffb347' : '#7CFC9A' }); sfx('order'); return; }
  if (hit && hit.b) { selB = hit.b.id; buildBar(); return; }                     // inspect enemy building
  if (selB) { selB = null; buildBar(); }
}
// minimap: tap or drag to move the camera
let miniDrag = false;
const miniMove = e => { const r = mini.getBoundingClientRect(); centerOn((e.clientX - r.left) / r.width * N, (e.clientY - r.top) / r.height * N); };
mini.addEventListener('pointerdown', e => { miniDrag = true; mini.setPointerCapture(e.pointerId); miniMove(e); });
mini.addEventListener('pointermove', e => miniDrag && miniMove(e));
mini.addEventListener('pointerup', () => (miniDrag = false));

// ================= sound (generated, no files) =================
let ac = null, master = null, muted = store.get('jf_mute') === '1';
$('sndBtn').textContent = muted ? '🔇 Sound off' : '🔊 Sound on';
$('sndBtn').onclick = () => { muted = !muted; store.set('jf_mute', muted ? '1' : '0'); $('sndBtn').textContent = muted ? '🔇 Sound off' : '🔊 Sound on'; if (master) master.gain.value = muted ? 0 : 0.5; };
function audioUnlock() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ac.destination); } catch (e) { return; } } if (ac.state === 'suspended') ac.resume(); }
let noiseBuf = null;
function noise(dur, vol, freq, q) {
  if (!ac || muted) return; if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ac.createBufferSource(); s.buffer = noiseBuf; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q || 0.7;
  const gn = ac.createGain(), t = ac.currentTime; gn.gain.setValueAtTime(vol, t); gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(gn); gn.connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur);
}
function tone(f0, f1, dur, vol, type) { if (!ac || muted) return; const o = ac.createOscillator(), gn = ac.createGain(), t = ac.currentTime; o.type = type || 'square'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); gn.gain.setValueAtTime(vol, t); gn.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(gn); gn.connect(master); o.start(t); o.stop(t + dur); }
const sfxBudget = { t: 0, n: 0 };
function sfxFx(k, x, y) {
  if (!ac || muted) return; const a = toWorld(0, 0), b = toWorld(W, H); if (x < a.x - 2 || x > b.x + 2 || y < a.y - 2 || y > b.y + 2) return;
  const now = performance.now(); if (now - sfxBudget.t > 100) { sfxBudget.t = now; sfxBudget.n = 0; } if (++sfxBudget.n > 4) return;
  if (k === 0) noise(0.06, 0.12, 3000); else if (k === 1) noise(0.35, 0.18, 900); else if (k === 2) noise(0.25, 0.3, 500); else if (k === 3) noise(0.4, 0.35, 400); else noise(0.9, 0.6, 220);
}
function sfx(n) {
  if (n === 'click') tone(900, 600, 0.05, 0.08); else if (n === 'select') tone(600, 900, 0.07, 0.07, 'triangle'); else if (n === 'order') tone(500, 750, 0.09, 0.08, 'triangle');
  else if (n === 'win') { tone(400, 800, 0.4, 0.15, 'triangle'); setTimeout(() => tone(600, 1200, 0.5, 0.15, 'triangle'), 250); } else if (n === 'lose') tone(400, 120, 0.9, 0.15, 'sawtooth');
}
