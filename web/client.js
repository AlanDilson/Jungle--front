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
let ws, me = 0, lobby = null, inGame = false, retry = 0, stopped = false, searching = false, autoReady = false;
let everConnected = false, diagTimer = setTimeout(() => {
  if (everConnected) return;
  jfDiag(`<b>Can't reach the game server.</b><br>The page loaded from <code>${location.host}</code>, but its game server isn't answering.<br><br>
  • If you use a free host (e.g. Render), it may be waking up: wait up to a minute.<br>
  • Static hosts (GitHub Pages, Netlify, Vercel, Tilda…) <b>can't</b> run it: the game needs a host that runs <code>npm start</code> (Node.js) and allows WebSockets.<br>
  • On your computer: run <code>npm start</code> in the folder and open <b>http://localhost:8080</b>.<br><br>
  <button class="btn primary" onclick="location.reload()">Try again</button>`);
}, 12000);
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onopen = () => { retry = 0; everConnected = true; clearTimeout(diagTimer); const dg = document.getElementById('diag'); if (dg) dg.classList.add('hide'); $('conn').textContent = 'online'; ws.send(JSON.stringify({ t: 'hello', room, uid, name: qs.get('name') || 'Player', initData: tg ? tg.initData : '' })); };
  ws.onmessage = ev => { const m = JSON.parse(ev.data); handlers[m.t] && handlers[m.t](m); };
  ws.onclose = () => { if (stopped) return; $('conn').textContent = 'reconnecting…'; setTimeout(connect, Math.min(5000, 500 * ++retry)); };
}
const sendMsg = o => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
const cmd = c => sendMsg({ t: 'cmd', c });
const handlers = {
  lobby(m) { const prevMap = lobby && lobby.map; lobby = m; me = m.you; renderLobby(); if (autoReady && m.state !== 'game') { autoReady = false; sendMsg({ t: 'ready', on: true }); } renderMaps(); Voice.peerChanged(); if (prevMap && prevMap !== m.map && !inGame) { const mm = mapList.find(x => x.id === m.map); toastLobby('Map: ' + (mm ? mm.name : m.map) + ' – press Ready again'); } },
  start(m) { startMatch(m); },
  s(m) { onSnap(m); },
  over(m) { onOver(m); },
  error(m) {
    stopped = true; $('conn').textContent = 'not connected';
    $('slots').innerHTML = ''; const d = document.createElement('div'); d.className = 'slot'; d.textContent = m.text; $('slots').append(d);
    $('readyBtn').textContent = 'Start a new room'; $('readyBtn').onclick = () => { store.set('jf_room', ''); location.href = location.pathname; };
  },
  toast(m) { if (inGame) toast(m.text); else toastLobby(m.text); },
  queue(m) { searching = m.searching; renderFind(m); },
  matched(m) {                                                    // an opponent was found: move to the new room and get ready
    searching = false; autoReady = true; room = m.room; store.set('jf_room', room); $('roomCode').textContent = room;
    renderFind({}); $('findInfo').textContent = `Opponent found: ${m.opp} (★ ${m.rating}) – starting…`; $('findInfo').classList.remove('hide');
    sfx('win'); if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
    try { ws.onclose = null; ws.close(); } catch (e) {} connect();
  },
  top(m) { renderTop(m); },
  rtc(m) { Voice.signal(m.d); },
};
connect();

