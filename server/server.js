// Jungle Front – online 1v1 RTS server for a Telegram Mini App. Node 18+, no npm packages.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const D = require('../shared/defs');
const { Game } = require('./game');
const { Bot } = require('./ai');
const { catalog, MAP_IDS } = require('./map');
const MAP_CATALOG = JSON.stringify(catalog());

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.PORT || 8080;
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const BOT_USERNAME = process.env.BOT_USERNAME || '';
const APP_NAME = process.env.APP_NAME || 'play';
const RECONNECT_GRACE = 60000;
// Voice chat: STUN is enough for most networks; set TURN_URL/TURN_USER/TURN_PASS for strict mobile networks.
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
if (process.env.TURN_URL) ICE.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER || '', credential: process.env.TURN_PASS || '' });                       // a player who drops has 60 s to come back

// ---------- static files ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/config.json') { res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' }); return res.end(JSON.stringify({ bot: BOT_USERNAME, app: APP_NAME, ice: ICE })); }
  if (url.pathname === '/maps.json') { res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'public, max-age=300' }); return res.end(MAP_CATALOG); }
  if (url.pathname === '/health') { res.writeHead(200); return res.end('ok ' + rooms.size); }
  let base = path.join(ROOT, 'web'), rel = url.pathname === '/' ? 'index.html' : url.pathname;
  if (rel.startsWith('/shared/') || rel.startsWith('/web/shared/')) { base = path.join(ROOT, 'shared'); rel = rel.slice(8); }
  const file = path.join(base, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!file.startsWith(base)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(buf);
  });
});

// ---------- minimal WebSocket (RFC 6455), text frames ----------
function wsAccept(req, socket) {
  const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  socket.setNoDelay(true);
  const ws = { socket, open: true, onmessage: null, onclose: null }; let buf = Buffer.alloc(0), frag = [];
  socket.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 128, op = buf[0] & 15, masked = buf[1] & 128; let len = buf[1] & 127, o = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); o = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); o = 10; }
      if (len > 1 << 16) return socket.destroy();
      const need = o + (masked ? 4 : 0) + len; if (buf.length < need) return;
      let p = Buffer.from(buf.subarray(o + (masked ? 4 : 0), need)); if (masked) { const mk = buf.subarray(o, o + 4); for (let i = 0; i < p.length; i++) p[i] ^= mk[i & 3]; }
      buf = buf.subarray(need);
      if (op === 8) return wsClose(ws);
      if (op === 9) { wsFrame(ws, 10, p); continue; }
      if (op === 1 || op === 0 || op === 2) { frag.push(p); if (fin) { const m = Buffer.concat(frag).toString('utf8'); frag = []; if (ws.onmessage) try { ws.onmessage(m); } catch (e) { console.error(e); } } }
    }
  });
  socket.on('close', () => wsClose(ws)); socket.on('error', () => wsClose(ws));
  return ws;
}
function wsFrame(ws, op, data) {
  if (!ws.open) return; const n = data.length; let h;
  if (n < 126) h = Buffer.from([128 | op, n]); else if (n < 65536) { h = Buffer.alloc(4); h[0] = 128 | op; h[1] = 126; h.writeUInt16BE(n, 2); } else { h = Buffer.alloc(10); h[0] = 128 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); }
  ws.socket.write(Buffer.concat([h, data]));
}
const send = (ws, obj) => ws && wsFrame(ws, 1, Buffer.from(JSON.stringify(obj)));
function wsClose(ws) { if (!ws.open) return; ws.open = false; try { ws.socket.end(); } catch (e) {} if (ws.onclose) ws.onclose(); }

// ---------- Telegram identity ----------
function telegramUser(initData) {
  if (!initData) return null;
  const p = new URLSearchParams(initData), hash = p.get('hash'); p.delete('hash');
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => k + '=' + v).join('\n');
  if (BOT_TOKEN) { const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest(); if (crypto.createHmac('sha256', secret).update(check).digest('hex') !== hash) return null; }
  try { return JSON.parse(p.get('user')); } catch (e) { return null; }
}

// ---------- player ratings (leaderboard) ----------
// Stored in Upstash Redis when UPSTASH_REDIS_REST_URL/TOKEN are set (survives restarts), otherwise in a local JSON file.
const Store = (() => {
  const RURL = process.env.UPSTASH_REDIS_REST_URL, RTOK = process.env.UPSTASH_REDIS_REST_TOKEN;
  const FILE = path.join(process.env.DATA_DIR || path.join(ROOT, 'data'), 'players.json');
  const players = new Map();
  const redis = async cmd => { const r = await fetch(RURL, { method: 'POST', headers: { Authorization: 'Bearer ' + RTOK, 'content-type': 'application/json' }, body: JSON.stringify(cmd) }); const j = await r.json(); if (j.error) throw new Error(j.error); return j.result; };
  async function load() {
    try {
      if (RURL && RTOK) { const a = (await redis(['HGETALL', 'jf:players'])) || []; for (let i = 0; i < a.length; i += 2) players.set(a[i], JSON.parse(a[i + 1])); }
      else if (fs.existsSync(FILE)) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(FILE, 'utf8')))) players.set(k, v);
      console.log(`leaderboard: ${players.size} players loaded (${RURL ? 'Upstash Redis' : 'local file'})`);
    } catch (e) { console.error('leaderboard load failed:', e.message); }
  }
  let t = null;
  function save(uid) {
    const p = players.get(uid); if (!p) return;
    if (RURL && RTOK) redis(['HSET', 'jf:players', uid, JSON.stringify(p)]).catch(e => console.error('leaderboard save failed:', e.message));
    else { clearTimeout(t); t = setTimeout(() => { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(Object.fromEntries(players))); } catch (e) {} }, 500); }
  }
  const peek = uid => players.get(uid) || { rating: 1000, w: 0, l: 0 };
  function get(uid, name) { let p = players.get(uid); if (!p) { p = { name, rating: 1000, w: 0, l: 0 }; players.set(uid, p); } if (name) p.name = name; return p; }
  const ranked = () => [...players.entries()].filter(([, p]) => p.w + p.l > 0).sort((a, b) => b[1].rating - a[1].rating || b[1].w - a[1].w);
  function top(uid, n = 30) { const list = ranked(); return { list: list.slice(0, n).map(([u, p], i) => ({ rank: i + 1, name: p.name, rating: p.rating, w: p.w, l: p.l, me: u === uid })), you: { ...peek(uid), rank: list.findIndex(([u]) => u === uid) + 1 || null, total: list.length } }; }
  return { load, save, get, peek, top };
})();
Store.load();
function rateMatch(r, g) {                                     // Elo, only for matches between two real players lasting 30 s+
  if (!r.slots.every(p => p && !p.bot) || g.tick < 300) return null;
  const W = r.slots[g.over.winner], L = r.slots[1 - g.over.winner], pw = Store.get(W.uid, W.name), pl = Store.get(L.uid, L.name);
  const k = pw.w + pw.l < 10 ? 40 : 28, exp = 1 / (1 + Math.pow(10, (pl.rating - pw.rating) / 400)), d = Math.max(4, Math.round(k * (1 - exp)));
  pw.rating += d; pl.rating = Math.max(100, pl.rating - d); pw.w++; pl.l++; Store.save(W.uid); Store.save(L.uid);
  const out = [0, 0]; out[g.over.winner] = d; out[1 - g.over.winner] = -d; return out;
}

// ---------- matchmaking ----------
const queue = [];                                               // players waiting for a random opponent
function onlineCount() { let n = 0; for (const r of rooms.values()) for (const p of r.slots) if (p && !p.bot && p.ws && p.ws.open) n++; return n; }
function queueInfo() { for (const e of queue) send(e.pl.ws, { t: 'queue', searching: true, waiting: queue.length, online: onlineCount() }); }
function queueRemove(pl) { const i = queue.findIndex(e => e.pl === pl); if (i >= 0) { queue.splice(i, 1); queueInfo(); return true; } return false; }
function tryMatch() {
  for (let i = queue.length - 1; i >= 0; i--) if (!(queue[i].pl.ws && queue[i].pl.ws.open)) queue.splice(i, 1);
  while (queue.length >= 2) {
    // prefer the closest rating among the first few waiting players
    const a = queue.shift(); let bi = 0, best = 1e9;
    for (let i = 0; i < Math.min(queue.length, 8); i++) { const d = Math.abs(Store.peek(queue[i].pl.uid).rating - Store.peek(a.pl.uid).rating); if (d < best) { best = d; bi = i; } }
    const b = queue.splice(bi, 1)[0];
    const code = 'M' + crypto.randomBytes(3).toString('hex').toUpperCase(), pool = MAP_IDS.filter(id => id !== 'random');
    rooms.set(code, { code, slots: [null, null], state: 'lobby', mapId: pool[(Math.random() * pool.length) | 0], matched: true });
    for (const [x, y] of [[a, b], [b, a]]) send(x.pl.ws, { t: 'matched', room: code, opp: y.pl.name, rating: Store.peek(y.pl.uid).rating });
    console.log(`matched ${a.pl.name} vs ${b.pl.name} in ${code}`);
    setTimeout(() => { const r = rooms.get(code); if (r && r.state === 'lobby' && r.slots.filter(Boolean).length < 2) { r.slots.forEach(p => p && send(p.ws, { t: 'toast', text: 'Opponent did not join – try Find opponent again' })); } }, 30000);
  }
  queueInfo();
}