// ================= lobby =================
function renderLobby() {
  const L = lobby; const box = $('slots'); box.innerHTML = '';
  L.players.forEach((p, i) => {
    const d = document.createElement('div'); d.className = 'slot';
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = D.COLORS[i];
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = p ? p.name + (i === me ? ' (you)' : '') + (p.rating ? '  ★' + p.rating : '') : (L.matched ? 'Opponent joining…' : 'Waiting for a friend…');
    const st = document.createElement('span'); st.className = 'st'; st.textContent = !p ? '' : p.bot ? 'computer' : !p.online ? 'offline' : p.ready ? '✅ ready' : 'not ready';
    d.append(dot, nm, st); box.append(d);
  });
  const mine = L.players[me]; if (mine && mine.rating) $('myRating').textContent = '★ ' + mine.rating;
  $('readyBtn').textContent = mine && mine.ready ? 'Cancel ready' : 'Ready';
  const friendHere = L.players.some((p, i) => i !== me && p && !p.bot && p.online);
  $('botEasy').disabled = $('botHard').disabled = friendHere || L.state === 'game';
  if (L.state !== 'game' && inGame && $('overlay').classList.contains('hide')) leaveMatchUI();
}
// ---- map picker ----
let mapList = [];
fetch('/maps.json').then(r => r.json()).then(list => { mapList = list; renderMaps(); }).catch(() => {});
function renderMaps() {
  const box = $('maps'); if (!box || !mapList.length) return;
  const cur = (lobby && lobby.map) || 'valley';
  if (!box.childElementCount) for (const m of mapList) {
    const b = document.createElement('button'); b.className = 'mapCard'; b.dataset.id = m.id;
    let cnv;
    if (m.preview) { const bin = atob(m.preview.tiles), tiles = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) tiles[i] = bin.charCodeAt(i); cnv = R.minimapBase({ tiles, oil: m.preview.oil, theme: m.theme });
      const c2 = cnv.getContext('2d'); for (const [i, bs] of m.preview.bases.entries()) { c2.fillStyle = D.COLORS[i]; c2.fillRect(bs.x - 1, bs.y - 1, 4, 4); } }
    else { cnv = document.createElement('canvas'); cnv.width = cnv.height = 48; const c2 = cnv.getContext('2d'); const gr = c2.createLinearGradient(0, 0, 48, 48); gr.addColorStop(0, '#3b6b2a'); gr.addColorStop(0.5, '#d8bf8a'); gr.addColorStop(1, '#dfe7f0'); c2.fillStyle = gr; c2.fillRect(0, 0, 48, 48); c2.fillStyle = '#111'; c2.font = 'bold 30px system-ui'; c2.textAlign = 'center'; c2.fillText('?', 24, 35); }
    const label = document.createElement('span'); label.textContent = m.name;
    b.append(cnv, label); b.onclick = () => { if (lobby && lobby.state === 'game') return; sendMsg({ t: 'map', id: m.id }); sfx('click'); };
    box.append(b);
  }
  for (const b of box.children) b.classList.toggle('on', b.dataset.id === cur);
  const m = mapList.find(x => x.id === cur); $('mapDesc').textContent = m ? m.desc : '';
}
$('readyBtn').onclick = () => { const mine = lobby && lobby.players[me]; sendMsg({ t: 'ready', on: !(mine && mine.ready) }); };
$('findBtn').onclick = () => { audioUnlock(); sendMsg({ t: 'queue', on: !searching }); if (searching) { searching = false; renderFind({}); } else { searching = true; renderFind({ waiting: 1 }); } };
function renderFind(m) {
  const b = $('findBtn'), info = $('findInfo');
  b.classList.toggle('searching', searching); b.textContent = searching ? 'Searching… tap to cancel' : '⚔️ Find opponent';
  if (searching) { info.textContent = `Looking for a player… ${m.online ? m.online + ' online' : ''}${m.waiting > 1 ? ' · ' + m.waiting + ' searching' : ''}`; info.classList.remove('hide'); }
  else if (!info.textContent.startsWith('Opponent found')) info.classList.add('hide');
}
$('topBtn').onclick = () => { $('topBox').classList.remove('hide'); $('topList').textContent = 'Loading…'; sendMsg({ t: 'top' }); };
$('topClose').onclick = () => $('topBox').classList.add('hide');
$('topBox').onclick = e => { if (e.target.id === 'topBox') $('topBox').classList.add('hide'); };
function renderTop(m) {
  const box = $('topList'); box.innerHTML = '';
  if (!m.list.length) box.textContent = 'No ranked matches yet. Win an online match to get on the board!';
  for (const p of m.list) {
    const r = document.createElement('div'); r.className = 'trow' + (p.me ? ' me' : '');
    const medal = ['🥇', '🥈', '🥉'][p.rank - 1];
    for (const [cls, txt] of [['rk', medal || '#' + p.rank], ['nm', p.name], ['wl', p.w + 'W ' + p.l + 'L'], ['rt', '★ ' + p.rating]]) { const sp = document.createElement('span'); sp.className = cls; sp.textContent = txt; r.append(sp); }
    box.append(r);
  }
  const y = m.you; $('topYou').textContent = y.rank ? `You: #${y.rank} of ${y.total} · ★ ${y.rating} · ${y.w} wins, ${y.l} losses` : 'Play online matches (Find opponent or vs a friend) to get a rank. Games vs the computer are not ranked.';
  $('myRating').textContent = '★ ' + y.rating;
}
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
let cam = { x: 0, y: 0, z: 1 }, dpr = 1, W = 0, H = 0, shake = 0;
let sel = new Set(), selB = null, placing = null, atkMove = false, effects = [], markers = [], names = [];