// ---------- rooms ----------
// room: { code, slots: [player|null, player|null], state: 'lobby'|'game'|'over', game, bot, timer }
const rooms = new Map();
function lobbyInfo(r) {
  return { t: 'lobby', room: r.code, state: r.state, map: r.mapId || 'valley', matched: !!r.matched, players: r.slots.map(p => p && { name: p.name, ready: !!p.ready, online: !!(p.ws && p.ws.open), bot: !!p.bot, rating: p.bot ? null : Store.peek(p.uid).rating }) };
}
function broadcastLobby(r) { r.slots.forEach((p, i) => p && !p.bot && send(p.ws, { ...lobbyInfo(r), you: i })); }

function startGame(r) {
  r.state = 'game'; r.seed = (Math.random() * 1e9) | 0;
  r.game = new Game(r.seed, r.slots.map(p => p.name), r.mapId || 'valley');
  r.bots = r.slots.map((p, i) => (p.bot || process.env.DEV_AUTOPILOT ? new Bot(r.game, i, p.level || 1) : null));   // DEV_AUTOPILOT: testing only
  r.slots.forEach((p, i) => { if (!p.bot) sendStart(r, i); });
  r.timer = setInterval(() => tickRoom(r), +process.env.DEV_TICK || D.TICK);
  console.log(`[${r.code}] match started: ${r.slots.map(p => p.name).join(' vs ')}`);
}
function sendStart(r, i) {
  const g = r.game, p = r.slots[i];
  send(p.ws, { t: 'start', you: i, names: r.slots.map(s => s.name), map: { tiles: Buffer.from(g.map.tiles).toString('base64'), oil: g.map.oil, bases: g.map.bases, seed: g.map.seed, id: g.map.id, name: g.map.name, theme: g.map.theme } });
}
function tickRoom(r) {
  const g = r.game;
  try {
    r.bots.forEach(b => b && b.think()); g.step();
    r.slots.forEach((p, i) => { if (!p.bot && p.ws && p.ws.open) send(p.ws, g.snapshot(i)); else if (!p.bot) g.players[i].msgs = []; });
    // a player who left for too long loses
    r.slots.forEach((p, i) => { if (!p.bot && !(p.ws && p.ws.open) && Date.now() - p.leftAt > RECONNECT_GRACE && !g.over) g.over = { winner: 1 - i, reason: 'left' }; });
  } catch (e) { console.error('tick error', e); }
  if (g.over) {
    clearInterval(r.timer); r.timer = null; r.state = 'over';
    const delta = rateMatch(r, g);
    r.slots.forEach((p, i) => { if (p) p.ready = false; if (p && !p.bot) send(p.ws, { t: 'over', winner: g.over.winner, reason: g.over.reason, you: i, time: Math.round(g.tick / 10), delta: delta && delta[i], rating: Store.peek(p.uid).rating }); });
    console.log(`[${r.code}] match over: winner ${r.slots[g.over.winner].name} (${g.over.reason})`);
    broadcastLobby(r);
  }
}
function endRoomIfEmpty(r) {
  const humans = r.slots.filter(p => p && !p.bot);
  if (humans.every(p => !(p.ws && p.ws.open))) {
    setTimeout(() => { if (r.slots.filter(p => p && !p.bot).every(p => !(p.ws && p.ws.open) && Date.now() - p.leftAt >= RECONNECT_GRACE - 100)) { if (r.timer) clearInterval(r.timer); rooms.delete(r.code); } }, RECONNECT_GRACE);
  }
}