function startMatch(m) {
  me = m.you; names = m.names; inGame = true;
  const bin = atob(m.map.tiles); map = { tiles: new Uint8Array(bin.length), oil: m.map.oil, bases: m.map.bases, theme: m.map.theme || 'jungle', name: m.map.name || '' };
  for (let i = 0; i < bin.length; i++) map.tiles[i] = bin.charCodeAt(i);
  terrainCanvas = R.ground(map); miniBase = R.minimapBase(map); R.resetScorch(); shake = 0;
  fogCanvas = document.createElement('canvas'); fogCanvas.width = fogCanvas.height = N; fogCtx = fogCanvas.getContext('2d');
  explored = new Uint8Array(N * N); visible = new Uint8Array(N * N);
  snapPrev = snapCur = null; units.clear(); blds.clear(); sel.clear(); selB = null; placing = null; effects = []; markers = [];
  $('lobby').classList.add('hide'); $('game').classList.remove('hide'); $('overlay').classList.add('hide'); $('menuBox').classList.add('hide');
  $('vs').textContent = '';
  const vs = document.createElement('span'); vs.textContent = names[me]; vs.style.color = D.COLORS[me];
  const vs2 = document.createElement('span'); vs2.textContent = names[1 - me]; vs2.style.color = D.COLORS[1 - me];
  $('vs').append(vs, ' vs ', vs2);
  resize(); const b = map.bases[me]; cam.z = W < 600 ? 1.0 : 1.2; centerOn(b.x + 1, b.y + 1);
  if (tg) try { tg.enableClosingConfirmation(); } catch (e) {}
  buildBar(); requestAnimationFrame(frame); if (map.name) setTimeout(() => toast('🗺 ' + map.name + (m.map.id === 'random' ? ' (random)' : '')), 400);
}
function leaveMatchUI() { $('findInfo').textContent = ''; $('findInfo').classList.add('hide'); inGame = false; $('game').classList.add('hide'); $('lobby').classList.remove('hide'); if (tg) try { tg.disableClosingConfirmation(); } catch (e) {} }
function onOver(m) {
  const win = m.winner === m.you;
  $('ovTitle').textContent = win ? '🏆 VICTORY' : '💥 DEFEAT'; $('ovTitle').style.color = win ? '#ffd25a' : '#ff6b6b';
  const why = { hq: win ? 'The enemy HQ was destroyed.' : 'Your HQ was destroyed.', surrender: win ? 'Your opponent surrendered.' : 'You surrendered.', left: win ? 'Your opponent left the game.' : 'You were away too long.' }[m.reason] || '';
  $('ovText').textContent = `${why} Match time ${Math.floor(m.time / 60)}:${String(m.time % 60).padStart(2, '0')}.` + (m.delta ? ` Rating ${m.delta > 0 ? '+' : ''}${m.delta} → ★ ${m.rating}` : '');
  if (m.rating) $('myRating').textContent = '★ ' + m.rating;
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
  const nb = new Map(); for (const a of s.b) nb.set(a[0], { id: a[0], o: a[1], type: BT[a[2]], tx: a[3], ty: a[4], hp: a[5], prog: a[6] / 100, queue: a[7].map(i => UT[i]), qp: a[8] / 100, tang: a[9] / 100, lvl: a[10] || 1, up: a[11] >= 0 ? a[11] / 100 : -1 });
  for (const [id, b] of blds) if (!nb.has(id) && b.o !== me && explored && !visible[b.ty * N + b.tx]) nb.set(id, b);   // remember enemy buildings in the fog
  blds = nb;
  const hadSel = sel.size, hadB = selB;
  for (const id of sel) if (!units.has(id)) sel.delete(id);
  if (selB && !blds.has(selB)) selB = null;
  if ((hadSel && !sel.size) || (hadB && !selB)) buildBar();
  for (const e of s.fx) {
    const k = e[0], x1 = e[1] / 10, y1 = e[2] / 10, x2 = e[3] / 10, y2 = e[4] / 10;
    effects.push({ e: [k, x1, y1, x2, y2], t0: now, dur: R.DUR[k] }); sfxFx(k, x1, y1);
    if (k === 6) { setTimeout(() => { R.addScorch(x2, y2, true); if (onScreen(x2, y2)) shake = Math.min(0.35, shake + 0.2); }, R.DUR[6] * 0.25); } else if (k === 5) {} else if (k === 3 || k === 4) { R.addScorch(x1, y1, k === 4); if (k === 4 && onScreen(x1, y1)) shake = Math.min(0.3, shake + 0.16); }
    else if (k === 2 && Math.random() < 0.35) setTimeout(() => R.addScorch(x2, y2, false), R.DUR[2] * 0.85);
  }
  if (s.v) { const bin = atob(s.v); for (let i = 0; i < N * N; i++) { visible[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1; if (visible[i]) explored[i] = 1; } drawFog(); }
  if (s.msg) s.msg.forEach(t => toast(t));
  updateHud();
}
function drawFog() {
  const img = fogCtx.createImageData(N, N);
  for (let i = 0; i < N * N; i++) img.data[i * 4 + 3] = visible[i] ? 0 : explored[i] ? 120 : 235;
  fogCtx.putImageData(img, 0, 0);
}

// ================= camera (isometric) =================
let quality = 1;                                        // lowered automatically on slow phones
function resize() { dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2) * quality); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; clampCam(); }
addEventListener('resize', () => { resize(); });
// cam.x / cam.y: projected pixel at the top-left of the screen (zoom 1); cam.z: zoom
const toProj = (sx, sy) => ({ x: cam.x + sx / cam.z, y: cam.y + sy / cam.z });
const toWorld = (sx, sy) => { const p = toProj(sx, sy); return R.unproj(p.x, p.y); };
const toScreen = (x, y, z = 0) => { const p = R.proj(x, y, z); return { x: (p.x - cam.x) * cam.z, y: (p.y - cam.y) * cam.z }; };
function centerOn(x, y) { const p = R.proj(x, y); cam.x = p.x - W / cam.z / 2; cam.y = p.y - H / cam.z / 2; clampCam(); }
function clampCam() {
  const vw = W / cam.z, vh = H / cam.z;
  cam.x = Math.max(-N * R.HW - vw / 2, Math.min(N * R.HW - vw / 2, cam.x));
  cam.y = Math.max(-80 - vh / 2, Math.min(2 * N * R.HH + 40 - vh / 2, cam.y));
}
const onScreen = (x, y) => { const p = R.proj(x, y); return p.x > cam.x - 80 && p.x < cam.x + W / cam.z + 80 && p.y > cam.y - 60 && p.y < cam.y + H / cam.z + 140; };