server.on('upgrade', (req, socket) => {
  if (new URL(req.url, 'http://x').pathname !== '/ws') return socket.destroy();
  const ws = wsAccept(req, socket); let me = null, room = null;
  ws.onmessage = raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!me) {
      if (m.t !== 'hello') return;
      const tg = telegramUser(m.initData); if (BOT_TOKEN && !tg) { send(ws, { t: 'error', text: 'Please open the game from Telegram.' }); return wsClose(ws); }
      const uid = tg ? 'tg' + tg.id : 'web_' + String(m.uid || '').slice(0, 40);
      const name = ((tg && (tg.first_name || tg.username)) || String(m.name || 'Player')).slice(0, 20);
      const code = String(m.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || crypto.randomBytes(3).toString('hex').toUpperCase();
      room = rooms.get(code);
      if (!room) { room = { code, slots: [null, null], state: 'lobby' }; rooms.set(code, room); }
      let slot = room.slots.findIndex(p => p && p.uid === uid);
      if (slot < 0) {
        slot = room.slots.findIndex(p => !p || p.bot && room.state !== 'game');
        if (slot < 0) { send(ws, { t: 'error', text: 'This room is full. Ask your friend for a new invite.' }); return wsClose(ws); }
        room.slots[slot] = { uid, name, ws: null, ready: false };
      }
      me = room.slots[slot]; me.name = name;
      if (me.ws && me.ws !== ws) { const old = me.ws; me.ws = null; wsClose(old); }
      me.ws = ws; me.slot = slot;
      broadcastLobby(room);
      if (room.state === 'game') sendStart(room, slot);              // reconnect into a running match
      return;
    }
    const r = room, i = me.slot;
    switch (m.t) {
      case 'ready':
        if (r.state === 'game') return;
        me.ready = !!m.on; if (r.state === 'over') r.state = 'lobby';
        if (r.slots.every(p => p && (p.ready || p.bot))) startGame(r); else broadcastLobby(r);
        break;
      case 'bot': {                                                    // play against the computer
        if (r.state === 'game') return;
        const other = 1 - i; if (r.slots[other] && !r.slots[other].bot && r.slots[other].ws && r.slots[other].ws.open) return send(ws, { t: 'toast', text: 'Your friend is already here – press Ready!' });
        r.slots[other] = { bot: true, name: 'Computer', level: m.level === 2 ? 2 : 1, ready: true };
        me.ready = true; startGame(r); break;
      }
      case 'map':                                                      // choose the map (lobby only); both players must re-confirm
        if (r.state === 'game' || !MAP_IDS.includes(m.id) || r.mapId === m.id) return;
        r.mapId = m.id; r.slots.forEach(p => { if (p && !p.bot) p.ready = false; }); if (r.state === 'over') r.state = 'lobby';
        broadcastLobby(r); break;
      case 'cmd': if (r.state === 'game' && m.c && typeof m.c === 'object') r.game.command(i, m.c); break;
      case 'leave':
        if (r.state === 'game') r.game.command(i, { k: 'surrender' });
        break;
      case 'ping': send(ws, { t: 'pong', at: m.at }); break;
      case 'top': send(ws, { t: 'top', ...Store.top(me.uid) }); break;
      case 'queue':                                                    // find a random opponent
        if (m.on) { if (r.state === 'game') return; if (!queue.some(e => e.pl === me)) queue.push({ pl: me, at: Date.now() }); tryMatch(); }
        else { queueRemove(me); send(ws, { t: 'queue', searching: false }); }
        break;
      case 'rtc': {                                                    // voice chat signalling → the other player
        const other = r.slots[1 - i];
        if (other && !other.bot && other.ws && other.ws.open && m.d && typeof m.d === 'object') send(other.ws, { t: 'rtc', d: m.d });
        break;
      }
    }
  };
  ws.onclose = () => {
    if (!me || me.ws !== ws) return;
    queueRemove(me);
    me.ws = null; me.leftAt = Date.now(); me.ready = false;
    if (room.state !== 'game') {                                       // free the seat in the lobby
      room.slots[me.slot] = null; if (room.slots.every(p => !p || p.bot)) { if (room.timer) clearInterval(room.timer); rooms.delete(room.code); return; }
    }
    broadcastLobby(room); endRoomIfEmpty(room);
  };
});
server.listen(PORT, () => console.log('Jungle Front server on http://localhost:' + PORT));