// ================= render loop =================
const UNIT_H = { rifle: 0.55, rocket: 0.55, jeep: 0.55, tank: 0.7, heli: 1.9, bomber: 2.6 };
function frame(now) {
  if (!inGame) return;
  requestAnimationFrame(frame); adaptQuality(now);
  const s = cam.z * dpr, a = Math.min(1, (now - snapAt) / D.TICK);
  const shx = (Math.random() - 0.5) * shake * 40, shy = (Math.random() - 0.5) * shake * 40; shake *= 0.88; if (shake < 0.01) shake = 0;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = R.theme(map).bg; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(s, 0, 0, s, -(cam.x + shx) * s, -(cam.y + shy) * s);
  // ---- ground plane: terrain, scorch marks, placement, selection rings, markers, fog ----
  g.save(); R.groundTransform(g); g.imageSmoothingEnabled = true;
  g.drawImage(terrainCanvas, 0, 0, N, N); g.drawImage(R.scorchLayer(), 0, 0, N, N);
  const gx0 = cam.x - 120, gx1 = cam.x + W / cam.z + 120, gy0 = cam.y - 60, gy1 = cam.y + H / cam.z + 120;
  R.groundFx(g, map, now, (x, y) => { const p = R.proj(x, y); return p.x > gx0 && p.x < gx1 && p.y > gy0 && p.y < gy1; });
  g.restore();
  for (const b of blds.values()) { const sz = D.BUILDINGS[b.type].size; const p = R.proj(b.tx + sz / 2, b.ty + sz / 2); if (p.x > gx0 && p.x < gx1 + 80 && p.y > gy0 && p.y < gy1) { g.globalAlpha = 0.4 + 0.6 * b.prog; R.buildingShadow(g, b.type, b.tx, b.ty); g.globalAlpha = 1; } }
  g.save(); R.groundTransform(g);
  if (placing) drawPlacementGround();
  for (const u of units.values()) {
    u.rx = u.px + (u.x - u.px) * a; u.ry = u.py + (u.y - u.py) * a;
    if (sel.has(u.id)) { g.strokeStyle = '#7CFC9A'; g.lineWidth = 0.06; g.beginPath(); g.arc(u.rx, u.ry, D.UNITS[u.type].r + 0.15, 0, 7); g.stroke(); }
  }
  if (selB && blds.get(selB)) { const b = blds.get(selB), sz = D.BUILDINGS[b.type].size; g.strokeStyle = '#ffffff'; g.lineWidth = 0.06; g.setLineDash([0.25, 0.15]); g.strokeRect(b.tx - 0.05, b.ty - 0.05, sz + 0.1, sz + 0.1); g.setLineDash([]); }
  markers = markers.filter(m => now - m.t < 600);
  for (const m of markers) { const t = (now - m.t) / 600; g.strokeStyle = m.c; g.globalAlpha = 1 - t; g.lineWidth = 0.08; g.beginPath(); g.arc(m.x, m.y, 0.2 + t * 0.5, 0, 7); g.stroke(); g.globalAlpha = 1; }
  g.drawImage(fogCanvas, 0, 0, N, N);
  g.restore();
  // ---- upright objects, sorted back to front ----
  const vx0 = cam.x - 90, vx1 = cam.x + W / cam.z + 90, vy0 = cam.y - 40, vy1 = cam.y + H / cam.z + 160;
  const inView = (x, y) => { const p = R.proj(x, y); return p.x > vx0 && p.x < vx1 && p.y > vy0 && p.y < vy1; };
  const list = [];
  for (const p of R.props(map)) { if (!inView(p.x, p.y)) continue; const i = Math.floor(p.y) * N + Math.floor(p.x); if (!explored[i]) continue; list.push({ d: p.d, prop: p, dim: !visible[i] }); }
  for (const b of blds.values()) { const sz = D.BUILDINGS[b.type].size; if (inView(b.tx + sz / 2, b.ty + sz / 2)) list.push({ d: b.tx + b.ty + sz * 1.6, b }); }
  for (const u of units.values()) if (inView(u.rx, u.ry)) list.push({ d: u.rx + u.ry + (D.UNITS[u.type].air ? 1000 + D.UNITS[u.type].air : 0), u });   // aircraft above everything
  if (placing && placing.tx != null) { const sz = D.BUILDINGS[placing.type].size; list.push({ d: placing.tx + placing.ty + sz * 1.6, ghost: true }); }
  list.sort((p, q) => p.d - q.d);
  // trees and rocks turn see-through when a unit or building is behind them
  const behind = []; for (const u of units.values()) if (!D.UNITS[u.type].air) behind.push([R.proj(u.rx, u.ry, 0.25), u.rx + u.ry]);
  for (const b of blds.values()) { const sz = D.BUILDINGS[b.type].size; behind.push([R.proj(b.tx + sz / 2, b.ty + sz / 2, 0.4), b.tx + b.ty + sz]); }
  const hides = p => { if (p.kind === 'bush' || p.kind === 'snowbush' || p.kind === 'scrub') return false; const q = R.proj(p.x, p.y), w = 34 * p.s, h = (p.kind === 'rock' ? 40 : p.kind === 'cactus' ? 60 : 100) * p.s; for (const [pt, d] of behind) if (d < p.d && pt.x > q.x - w && pt.x < q.x + w && pt.y < q.y + 4 && pt.y > q.y - h) return true; return false; };
  for (const it of list) {
    if (it.prop) { R.drawProp(g, it.prop, hides(it.prop) ? 0.35 : it.dim ? 0.6 : 1, cam.z * dpr); }
    else if (it.b) R.building(g, it.b.type, it.b.o, it.b.tx, it.b.ty, it.b.prog, it.b.tang, now, it.b.lvl, it.b.up);
    else if (it.u) { const u = it.u; R.unit(g, u.type, u.o, u.rx, u.ry, lerpAng(u.pang, u.ang, a), lerpAng(u.ptang, u.tang, a), u.flash, (u.busy || D.UNITS[u.type].air) ? now : 0, u.id); }
    else if (it.ghost) { g.globalAlpha = 0.65; R.building(g, placing.type, me, placing.tx, placing.ty, 1, 0, now); g.globalAlpha = 1; }
  }
  // ---- health bars & effects on top ----
  for (const b of blds.values()) { const d = D.BUILDINGS[b.type], mh = D.stats(b.type, b.lvl).hp; if (b.hp < mh * 0.999 || selB === b.id) { const p = R.proj(b.tx + d.size / 2, b.ty + d.size / 2, R.BH[b.type] + 0.25); R.hpBar(g, p.x, p.y, 22 * d.size, b.hp / mh); } }
  for (const u of units.values()) { const ud = D.UNITS[u.type]; if (u.hp < ud.hp || sel.has(u.id)) { const p = R.proj(u.rx, u.ry, ud.air ? R.unitZ(u.type, now, u.id) + 0.55 : UNIT_H[u.type]); R.hpBar(g, p.x, p.y, u.type === 'tank' || u.type === 'bomber' ? 30 : 22, u.hp / ud.hp); } }
  effects = effects.filter(f => R.effect(g, f, now));
  g.setTransform(1, 0, 0, 1, 0, 0); R.grade(g, map, cv.width, cv.height);
  drawMinimap();
  if (selB) updateBuildingPanel();
}
// adaptive quality: if frames take too long for a few seconds, render at a slightly lower resolution
const perf = { last: 0, sum: 0, n: 0, since: 0 };
function adaptQuality(now) {
  if (perf.last) { const dt = now - perf.last; if (dt < 250) { perf.sum += dt; perf.n++; } }
  perf.last = now; if (!perf.since) perf.since = now;
  if (now - perf.since < 2500 || perf.n < 20) return;
  const avg = perf.sum / perf.n; perf.sum = perf.n = 0; perf.since = now;
  if (avg > 26 && quality > 0.55) { quality = Math.max(0.5, quality - 0.15); resize(); }
  else if (avg < 17.5 && quality < 1) { quality = Math.min(1, quality + 0.1); resize(); }
}
function lerpAng(p, q, a) { let d = q - p; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return p + d * a; }
function drawMinimap() {
  const k = mini.width / N; mg.setTransform(1, 0, 0, 1, 0, 0); mg.imageSmoothingEnabled = false;
  mg.drawImage(miniBase, 0, 0, mini.width, mini.height);
  for (const b of blds.values()) { mg.fillStyle = D.COLORS[b.o]; const s = D.BUILDINGS[b.type].size; mg.fillRect(b.tx * k, b.ty * k, s * k + 1, s * k + 1); }
  for (const u of units.values()) { mg.fillStyle = u.o === me ? D.COLORS_LIGHT[u.o] : D.COLORS[u.o]; mg.fillRect(u.x * k - 1, u.y * k - 1, 3, 3); }
  mg.imageSmoothingEnabled = true; mg.drawImage(fogCanvas, 0, 0, mini.width, mini.height);
  const c = [toWorld(0, 0), toWorld(W, 0), toWorld(W, H), toWorld(0, H)];        // the visible area is a diamond on the map
  mg.strokeStyle = '#fff'; mg.lineWidth = 1.5; mg.beginPath(); c.forEach((p, i) => (i ? mg.lineTo(p.x * k, p.y * k) : mg.moveTo(p.x * k, p.y * k))); mg.closePath(); mg.stroke();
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
  if (!mine.some(b => b.prog >= 1 && Math.hypot(b.tx + D.BUILDINGS[b.type].size / 2 - cx, b.ty + D.BUILDINGS[b.type].size / 2 - cy) <= D.BUILD_RADIUS + (b.type === 'hq' ? 1 + D.stats('hq', b.lvl).radius : 0))) return 'Too far from your base';
  return null;
}
function drawPlacementGround() {                                   // drawn inside the ground transform (tile units)
  const d = D.BUILDINGS[placing.type];
  g.fillStyle = 'rgba(255,255,255,.07)';
  for (const b of blds.values()) if (b.o === me && b.prog >= 1) { const s = D.BUILDINGS[b.type].size; g.beginPath(); g.arc(b.tx + s / 2, b.ty + s / 2, D.BUILD_RADIUS + (b.type === 'hq' ? 1 + D.stats('hq', b.lvl).radius : 0), 0, 7); g.fill(); }
  if (d.onOil) for (const o of map.oil) { g.strokeStyle = 'rgba(255,210,90,.8)'; g.lineWidth = 0.08; g.setLineDash([0.2, 0.12]); g.strokeRect(o.x, o.y, 2, 2); g.setLineDash([]); }
  if (placing.tx == null) return;
  placing.err = placeCheck(placing.type, placing.tx, placing.ty);
  g.fillStyle = placing.err ? 'rgba(239,68,68,.45)' : 'rgba(74,222,128,.4)'; g.fillRect(placing.tx, placing.ty, d.size, d.size);
  g.strokeStyle = placing.err ? '#ef4444' : '#4ade80'; g.lineWidth = 0.06; g.strokeRect(placing.tx, placing.ty, d.size, d.size);
}
// ================= HUD =================
function updateHud() {
  $('money').textContent = '$' + stats[0] + '  +' + stats[3] + '/s';
  $('power').textContent = '⚡ ' + stats[1] + ' / ' + stats[2]; $('power').classList.toggle('low', stats[2] > stats[1]);
  if (!placing && !selB && !sel.size) refreshBuildAvailability();
}
function iconCanvas(drawFn) { const c = document.createElement('canvas'); c.width = c.height = 80; const x = c.getContext('2d'); drawFn(x); return c; }
function buildingIcon(type) { return iconCanvas(x => { const s = D.BUILDINGS[type].size, left = -s * R.HW, right = s * R.HW, top = -(R.BH[type] + 0.25) * R.ZH, bot = 2 * s * R.HH + 4; const k = Math.min(76 / (right - left), 76 / (bot - top)); x.translate(40 - k * (left + right) / 2, 40 - k * (top + bot) / 2); x.scale(k, k); R.building(x, type, me, 0, 0, 1, 0.5, 1500); }); }
function unitIcon(type) { return iconCanvas(x => { const k = { tank: 1.45, jeep: 1.6, heli: 1.25, bomber: 0.72 }[type] || 2.6, z = D.UNITS[type].air || 0; x.translate(40, 46 + z * R.ZH * k); x.scale(k, k); R.unit(x, type, me, 0, 0, 0.35, 0.35, 0, 1000, 0); }); }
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
  info(buildingInfo(b));
  if (b.o === me && d.trains && b.prog >= 1) for (const ut of d.trains) {
    const u = D.UNITS[ut]; const t = tile(unitIcon(ut), u.name, u.cost, () => { cmd({ k: 'train', bid: b.id, unit: ut }); sfx('click'); });
    t.dataset.unit = ut; const q = document.createElement('span'); q.className = 'q hide'; t.append(q); const p = document.createElement('span'); p.className = 'prog hide'; p.append(document.createElement('i')); t.append(p); bar.append(t);
  }
  if (b.o === me && d.trains && b.prog >= 1) bar.append(wide('↶ Cancel last', () => cmd({ k: 'cancel', bid: b.id })));
  if (b.o === me && b.prog >= 1) { const ub = wide('', () => { const bb = blds.get(selB); if (!bb || bb.up >= 0 || bb.lvl >= D.UPGRADE.max) return; cmd({ k: 'upgrade', bid: bb.id }); sfx('click'); }); ub.id = 'upBtn'; bar.append(ub); }
  if (b.o === me && b.type !== 'hq') bar.append(wide('💲 Sell', () => { if (confirm(`Sell ${d.name} for half its price?`)) { cmd({ k: 'sell', bid: b.id }); selB = null; buildBar(); } }));
  bar.append(wide('✕ Close', () => { selB = null; buildBar(); }));
  panelSig = ''; updateBuildingPanel();
}
function buildingInfo(b) {
  const d = D.BUILDINGS[b.type], st = D.stats(b.type, b.lvl), parts = [`${d.name} · Lv ${b.lvl}${'★'.repeat(b.lvl - 1)}`, `${Math.ceil(b.hp)}/${st.hp} HP`];
  if (b.prog < 1) parts.push(`building ${Math.round(b.prog * 100)}%`);
  if (st.power) parts.push(`⚡${st.power > 0 ? '+' : ''}${st.power}`); if (st.income) parts.push(`+$${st.income}/s`);
  if (d.trains && b.lvl > 1) parts.push(`train ×${st.speed.toFixed(2)}`); if (st.dmg) parts.push(`dmg ${st.dmg} · range ${st.range}`);
  if (b.o === me && b.prog >= 1 && b.lvl < D.UPGRADE.max && b.up < 0) {                       // what the next level gives
    const nx = D.stats(b.type, b.lvl + 1), gain = [];
    if (nx.income !== st.income) gain.push(`$${st.income}→${nx.income}/s`); if (nx.power !== st.power && nx.power > 0) gain.push(`⚡${st.power}→${nx.power}`);
    if (d.trains) gain.push(`faster training`); if (nx.dmg) gain.push(`dmg ${st.dmg}→${nx.dmg}`); if (b.type === 'hq') gain.push('bigger build area'); gain.push(`HP ${st.hp}→${nx.hp}`);
    parts.push('Next: ' + gain.join(', '));
  }
  return parts.join(' — ');
}
function updateBuildingPanel() {
  const b = blds.get(selB); if (!b) return;
  const sig = b.queue.join() + '|' + Math.round(b.qp * 20) + '|' + stats[0] + '|' + Math.round(b.hp) + '|' + b.prog + '|' + b.lvl + '|' + Math.round(b.up * 50);
  if (sig === panelSig) return; panelSig = sig;
  const d = D.BUILDINGS[b.type];
  if (b.o === me && d.trains && b.prog >= 1 && !$('bar').querySelector('.tile[data-unit]')) return buildingPanel();
  if (b.o === me && b.prog >= 1 && !$('upBtn')) return buildingPanel();
  info(buildingInfo(b));
  const ub = $('upBtn');
  if (ub) {
    if (b.up >= 0) { ub.textContent = `⬆ Upgrading ${Math.round(b.up * 100)}%`; ub.classList.add('dis'); ub.classList.remove('on'); }
    else if (b.lvl >= D.UPGRADE.max) { ub.textContent = '★ Max level'; ub.classList.add('dis'); ub.classList.remove('on'); }
    else { const cost = D.UPGRADE.cost[b.type][b.lvl - 1]; ub.textContent = `⬆ Upgrade to Lv ${b.lvl + 1} · $${cost}`; ub.classList.toggle('dis', stats[0] < cost); ub.classList.toggle('on', stats[0] >= cost); }
  }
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
    const [a, b] = [...ptrs.values()]; gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: cam.z, mid: toProj((a.x + b.x) / 2, (a.y + b.y) / 2) };
  }
});
cv.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!gesture) return;
  if (gesture.kind === 'tap' && Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) > 9) { gesture.kind = 'pan'; clearTimeout(gesture.lp); }
  if (gesture.kind === 'pan') { cam.x = gesture.cx - (e.clientX - gesture.sx) / cam.z; cam.y = gesture.cy - (e.clientY - gesture.sy) / cam.z; clampCam(); }
  else if (gesture.kind === 'box') updateBox(e.clientX, e.clientY);
  else if (gesture.kind === 'pinch' && ptrs.size === 2) {
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    cam.z = Math.max(0.55, Math.min(2.6, gesture.z0 * d / gesture.d0));
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; cam.x = gesture.mid.x - mx / cam.z; cam.y = gesture.mid.y - my / cam.z; clampCam();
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
cv.addEventListener('wheel', e => { e.preventDefault(); const p = toProj(e.clientX, e.clientY); cam.z = Math.max(0.55, Math.min(2.6, cam.z * (e.deltaY > 0 ? 0.9 : 1.1))); cam.x = p.x - e.clientX / cam.z; cam.y = p.y - e.clientY / cam.z; clampCam(); }, { passive: false });
addEventListener('keydown', e => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (k && inGame) { cam.x += k[0] * 60 / cam.z; cam.y += k[1] * 60 / cam.z; clampCam(); } if (e.key === 'Escape') { sel.clear(); selB = null; placing = null; buildBar(); } });
function updateBox(x, y) { const b = $('selBox'), sx = gesture.sx, sy = gesture.sy; Object.assign(b.style, { left: Math.min(x, sx) + 'px', top: Math.min(y, sy) + 'px', width: Math.abs(x - sx) + 'px', height: Math.abs(y - sy) + 'px' }); b.classList.remove('hide'); }
function finishBox(x, y) {
  $('selBox').classList.add('hide');
  const x0 = Math.min(x, gesture.sx), x1 = Math.max(x, gesture.sx), y0 = Math.min(y, gesture.sy), y1 = Math.max(y, gesture.sy);
  const picked = [...units.values()].filter(u => { if (u.o !== me) return false; const p = toScreen(u.rx ?? u.x, u.ry ?? u.y, (D.UNITS[u.type].air || 0) + 0.25); return p.x >= x0 - 8 && p.x <= x1 + 8 && p.y >= y0 - 8 && p.y <= y1 + 8; });
  if (picked.length) { sel = new Set(picked.map(u => u.id)); selB = null; sfx('select'); } else if (Math.hypot(x - gesture.sx, y - gesture.sy) < 12) onTap(x, y);
  buildBar();
}
function entityAt(sx, sy) {
  let best = null, bd = 1e9;
  for (const u of units.values()) {
    const p = toScreen(u.rx ?? u.x, u.ry ?? u.y, (D.UNITS[u.type].air || 0) + 0.25), d = Math.hypot(sx - p.x, sy - p.y), r = Math.max(22, (D.UNITS[u.type].r + 0.2) * R.HW * 1.6 * cam.z);
    if (d < r && d < bd) { bd = d; best = { u }; }
  }
  if (best) return best;
  const P = toProj(sx, sy);
  for (const b of [...blds.values()].sort((p, q) => (q.tx + q.ty) - (p.tx + p.ty))) {         // front-most building first
    const sz = D.BUILDINGS[b.type].size;
    for (let h = 0; h <= R.BH[b.type]; h += 0.15) { const w = R.unproj(P.x, P.y + h * R.ZH); if (w.x >= b.tx && w.x < b.tx + sz && w.y >= b.ty && w.y < b.ty + sz) return { b }; }
  }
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
  const hit = entityAt(sx, sy);
  if (hit && hit.u && hit.u.o === me) {
    const u = hit.u;
    if (now - lastTap.t < 380 && lastTap.type === u.type) {               // double tap → all of this type on screen
      sel = new Set([...units.values()].filter(v => { if (v.o !== me || v.type !== u.type) return false; const p = toScreen(v.x, v.y); return p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H; }).map(v => v.id));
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
  if (!ac || muted) return; if (!onScreen(x, y)) return;
  const now = performance.now(); if (now - sfxBudget.t > 100) { sfxBudget.t = now; sfxBudget.n = 0; } if (++sfxBudget.n > 4) return;
  if (k === 6) { tone(1400, 380, 0.45, 0.05, 'sine'); setTimeout(() => noise(1.1, 0.7, 180), 470); return; }
  if (k === 5) { tone(500, 1000, 0.25, 0.1, 'triangle'); setTimeout(() => tone(750, 1500, 0.3, 0.1, 'triangle'), 150); return; }
  if (k === 0) noise(0.06, 0.12, 3000); else if (k === 1) noise(0.35, 0.18, 900); else if (k === 2) noise(0.25, 0.3, 500); else if (k === 3) noise(0.4, 0.35, 400); else noise(0.9, 0.6, 220);
}
function sfx(n) {
  if (n === 'click') tone(900, 600, 0.05, 0.08); else if (n === 'select') tone(600, 900, 0.07, 0.07, 'triangle'); else if (n === 'order') tone(500, 750, 0.09, 0.08, 'triangle');
  else if (n === 'win') { tone(400, 800, 0.4, 0.15, 'triangle'); setTimeout(() => tone(600, 1200, 0.5, 0.15, 'triangle'), 250); } else if (n === 'lose') tone(400, 120, 0.9, 0.15, 'sawtooth');
}

// ================= voice chat (WebRTC, audio goes directly between the two players) =================
const Voice = (() => {
  let pc = null, mic = null, on = false, ice = null, makingOffer = false, ignoreOffer = false, friendMuted = false, meter = null;
  const audioEl = document.createElement('audio'); audioEl.autoplay = true; audioEl.setAttribute('playsinline', ''); document.body.append(audioEl);
  const supported = !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const friendOnline = () => lobby && lobby.players.some((p, i) => i !== me && p && !p.bot && p.online);
  const polite = () => me === 1;
  async function iceServers() { if (!ice) { try { ice = (await (await fetch('/config.json')).json()).ice; } catch (e) {} if (!ice) ice = [{ urls: 'stun:stun.l.google.com:19302' }]; } return ice; }
  async function ensurePc() {
    if (pc) return pc;
    const p = new RTCPeerConnection({ iceServers: await iceServers() });
    if (pc) { p.close(); return pc; }                                     // created meanwhile
    pc = p;
    p.onicecandidate = e => { if (e.candidate) sendMsg({ t: 'rtc', d: { c: e.candidate } }); };
    p.onnegotiationneeded = async () => { try { makingOffer = true; await p.setLocalDescription(); sendMsg({ t: 'rtc', d: { sdp: p.localDescription } }); } catch (e) { console.warn(e); } finally { makingOffer = false; } };
    p.ontrack = e => { audioEl.srcObject = e.streams[0] || new MediaStream([e.track]); audioEl.muted = friendMuted; audioEl.play().catch(() => {}); startMeter(audioEl.srcObject); };
    p.onconnectionstatechange = () => { if (p.connectionState === 'failed') { try { p.restartIce(); } catch (e) {} } ui(); };
    if (on && mic) mic.getTracks().forEach(t => p.addTrack(t, mic));
    return p;
  }
  function close() { if (pc) { try { pc.close(); } catch (e) {} pc = null; } if (meter) { meter.stop(); meter = null; } ui(); }
  async function signal(d) {
    if (!d) return;
    if ('ptt' in d) return onPtt(d.ptt);
    const p = await ensurePc();
    try {
      if (d.sdp) {
        const collision = d.sdp.type === 'offer' && (makingOffer || p.signalingState !== 'stable');
        ignoreOffer = !polite() && collision; if (ignoreOffer) return;
        await p.setRemoteDescription(d.sdp);
        if (d.sdp.type === 'offer') { await p.setLocalDescription(); sendMsg({ t: 'rtc', d: { sdp: p.localDescription } }); }
      } else if (d.c) { try { await p.addIceCandidate(d.c); } catch (e) { if (!ignoreOffer) console.warn(e); } }
    } catch (e) { console.warn('voice', e); }
  }
  // ---- walkie-talkie: hold the button to talk ----
  let holding = false, arming = null, friendTalking = false;
  async function armMic() {                       // first press asks for the microphone and connects
    if (mic) return true;
    if (!arming) arming = (async () => {
      try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
      catch (e) { toast('Microphone blocked – allow microphone access for Telegram'); return false; }
      mic.getTracks().forEach(t => (t.enabled = false));
      const p = await ensurePc(); if (!p.getSenders().some(s => s.track)) mic.getTracks().forEach(t => p.addTrack(t, mic));
      return true;
    })();
    const ok = await arming; if (!ok) arming = null; return ok;
  }
  async function pressDown() {
    audioUnlock(); audioEl.play().catch(() => {});
    if (!supported) return toast('Voice chat is not supported on this device');
    if (!friendOnline()) return toast('Walkie-talkie works when your friend is in the room');
    holding = true; ui();
    const first = !mic; const ok = await armMic(); if (!ok) { holding = false; ui(); return; }
    if (first && pc && pc.connectionState !== 'connected') toast('📻 Connecting radio… keep holding');
    if (!holding) return;                          // released while the mic was starting
    on = true; mic.getTracks().forEach(t => (t.enabled = true));
    radioClick(true); sendMsg({ t: 'rtc', d: { ptt: 1 } });
    if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('medium');
    ui();
  }
  function pressUp() {
    if (!holding) return; holding = false;
    if (on) { on = false; if (mic) mic.getTracks().forEach(t => (t.enabled = false)); radioClick(false); sendMsg({ t: 'rtc', d: { ptt: 0 } }); }
    ui();
  }
  function radioClick(start) {                    // short squelch burst + beep, like a real walkie-talkie
    if (!ac || muted) return; noise(0.12, 0.12, 2400, 1.5); tone(start ? 1250 : 900, start ? 1250 : 700, 0.07, 0.06, 'square');
  }
  function bindPtt(el) {
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); pressDown(); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, e => { e.preventDefault(); pressUp(); });
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
  addEventListener('keydown', e => { if ((e.key === 'v' || e.key === 'V') && !e.repeat) pressDown(); });     // desktop: hold V
  addEventListener('keyup', e => { if (e.key === 'v' || e.key === 'V') pressUp(); });
  addEventListener('blur', pressUp);
  function onPtt(v) {
    friendTalking = !!v; if (!friendMuted) radioClick(friendTalking);
    const friend = lobby && lobby.players.find((p, i) => i !== me && p); const name = friend ? friend.name : 'Friend';
    $('talkTag').textContent = '📻 ' + name + ' is talking…'; $('talkTag').classList.toggle('hide', !friendTalking || friendMuted);
  }
  function peerChanged() {
    if (!friendOnline()) { close(); pressUp(); onPtt(0); }
    else if (on && !pc) ensurePc();
    ui();
  }
  function startMeter(stream) {                                          // light up when the friend speaks
    if (meter) meter.stop();
    try {
      if (!ac || ac.state !== 'running') { meter = null; return; } const src = ac.createMediaStreamSource(stream), an = ac.createAnalyser(); an.fftSize = 512; src.connect(an);
      const buf = new Uint8Array(an.fftSize); let alive = true;
      const tick = () => { if (!alive) return; an.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128)); const talking = peak > 14 && !friendMuted;
        $('vs').classList.toggle('speaking', talking); const sl = document.querySelector('#slots .slot:nth-child(' + (2 - me) + ')'); if (sl) sl.classList.toggle('speaking', talking); setTimeout(tick, 120); };
      tick(); meter = { stop() { alive = false; try { src.disconnect(); } catch (e) {} } };
    } catch (e) {}
  }
  function ui() {
    const show = friendOnline() && supported;
    $('pttBtn').classList.toggle('hide', !show); $('voiceRow').classList.toggle('hide', !show); $('muteFriendBtn').classList.toggle('hide', !show);
    for (const el of [$('pttBtn'), $('pttLobby')]) { el.classList.toggle('on', on); el.classList.toggle('wait', holding && !on); }
    $('pttLobby').textContent = on ? '📻 Talking… release to stop' : holding ? '📻 Connecting radio…' : '📻 Hold to talk';
    $('pttBtn').lastChild.textContent = on ? 'TALK' : 'HOLD';
    $('muteFriendBtn').textContent = friendMuted ? '🔇 Unmute friend' : '🔈 Mute friend';
  }
  bindPtt($('pttBtn')); bindPtt($('pttLobby'));
  // browsers only play sound after a touch: resume the friend's voice on the next tap anywhere
  addEventListener('pointerdown', () => { if (audioEl.srcObject && audioEl.paused) audioEl.play().catch(() => {}); if (meter === null && audioEl.srcObject) startMeter(audioEl.srcObject); }, true);
  async function stats() { if (!pc) return null; let rx = 0, tx = 0; (await pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'audio') rx += r.bytesReceived || 0; if (r.type === 'outbound-rtp' && r.kind === 'audio') tx += r.bytesSent || 0; }); return { rx, tx, playing: !audioEl.paused }; }
  $('muteFriendBtn').onclick = () => { friendMuted = !friendMuted; audioEl.muted = friendMuted; ui(); onPtt(friendTalking); };
  return { signal, pressDown, pressUp, peerChanged, stats, state: () => ({ on, holding, pc: pc && pc.connectionState }) };
})();
