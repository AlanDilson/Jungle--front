// Jungle Front – isometric renderer. All artwork is drawn in code (no image files).
// World units are tiles; drawing happens in "projected pixels" (iso, zoom 1), the client scales them.
'use strict';
const R = (() => {
  const D = window.DEFS, N = D.MAP;
  const HW = 32, HH = 16, ZH = 34;                      // half tile width, half tile height, px per height unit
  const proj = (x, y, z = 0) => ({ x: (x - y) * HW, y: (x + y) * HH - z * ZH });
  const unproj = (px, py) => ({ x: (px / HW + py / HH) / 2, y: (py / HH - px / HW) / 2 });
  const groundTransform = g => g.transform(HW, HH, -HW, HH, 0, 0);
  const TERRAIN_PX = 48;
  function hash(x, y, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  const TEAM = ['#2f7fe0', '#d63a2f'], TEAM_LIGHT = ['#6fb2ff', '#ff7a6b'], TEAM_GLOW = ['rgba(80,170,255,', 'rgba(255,80,60,'];

  // ---------- colour helpers ----------
  const rgbCache = new Map();
  function rgb(hex) { let c = rgbCache.get(hex); if (!c) { const n = parseInt(hex.slice(1), 16); c = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; rgbCache.set(hex, c); } return c; }
  function shade(hex, k) { const [r, g, b] = rgb(hex); const f = v => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0'); return '#' + f(r) + f(g) + f(b); }   // returns hex so shades can be shaded again
  // light comes from the upper left: faces pointing to +y (screen lower-left) are lit, +x faces are in shade
  const LX = -0.35, LY = 0.94;
  const faceK = (nx, ny) => 0.6 + 0.42 * Math.max(0, nx * LX + ny * LY);
  let grain = null, cacheMode = false;
  function grainPattern(g) {
    if (!grain) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const im = x.createImageData(64, 64);
      for (let i = 0; i < 64 * 64; i++) { const v = 128 + (Math.random() - 0.5) * 90; im.data.set([v, v, v, 255], i * 4); } x.putImageData(im, 0, 0); grain = c; }
    return g.createPattern(grain, 'repeat');
  }
  function fillPoly(g, pts, color, grainA = 0.1, stroke = 'rgba(0,0,0,.45)') {
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
    g.fillStyle = color; g.fill();
    if (grainA && cacheMode) { g.save(); g.globalAlpha *= grainA; g.globalCompositeOperation = 'multiply'; g.fillStyle = grainPattern(g); g.fill(); g.restore(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 0.8; g.stroke(); }
  }

  // ---------- 3D primitives ----------
  // rotated box: centre (cx,cy), angle, length (along angle), width, bottom z0, height h
  function box(g, cx, cy, ang, L, W, z0, h, color, opt = {}) {
    const c = Math.cos(ang), s = Math.sin(ang), hl = L / 2, hw = W / 2;
    const P = [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([a, b]) => [cx + a * c - b * s, cy + a * s + b * c]);
    const bot = P.map(([x, y]) => proj(x, y, z0)), top = P.map(([x, y]) => proj(x, y, z0 + h));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, mx = (P[i][0] + P[j][0]) / 2 - cx, my = (P[i][1] + P[j][1]) / 2 - cy, l = Math.hypot(mx, my) || 1, nx = mx / l, ny = my / l;
      if (nx + ny <= 0.001 || h <= 0) continue;
      const quad = [bot[i], bot[j], top[j], top[i]];
      fillPoly(g, quad, shade(color, faceK(nx, ny)), opt.grain ?? 0.12);
      if (opt.ao !== false && h > 0.05) {                            // darker towards the ground, lighter at the top
        const mt = { x: (top[i].x + top[j].x) / 2, y: (top[i].y + top[j].y) / 2 }, mb = { x: (bot[i].x + bot[j].x) / 2, y: (bot[i].y + bot[j].y) / 2 };
        const gr = g.createLinearGradient(mt.x, mt.y, mb.x, mb.y); gr.addColorStop(0, 'rgba(255,255,255,.07)'); gr.addColorStop(0.6, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.28)');
        g.beginPath(); quad.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.fillStyle = gr; g.fill();
      }
      if (opt.side) opt.side(g, quad, nx, ny);
    }
    fillPoly(g, top, shade(color, opt.topK || 1.18), opt.grain ?? 0.12, opt.topStroke);
    if (opt.ao !== false) { g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 0.7; g.beginPath();       // sunlit front edges
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, mx = (P[i][0] + P[j][0]) / 2 - cx, my = (P[i][1] + P[j][1]) / 2 - cy; if (mx + my > 0.001) { g.moveTo(top[i].x, top[i].y); g.lineTo(top[j].x, top[j].y); } } g.stroke(); }
    if (opt.top) opt.top(g, top);
    return { top, bot };
  }
  function cylinder(g, cx, cy, r, z0, h, color, opt = {}) {
    const b = proj(cx, cy, z0), t = proj(cx, cy, z0 + h), rx = r * HW * 1.414, ry = r * HH * 1.414;
    const gr = g.createLinearGradient(b.x - rx, 0, b.x + rx, 0);
    gr.addColorStop(0, shade(color, 1.05)); gr.addColorStop(0.35, shade(color, 1.2)); gr.addColorStop(1, shade(color, 0.55));
    g.beginPath(); g.moveTo(b.x - rx, t.y); g.lineTo(b.x - rx, b.y); g.ellipse(b.x, b.y, rx, ry, 0, Math.PI, 0, true); g.lineTo(b.x + rx, t.y); g.closePath();
    g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 0.8; g.stroke();
    g.beginPath(); g.ellipse(t.x, t.y, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = opt.topColor || shade(color, 1.25); g.fill(); g.stroke();
    return { t, rx, ry };
  }
  // gable roof over a rotated rectangle: walls height z0, ridge height z0+rh along the length
  function gable(g, cx, cy, ang, L, W, z0, rh, color) {
    const c = Math.cos(ang), s = Math.sin(ang), hl = L / 2, hw = W / 2;
    const pt = (a, b, z) => proj(cx + a * c - b * s, cy + a * s + b * c, z);
    const nW = [-s, c], nE = [s, -c], nF = [c, s], nB = [-c, -s];          // normals: two slopes (±width), two gable ends (±length)
    const faces = [
      { n: nW, pts: [pt(hl, hw, z0), pt(-hl, hw, z0), pt(-hl, 0, z0 + rh), pt(hl, 0, z0 + rh)], roof: true },
      { n: nE, pts: [pt(hl, -hw, z0), pt(-hl, -hw, z0), pt(-hl, 0, z0 + rh), pt(hl, 0, z0 + rh)], roof: true },
      { n: nF, pts: [pt(hl, hw, z0), pt(hl, -hw, z0), pt(hl, 0, z0 + rh)] },
      { n: nB, pts: [pt(-hl, hw, z0), pt(-hl, -hw, z0), pt(-hl, 0, z0 + rh)] },
    ];
    for (const f of faces) if (f.roof || f.n[0] + f.n[1] > 0) {
      const k = f.roof ? (f.n[0] + f.n[1] > 0 ? faceK(f.n[0], f.n[1]) * 1.05 : 1.15) : faceK(f.n[0], f.n[1]) * 0.9;
      if (f.roof && f.n[0] + f.n[1] <= 0) { fillPoly(g, f.pts, shade(color, 1.2)); } else fillPoly(g, f.pts, shade(color, k));
    }
  }
  function sphere(g, x, y, z, r, color) { const p = proj(x, y, z), R0 = r * HW * 1.4; const gr = g.createRadialGradient(p.x - R0 * 0.35, p.y - R0 * 0.4, R0 * 0.1, p.x, p.y, R0); gr.addColorStop(0, shade(color, 1.35)); gr.addColorStop(1, shade(color, 0.55)); g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, R0, 0, 7); g.fill(); }
  function groundShadow(g, x, y, rx, ry, a = 0.35, ang = 0) { g.save(); const p = proj(x + 0.08, y + 0.04); g.translate(p.x, p.y); g.scale(1, 0.5); g.rotate(Math.PI / 4 + ang); g.fillStyle = `rgba(0,0,0,${a})`; g.beginPath(); g.ellipse(0, 0, rx * HW * 1.414, ry * HW * 1.414, 0, 0, 7); g.fill(); g.restore(); }
  function line3(g, a, b, w, color) { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
  function glow(g, p, o, r, now, phase = 0) { const on = ((now / 600 + phase) | 0) % 2 === 0; g.fillStyle = on ? TEAM_LIGHT[o] : '#2a1515'; g.beginPath(); g.arc(p.x, p.y, 1.8, 0, 7); g.fill(); if (on) { g.fillStyle = TEAM_GLOW[o] + '0.35)'; g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill(); } }
  function stripeSide(o) { return (g, q) => { const a = 0.62, b = 0.78; const lerp = (p, q2, t) => ({ x: p.x + (q2.x - p.x) * t, y: p.y + (q2.y - p.y) * t });
    const l0 = lerp(q[0], q[3], a), r0 = lerp(q[1], q[2], a), l1 = lerp(q[0], q[3], b), r1 = lerp(q[1], q[2], b); fillPoly(g, [l0, r0, r1, l1], TEAM[o], 0, null); }; }
  function panelSide(n = 4) { return (g, q) => { g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 0.7; for (let i = 1; i < n; i++) { const t = i / n; g.beginPath(); g.moveTo(q[0].x + (q[1].x - q[0].x) * t, q[0].y + (q[1].y - q[0].y) * t); g.lineTo(q[3].x + (q[2].x - q[3].x) * t, q[3].y + (q[2].y - q[3].y) * t); g.stroke(); } }; }
  const lerp2 = (a, b, t2) => ({ x: a.x + (b.x - a.x) * t2, y: a.y + (b.y - a.y) * t2 });
  const onWall = (q, u, v) => lerp2(lerp2(q[0], q[1], u), lerp2(q[3], q[2], u), v);   // u along the wall, v from bottom to top
  function windows(cols, rows, v0 = 0.3, v1 = 0.8, lit = false) {
    return (g, q) => {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const u0 = (c + 0.22) / cols, u1 = (c + 0.78) / cols, a = v0 + (v1 - v0) * r / rows, b = v0 + (v1 - v0) * (r + 0.7) / rows;
        const pts = [onWall(q, u0, a), onWall(q, u1, a), onWall(q, u1, b), onWall(q, u0, b)];
        g.beginPath(); pts.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
        const gr = g.createLinearGradient(pts[3].x, pts[3].y, pts[1].x, pts[1].y);
        if (lit && (c + r) % 3 === 0) { gr.addColorStop(0, '#ffe39a'); gr.addColorStop(1, '#d39b3c'); } else { gr.addColorStop(0, '#9fc4dc'); gr.addColorStop(0.45, '#2d4a63'); gr.addColorStop(1, '#16283a'); }
        g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(20,22,26,.9)'; g.lineWidth = 0.8; g.stroke();
      }
    };
  }
  function doorOn(u, w = 0.18, hgt = 0.6, color = '#1d2024') { return (g, q, nx, ny) => { if (ny < 0.9) return; const pts = [onWall(q, u - w / 2, 0), onWall(q, u + w / 2, 0), onWall(q, u + w / 2, hgt), onWall(q, u - w / 2, hgt)]; fillPoly(g, pts, color, 0); const l = onWall(q, u, hgt + 0.12); g.fillStyle = 'rgba(255,230,150,.9)'; g.beginPath(); g.arc(l.x, l.y, 1.3, 0, 7); g.fill(); }; }
  // soft cast shadow of a rotated block (sun from the upper left → shadows fall to +x)
  function castShadow(g, cx, cy, ang, L, W, h, a = 0.28) {
    const c = Math.cos(ang), s2 = Math.sin(ang), hl = L / 2, hw = W / 2, dx = h * 1.05, dy = h * 0.2;
    const P = [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([u, v]) => [cx + u * c - v * s2, cy + u * s2 + v * c]);
    g.beginPath();
    const quad = pts => { pts.forEach((p, k) => { const q = proj(p[0], p[1]); k ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); }); g.closePath(); };
    quad(P); quad(P.map(([x, y]) => [x + dx, y + dy]));
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad([P[i], P[j], [P[j][0] + dx, P[j][1] + dy], [P[i][0] + dx, P[i][1] + dy]]); }
    g.fillStyle = `rgba(0,0,0,${a})`; g.fill('nonzero');
  }
  function cylShadow(g, x, y, r, h, a = 0.26) { castShadow(g, x + h * 0.5, y + h * 0.1, 0.19, h * 1.05 + r * 1.6, r * 1.7, 0, a); }
  function buildingShadow(g, type, tx, ty) {
    const s2 = D.BUILDINGS[type].size, cx = tx + s2 / 2, cy = ty + s2 / 2;
    if (type === 'hq') { castShadow(g, cx, cy, 0, 1.55, 1.55, 0.57); castShadow(g, cx - 0.1, cy - 0.1, 0, 1.0, 1.0, 0.8, 0.12); }
    else if (type === 'power') { castShadow(g, tx + 1.45, ty + 0.55, 0, 0.7, 0.75, 0.49); cylShadow(g, tx + 0.55, ty + 0.65, 0.36, 0.82); cylShadow(g, tx + 1.3, ty + 1.4, 0.36, 0.82); }
    else if (type === 'barracks') { castShadow(g, tx + 0.7, ty + 0.55, 0, 1.25, 0.6, 0.5); castShadow(g, tx + 0.7, ty + 1.35, 0, 1.25, 0.6, 0.5); }
    else if (type === 'factory') { castShadow(g, cx - 0.05, cy - 0.05, 0, 1.7, 1.5, 0.75); cylShadow(g, tx + 0.35, ty + 0.35, 0.1, 1.07, 0.2); }
    else if (type === 'pump') { cylShadow(g, tx + 1.5, ty + 0.5, 0.3, 0.52); castShadow(g, tx + 1.2, ty + 1.05, 0, 1.3, 0.12, 0.9, 0.16); }
    else if (type === 'turret') castShadow(g, cx, cy, 0, 0.8, 0.8, 0.45);
    else if (type === 'airfield') { castShadow(g, tx + 1.45, ty + 1.3, 0, 0.8, 1.15, 0.6); cylShadow(g, tx + 1.6, ty + 0.35, 0.15, 0.95); }
  }
  function airCon(g, x, y, z) { box(g, x, y, 0, 0.22, 0.22, z, 0.1, '#8c9198', { top: (g2, t) => { const m = lerp2(t[0], t[2], 0.5); g2.fillStyle = '#2a2d31'; g2.beginPath(); g2.ellipse(m.x, m.y, 4.2, 2.3, 0, 0, 7); g2.fill(); g2.strokeStyle = '#5d636b'; g2.lineWidth = 0.6; g2.beginPath(); g2.moveTo(m.x - 4, m.y); g2.lineTo(m.x + 4, m.y); g2.moveTo(m.x, m.y - 2.2); g2.lineTo(m.x, m.y + 2.2); g2.stroke(); } }); }
  function railing(g, x0, y0, x1, y1, z) { const c4 = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; g.strokeStyle = 'rgba(200,205,212,.75)'; g.lineWidth = 0.7; g.beginPath(); c4.forEach(([x, y], i) => { const p = proj(x, y, z + 0.08); i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); }); g.closePath(); g.stroke(); for (const [x, y] of c4) line3(g, proj(x, y, z), proj(x, y, z + 0.08), 0.7, 'rgba(200,205,212,.75)'); }
  function sandbags(g, cx, cy, r, z0, n = 10, gap = 0) { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; if (gap && Math.cos(a - Math.PI / 4) > 0.8) continue; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; box(g, x, y, a + Math.PI / 2, 0.2, 0.1, z0, 0.08, '#8a7650', { grain: 0.3 }); } }
  const both = (...fs) => (g, q, nx, ny) => fs.forEach(f => f(g, q, nx, ny));

  // ================= landscapes =================
  const THEMES = {
    jungle: { grass: [90, 34, 28], hv: 8, specks: ['rgba(25,50,10,.4)', 'rgba(160,190,90,.3)'], speckKind: 'blade', blobs: ['rgba(10,30,5,.07)', 'rgba(170,195,100,.05)', 'rgba(110,85,50,.08)'],
      road: 'rgba(96,74,44,.6)', sand: '#ad9260', floor: 'rgba(18,38,12,.95)', water: ['#2a6a86', '#1d4f6a', 'rgba(10,35,52,.55)'], ripple: 'rgba(200,235,255,.25)', ice: false,
      dense: ['tree', 'tree', 'palm'], decor: 'bush', decorRate: 0.035, shadow: 'rgba(0,10,0,.38)', mini: { 0: [58, 88, 38], 1: [18, 52, 18], 2: [26, 72, 100], 3: [100, 95, 88], 4: [150, 130, 88] }, bg: '#0b0d0e' },
    desert: { grass: [36, 44, 57], hv: 5, specks: ['rgba(120,80,45,.45)', 'rgba(255,240,205,.5)'], speckKind: 'pebble', blobs: ['rgba(130,85,40,.07)', 'rgba(255,240,205,.07)', 'rgba(170,110,60,.08)'],
      road: 'rgba(125,88,52,.4)', sand: '#dcc493', floor: 'rgba(120,100,50,.55)', water: ['#2f8f8a', '#237572', 'rgba(10,55,55,.45)'], ripple: 'rgba(220,255,250,.3)', ice: false,
      dense: ['scrub', 'scrub', 'cactus'], decor: 'cactus', decorRate: 0.03, shadow: 'rgba(60,30,0,.3)', mini: { 0: [205, 170, 115], 1: [135, 125, 65], 2: [40, 125, 120], 3: [155, 95, 60], 4: [228, 205, 155] }, bg: '#15110c' },
    snow: { grass: [210, 22, 88], hv: 4, specks: ['rgba(140,165,200,.35)', 'rgba(255,255,255,.9)'], speckKind: 'sparkle', blobs: ['rgba(120,150,195,.08)', 'rgba(255,255,255,.12)', 'rgba(150,170,205,.07)'],
      road: 'rgba(120,130,150,.4)', sand: '#c6d2df', floor: 'rgba(70,95,100,.35)', water: ['#a6d0e6', '#93c2dc', 'rgba(90,150,190,.35)'], ripple: 'rgba(255,255,255,.75)', ice: true,
      dense: ['pine', 'pine', 'pine'], decor: 'snowbush', decorRate: 0.03, shadow: 'rgba(40,60,100,.28)', mini: { 0: [226, 233, 241], 1: [60, 92, 82], 2: [160, 205, 228], 3: [122, 122, 132], 4: [200, 210, 222] }, bg: '#0d1116' },
  };
  const theme = map => THEMES[map.theme] || THEMES.jungle;

  // ================= ground layer (top-down canvas, shown through the iso transform) =================
  function ground(map) {
    const c = document.createElement('canvas'); c.width = c.height = N * TERRAIN_PX;
    const g = c.getContext('2d'); g.scale(TERRAIN_PX, TERRAIN_PX);
    const T = D.T, t = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? T.GRASS : map.tiles[y * N + x]), th = theme(map);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = hash(x, y); g.fillStyle = `hsl(${th.grass[0] + v * th.hv},${th.grass[1] + v * 4}%,${th.grass[2] + v * 2}%)`; g.fillRect(x, y, 1.02, 1.02); }
    for (let i = 0; i < N * N * 3; i++) { const x = hash(i, 1) * N, y = hash(i, 2) * N, v = hash(i, 3); g.fillStyle = v < 0.45 ? th.blobs[0] : v < 0.8 ? th.blobs[1] : th.blobs[2]; g.beginPath(); g.ellipse(x, y, 0.5 + v * 1.2, 0.35 + v * 0.7, v * 3, 0, 7); g.fill(); }
    g.lineWidth = 0.03;
    for (let i = 0; i < N * N * 7; i++) { const x = hash(i, 11) * N, y = hash(i, 12) * N, v = hash(i, 13); if (t(x | 0, y | 0) !== T.GRASS) continue;
      if (th.speckKind === 'blade') { g.strokeStyle = v < 0.5 ? th.specks[0] : th.specks[1]; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (v - 0.5) * 0.2, y - 0.1 - v * 0.12); g.stroke(); }
      else if (th.speckKind === 'pebble') { if (i % 2) continue; g.fillStyle = v < 0.6 ? th.specks[0] : th.specks[1]; g.beginPath(); g.ellipse(x, y, 0.025 + v * 0.04, 0.02 + v * 0.03, v * 3, 0, 7); g.fill(); }
      else { if (i % 3) continue; g.fillStyle = v < 0.7 ? th.specks[0] : th.specks[1]; g.fillRect(x, y, 0.03, 0.03); } }
    for (let i = 0; i < N * N * 0.6; i++) {                              // stones and (in the jungle) small flowers
      const x = hash(i, 51) * N, y = hash(i, 52) * N, v = hash(i, 53); if (t(x | 0, y | 0) !== T.GRASS) continue;
      if (v < 0.5) { g.fillStyle = th.ice ? 'rgba(110,120,135,.55)' : 'rgba(95,88,78,.6)'; g.beginPath(); g.ellipse(x, y, 0.05 + v * 0.06, 0.035 + v * 0.04, v * 5, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.ellipse(x - 0.015, y - 0.015, 0.025, 0.015, 0, 0, 7); g.fill(); }
      else if (th.speckKind === 'blade' && v < 0.7) { const col = ['#e8d24a', '#e06a8a', '#f2f2f2', '#b48ae0'][(v * 40 | 0) % 4]; for (let k = 0; k < 4; k++) { g.fillStyle = col; g.beginPath(); g.arc(x + (hash(i, k) - 0.5) * 0.25, y + (hash(i, k + 5) - 0.5) * 0.18, 0.025, 0, 7); g.fill(); } }
      else if (th.speckKind === 'blade') { g.strokeStyle = 'rgba(40,75,20,.55)'; g.lineWidth = 0.035; for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + (hash(i, k + 9) - 0.5) * 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 0.18, y + Math.sin(a) * 0.2); g.stroke(); } }
    }
    if (th.speckKind === 'pebble') { g.strokeStyle = 'rgba(150,100,55,.18)'; g.lineWidth = 0.05; for (let i = 0; i < N * 3; i++) { const x = hash(i, 31) * N, y = hash(i, 32) * N; g.beginPath(); g.moveTo(x - 0.6, y); g.quadraticCurveTo(x, y - 0.25, x + 0.6, y); g.stroke(); } }   // wind ripples in the sand
    // dirt tracks
    g.strokeStyle = th.road; g.lineCap = 'round';
    const road = (a, b, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(a.x, a.y); const mx = (a.x + b.x) / 2 + (hash(a.x | 0, b.y | 0) - 0.5) * 6, my = (a.y + b.y) / 2 + (hash(b.x | 0, a.y | 0) - 0.5) * 6; g.quadraticCurveTo(mx, my, b.x, b.y); g.stroke(); };
    for (const base of map.bases) for (const o of map.oil) if (Math.hypot(o.x - base.x, o.y - base.y) < 14) road({ x: base.x + 1, y: base.y + 1 }, { x: o.x + 1, y: o.y + 1 }, 0.9);
    road({ x: map.bases[0].x + 1, y: map.bases[0].y + 1 }, { x: N / 2, y: N / 2 }, 1.1); road({ x: map.bases[1].x + 1, y: map.bases[1].y + 1 }, { x: N / 2, y: N / 2 }, 1.1);
    g.strokeStyle = 'rgba(60,45,25,.35)'; g.lineWidth = 0.08; g.setLineDash([0.25, 0.2]);
    road({ x: map.bases[0].x + 0.7, y: map.bases[0].y + 1.3 }, { x: N / 2 - 0.3, y: N / 2 + 0.3 }, 0.08); g.setLineDash([]); g.lineCap = 'butt';
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.SAND) { const gr = g.createRadialGradient(x + 0.5, y + 0.5, 0.1, x + 0.5, y + 0.5, 0.85); gr.addColorStop(0, th.sand); gr.addColorStop(1, th.sand + '00'); g.fillStyle = gr; g.beginPath(); g.arc(x + 0.5, y + 0.5, 0.85, 0, 7); g.fill(); }
    for (const o of map.oil) { g.fillStyle = 'rgba(70,55,35,.85)'; g.beginPath(); g.ellipse(o.x + 1, o.y + 1, 1.4, 1.2, 0.3, 0, 7); g.fill(); }
    // jungle floor
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.JUNGLE) { const gr = g.createRadialGradient(x + 0.5, y + 0.5, 0.1, x + 0.5, y + 0.5, 0.95); gr.addColorStop(0, th.floor); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x + 0.5, y + 0.5, 0.95, 0, 7); g.fill(); }
    // water
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.WATER) { g.fillStyle = th.water[0]; g.beginPath(); g.arc(x + 0.5, y + 0.5, 0.76, 0, 7); g.fill(); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.WATER) {
      g.fillStyle = th.water[1]; g.fillRect(x - 0.02, y - 0.02, 1.04, 1.04);
      if (th.ice) { if (hash(x, y, 5) < 0.5) { g.strokeStyle = th.ripple; g.lineWidth = 0.025; g.beginPath(); let px = x + hash(x, y, 6), py = y + hash(x, y, 7); g.moveTo(px, py); for (let k = 0; k < 3; k++) { px += (hash(x, y, 8 + k) - 0.5) * 0.7; py += (hash(x, y, 12 + k) - 0.5) * 0.7; g.lineTo(px, py); } g.stroke(); } }
      else if (hash(x, y, 5) < 0.45) { g.strokeStyle = th.ripple; g.lineWidth = 0.05; g.beginPath(); const yy = y + 0.3 + hash(x, y, 6) * 0.4; g.moveTo(x + 0.15, yy); g.quadraticCurveTo(x + 0.5, yy - 0.12, x + 0.85, yy); g.stroke(); }
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.WATER) { let deep = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (t(x + dx, y + dy) === T.WATER) deep++; if (deep === 9) { const gr = g.createRadialGradient(x + 0.5, y + 0.5, 0, x + 0.5, y + 0.5, 1.1); gr.addColorStop(0, th.water[2]); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - 0.6, y - 0.6, 2.2, 2.2); } }
    for (const o of map.oil) {
      const gr = g.createRadialGradient(o.x + 0.8, o.y + 0.8, 0.1, o.x + 1, o.y + 1, 0.95); gr.addColorStop(0, '#3a3550'); gr.addColorStop(0.55, '#0d0b12'); gr.addColorStop(1, '#0d0b12');
      g.fillStyle = gr; g.beginPath(); g.ellipse(o.x + 1, o.y + 1, 0.88, 0.68, 0.3, 0, 7); g.fill();
      g.fillStyle = 'rgba(160,120,255,.22)'; g.beginPath(); g.ellipse(o.x + 0.72, o.y + 0.84, 0.28, 0.1, 0.3, 0, 7); g.fill();
    }
    if (th.ice) for (let i = 0; i < N * 2; i++) { const x = hash(i, 41) * N, y = hash(i, 42) * N; const gr = g.createRadialGradient(x, y, 0, x, y, 1.4); gr.addColorStop(0, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, 1.6, 0.8, hash(i, 43) * 3, 0, 7); g.fill(); }   // snow drifts
    // baked shadows of trees and rocks (cast towards +x, i.e. screen lower-right)
    for (const p of props(map)) { g.fillStyle = th.shadow; g.beginPath(); g.ellipse(p.x + 0.35 * p.s, p.y - 0.05, 0.42 * p.s, 0.28 * p.s, 0.5, 0, 7); g.fill(); }
    return c;
  }
  // upright props: trees, palms, rocks (deterministic per map)
  let propCache = null;
  function props(map) {
    if (propCache && propCache.map === map) return propCache.list;
    const T = D.T, t = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? -1 : map.tiles[y * N + x]), list = [], th = theme(map), tk = map.theme || 'jungle';
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (t(x, y) === T.JUNGLE) { const inner = t(x + 1, y) === T.JUNGLE && t(x - 1, y) === T.JUNGLE && t(x, y + 1) === T.JUNGLE && t(x, y - 1) === T.JUNGLE;
        for (let k = 0; k < (inner ? 3 : 2); k++) list.push({ kind: th.dense[(hash(x, y, k + 90) * th.dense.length) | 0], th: tk, x: x + 0.15 + hash(x, y, k + 20) * 0.7, y: y + 0.15 + hash(x, y, k + 30) * 0.7, s: 0.8 + hash(x, y, k + 40) * 0.5, v: (hash(x, y, k + 50) * 6) | 0 }); }
      else if (t(x, y) === T.ROCK) for (let k = 0; k < 2; k++) list.push({ kind: 'rock', th: tk, x: x + 0.2 + hash(x, y, k) * 0.6, y: y + 0.2 + hash(x, y, k + 9) * 0.6, s: 0.7 + hash(x, y, k + 4) * 0.5, v: (hash(x, y, k + 7) * 4) | 0 });
      else if (t(x, y) === T.GRASS && hash(x, y, 77) < th.decorRate) list.push({ kind: th.decor, th: tk, x: x + hash(x, y, 78), y: y + hash(x, y, 79), s: 0.6 + hash(x, y, 80) * 0.4, v: (hash(x, y, 81) * 6) | 0 });
    }
    for (const p of list) p.d = p.x + p.y;
    propCache = { map, list }; return list;
  }
  // pre-rendered prop sprites (drawn once, scaled per frame)
  const sprites = {};
  const SIZES = { rock: [70, 56], bush: [56, 44], snowbush: [56, 40], scrub: [60, 46], cactus: [50, 84], pine: [70, 128], tree: [96, 120], palm: [96, 120] };
  function sprite(kind, v, th = 'jungle', S = 2) {               // S: pixel scale, chosen to match the on-screen size
    const key = kind + v + th + S; if (sprites[key]) return sprites[key];
    const c = document.createElement('canvas');
    const [w, h] = SIZES[kind] || [96, 120];
    c.width = w * S; c.height = h * S; const g = c.getContext('2d'); g.scale(S, S);
    const cx = w / 2, base = h - 6; const rnd = (i) => hash(v, i, kind.length);
    if (kind === 'tree' || kind === 'bush') {
      if (kind === 'tree') { const tg = g.createLinearGradient(cx - 4, 0, cx + 4, 0); tg.addColorStop(0, '#6b4a2a'); tg.addColorStop(1, '#2e1f12'); g.fillStyle = tg; g.beginPath(); g.moveTo(cx - 4, base); g.lineTo(cx - 2.5, base - 46); g.lineTo(cx + 2.5, base - 46); g.lineTo(cx + 4, base); g.fill(); }
      const top = kind === 'tree' ? base - 62 : base - 18, R0 = kind === 'tree' ? 30 : 20;
      const blobs = []; for (let i = 0; i < (kind === 'tree' ? 9 : 5); i++) blobs.push([cx + (rnd(i) - 0.5) * R0 * 1.3, top + (rnd(i + 20) - 0.5) * R0 * 0.9, R0 * (0.45 + rnd(i + 40) * 0.35)]);
      blobs.sort((a, b) => a[1] - b[1]);
      const hue = 95 + v * 6;
      for (const [x, y, r] of blobs) { g.fillStyle = `hsl(${hue + 10},55%,10%)`; g.beginPath(); g.arc(x + 2, y + 3, r, 0, 7); g.fill(); }
      for (const [x, y, r] of blobs) { const gr = g.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r); gr.addColorStop(0, `hsl(${hue},55%,${40 + v * 2}%)`); gr.addColorStop(0.6, `hsl(${hue + 8},55%,24%)`); gr.addColorStop(1, `hsl(${hue + 15},60%,12%)`); g.fillStyle = gr; g.beginPath(); for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, q = r * (0.85 + 0.15 * Math.sin(k * 2.7 + x)); g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); }
      g.fillStyle = 'rgba(220,255,170,.12)'; for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(cx + (rnd(i + 60) - 0.6) * R0, top + (rnd(i + 80) - 0.7) * R0 * 0.8, 2 + rnd(i + 90) * 3, 0, 7); g.fill(); }
    } else if (kind === 'palm') {
      const lean = (rnd(1) - 0.5) * 24, topX = cx + lean, topY = base - 80;
      g.strokeStyle = '#5e4527'; g.lineWidth = 5; g.beginPath(); g.moveTo(cx, base); g.quadraticCurveTo(cx + lean * 0.2, base - 40, topX, topY); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 1; for (let k = 0.1; k < 1; k += 0.1) { const x = cx + (topX - cx) * k * k, y = base + (topY - base) * k; g.beginPath(); g.moveTo(x - 3, y); g.lineTo(x + 3, y - 1); g.stroke(); }
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + rnd(2), len = 30 + rnd(i + 3) * 10, ex = topX + Math.cos(a) * len, ey = topY + Math.sin(a) * len * 0.55 + 10;
        const gr = g.createLinearGradient(topX, topY, ex, ey); gr.addColorStop(0, '#3c7a24'); gr.addColorStop(1, '#1d4512');
        g.strokeStyle = gr; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(topX, topY); g.quadraticCurveTo((topX + ex) / 2 + Math.cos(a) * 4, (topY + ey) / 2 - 10, ex, ey); g.stroke(); }
      g.fillStyle = '#4a3b1a'; g.beginPath(); g.arc(topX, topY + 2, 4, 0, 7); g.fill();
    } else if (kind === 'pine') {
      const tg = g.createLinearGradient(cx - 3, 0, cx + 3, 0); tg.addColorStop(0, '#5a3d22'); tg.addColorStop(1, '#2a1a0e'); g.fillStyle = tg; g.fillRect(cx - 3, base - 26, 6, 26);
      const tiers = 4, hgt = 100 + rnd(1) * 14;
      for (let i = 0; i < tiers; i++) {
        const ty0 = base - 18 - i * hgt / tiers * 0.82, wd = 30 * (1 - i / (tiers + 0.6)), tip = ty0 - hgt / tiers * 1.25;
        const gr = g.createLinearGradient(cx - wd, 0, cx + wd, 0); gr.addColorStop(0, '#2f5a3a'); gr.addColorStop(0.45, '#1d4129'); gr.addColorStop(1, '#0f2418');
        g.fillStyle = gr; g.beginPath(); g.moveTo(cx - wd, ty0); g.quadraticCurveTo(cx - wd * 0.4, ty0 - 4, cx, tip); g.quadraticCurveTo(cx + wd * 0.4, ty0 - 4, cx + wd, ty0); g.quadraticCurveTo(cx, ty0 + 6, cx - wd, ty0); g.fill();
        if (th === 'snow') { g.fillStyle = 'rgba(245,250,255,.95)'; g.beginPath(); g.moveTo(cx - wd * 0.75, ty0 - 3); g.quadraticCurveTo(cx - wd * 0.3, ty0 - 7, cx, tip + 3); g.quadraticCurveTo(cx + wd * 0.1, ty0 - 9, cx + wd * 0.2, ty0 - 6); g.quadraticCurveTo(cx - wd * 0.3, ty0 - 1, cx - wd * 0.75, ty0 - 3); g.fill(); }
      }
    } else if (kind === 'cactus') {
      const col = (x0, y0, x1, y1, wd) => { const gr = g.createLinearGradient(x0 - wd, 0, x0 + wd, 0); gr.addColorStop(0, '#6f9a45'); gr.addColorStop(0.5, '#4d7a2f'); gr.addColorStop(1, '#2c4a1b'); g.strokeStyle = gr; g.lineWidth = wd * 2; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.lineCap = 'butt'; };
      const ht = 62 + rnd(1) * 14; col(cx, base - 4, cx, base - ht, 7);
      const a1 = base - ht * (0.45 + rnd(2) * 0.15); g.strokeStyle = '#4d7a2f'; col(cx, a1, cx - 15, a1, 4.5); col(cx - 15, a1, cx - 15, a1 - 18, 4.5);
      if (rnd(3) > 0.3) { const a2 = base - ht * (0.55 + rnd(4) * 0.15); col(cx, a2, cx + 14, a2, 4.5); col(cx + 14, a2, cx + 14, a2 - 15, 4.5); }
      g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.8; for (const dx of [-3, 0, 3]) { g.beginPath(); g.moveTo(cx + dx, base - 6); g.lineTo(cx + dx, base - ht + 4); g.stroke(); }
      if (rnd(5) > 0.5) { g.fillStyle = '#e8659a'; g.beginPath(); g.arc(cx, base - ht - 4, 3, 0, 7); g.fill(); }
    } else if (kind === 'scrub') {
      g.strokeStyle = '#6b5434'; g.lineWidth = 1.2; for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (rnd(i) - 0.5) * 2.4, l = 14 + rnd(i + 9) * 12; g.beginPath(); g.moveTo(cx, base); g.lineTo(cx + Math.cos(a) * l, base + Math.sin(a) * l); g.stroke(); }
      for (let i = 0; i < 7; i++) { const x = cx + (rnd(i + 20) - 0.5) * 34, y = base - 10 - rnd(i + 30) * 16, r = 5 + rnd(i + 40) * 6; g.fillStyle = `hsl(${55 + rnd(i) * 20},${30 + rnd(i + 1) * 15}%,${26 + rnd(i + 2) * 12}%)`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    } else if (kind === 'snowbush') {
      for (let i = 0; i < 5; i++) { const x = cx + (rnd(i) - 0.5) * 26, y = base - 8 - rnd(i + 5) * 8, r = 7 + rnd(i + 9) * 5; g.fillStyle = '#2d5038'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = 'rgba(245,250,255,.95)'; g.beginPath(); g.arc(x - 1, y - r * 0.35, r * 0.8, Math.PI, 0); g.fill(); }
    } else if (kind === 'rock') {
      const pal = th === 'desert' ? ['#d49a62', '#a1673d', '#5c3a22'] : th === 'snow' ? ['#c9cdd4', '#7f848d', '#41454c'] : ['#b2ada3', '#716b63', '#38342f'];
      for (let k = 0; k < 3; k++) {
        const x = cx + (rnd(k) - 0.5) * 30, r = 14 + rnd(k + 5) * 10, y = base - r * 0.55 - rnd(k + 9) * 4;
        const gr = g.createLinearGradient(x - r, y - r, x + r, y + r); gr.addColorStop(0, pal[0]); gr.addColorStop(0.5, pal[1]); gr.addColorStop(1, pal[2]);
        g.fillStyle = gr; g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI + i / 7 * Math.PI, q = r * (0.8 + rnd(i + k * 10) * 0.3); g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q * 1.1); } g.lineTo(x + r, base); g.lineTo(x - r, base); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1; g.stroke();
        if (th === 'snow') { g.fillStyle = 'rgba(248,251,255,.95)'; g.beginPath(); g.ellipse(x - r * 0.1, y - r * 0.55, r * 0.7, r * 0.3, -0.2, 0, 7); g.fill(); }
        else if (th === 'desert') { g.strokeStyle = 'rgba(90,50,25,.35)'; g.lineWidth = 1; for (let s2 = 0; s2 < 3; s2++) { g.beginPath(); g.moveTo(x - r * 0.8, y - r * 0.3 + s2 * 5); g.lineTo(x + r * 0.7, y - r * 0.4 + s2 * 5); g.stroke(); } }
        else { g.fillStyle = 'rgba(80,120,40,.55)'; g.beginPath(); g.ellipse(x - r * 0.3, base - 2, r * 0.45, 3, 0, 0, 7); g.fill(); }
      }
    }
    sprites[key] = { c, w, h, ax: cx, ay: base }; return sprites[key];
  }
  function drawProp(g, p, alpha = 1, ds = 2) {
    const k = p.s * ({ rock: 0.75, bush: 0.7, snowbush: 0.7, scrub: 0.75, cactus: 0.8 }[p.kind] || 0.9);
    const S = Math.max(0.5, Math.min(3, Math.round(k * ds * 2) / 2));          // sprite drawn ~1:1 on screen: no costly downscaling
    const sp = sprite(p.kind, p.v, p.th, S), q = proj(p.x, p.y);
    if (alpha < 1) g.globalAlpha = alpha;
    g.drawImage(sp.c, q.x - sp.ax * k, q.y - sp.ay * k, sp.w * k, sp.h * k);
    if (alpha < 1) g.globalAlpha = 1;
  }
  function minimapBase(map) {
    const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); const img = g.createImageData(N, N);
    const k = theme(map).mini;
    for (let i = 0; i < N * N; i++) { const q = k[map.tiles[i]]; img.data.set([q[0], q[1], q[2], 255], i * 4); }
    for (const o of map.oil) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) img.data.set([14, 12, 20, 255], ((o.y + dy) * N + o.x + dx) * 4);
    g.putImageData(img, 0, 0); return c;
  }

  // ================= ambience (drawn every frame) =================
  let waterCache = null;
  function waterTiles(map) { if (waterCache && waterCache.map === map) return waterCache.list; const l = []; for (let i = 0; i < N * N; i++) if (map.tiles[i] === D.T.WATER && hash(i, 3, 3) < 0.35) l.push([i % N, (i / N) | 0, hash(i, 4, 4)]); waterCache = { map, list: l }; return l; }
  function groundFx(g, map, now, inView) {                         // inside the ground transform (tile units)
    const th = theme(map);
    if (!th.ice) for (const [x, y, v] of waterTiles(map)) { if (!inView(x, y)) continue; const t2 = (now / 1800 + v) % 1, a = Math.sin(t2 * Math.PI); g.fillStyle = `rgba(255,255,255,${0.45 * a})`; g.beginPath(); g.ellipse(x + 0.2 + v * 0.6, y + 0.3 + t2 * 0.3, 0.14 * a, 0.03, 0.3, 0, 7); g.fill(); }
    for (let i = 0; i < 4; i++) {                                  // slow cloud shadows
      const cx = ((now / 90000 + i * 0.27) % 1.4 - 0.2) * N, cy = ((i * 0.37 + now / 260000) % 1) * N + Math.sin(now / 50000 + i) * 4;
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 7 + i * 1.5); gr.addColorStop(0, 'rgba(0,0,0,.10)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, 9 + i * 2, 6 + i, 0.6, 0, 7); g.fill();
    }
  }
  const GRADE = { jungle: 'rgba(255,215,120,.05)', desert: 'rgba(255,160,70,.06)', snow: 'rgba(140,180,255,.06)' };
  let vig = null;
  function grade(g, map, w, h) {                                   // screen space: light colour tint + vignette (cached, cheap)
    g.fillStyle = GRADE[map.theme] || GRADE.jungle; g.fillRect(0, 0, w, h);
    if (!vig) { vig = document.createElement('canvas'); vig.width = 128; vig.height = 256; const x = vig.getContext('2d'), v = x.createRadialGradient(64, 115, 40, 64, 115, 150); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.42)'); x.fillStyle = v; x.fillRect(0, 0, 128, 256); }
    g.drawImage(vig, 0, 0, w, h);
  }

  // ================= scorch marks (ground decals) =================
  const SCORCH_PX = 24; let scorchCanvas = null, scorchCtx = null;
  function scorchLayer() { if (!scorchCanvas) { scorchCanvas = document.createElement('canvas'); scorchCanvas.width = scorchCanvas.height = N * SCORCH_PX; scorchCtx = scorchCanvas.getContext('2d'); scorchCtx.scale(SCORCH_PX, SCORCH_PX); } return scorchCanvas; }
  function resetScorch() { scorchLayer(); scorchCtx.clearRect(0, 0, N, N); }
  function addScorch(x, y, big) {
    scorchLayer(); const g = scorchCtx, r = big ? 0.95 + Math.random() * 0.3 : 0.4 + Math.random() * 0.15;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(12,8,4,.75)'); gr.addColorStop(0.55, 'rgba(25,18,10,.45)'); gr.addColorStop(1, 'rgba(25,18,10,0)');
    g.fillStyle = gr; g.beginPath(); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, q = r * (0.75 + Math.random() * 0.35); g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill();
    if (big) for (let i = 0; i < 6; i++) { const a = Math.random() * 7, d = r * (0.6 + Math.random() * 0.7); g.fillStyle = 'rgba(15,10,6,.5)'; g.beginPath(); g.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.08, 0.05, a, 0, 7); g.fill(); }
  }

  // ================= units =================
  const GUN = '#5a6068', OLIVE = '#5b6a3c', DARK = '#26282c';
  const HULL = ['#4f6f9a', '#9a4f4a'];                                   // gunmetal tinted towards the team colour
  function unit(g, type, o, x, y, ang, tang, flash, now, id = 0) {
    const moving = now !== 0, c = Math.cos(ang), s = Math.sin(ang);
    if (type === 'heli') return heli(g, o, x, y, ang, flash, now || performance.now(), unitZ(type, now || 0, id));
    if (type === 'bomber') return bomber(g, o, x, y, ang, now || performance.now(), unitZ(type, 0, id));
    if (type === 'rifle' || type === 'rocket') {
      groundShadow(g, x, y, 0.16, 0.12, 0.35);
      const bob = moving ? Math.abs(Math.sin(now / 110 + x * 7)) * 0.03 : 0, step = moving ? Math.sin(now / 110 + x * 7) * 0.05 : 0;
      box(g, x - s * 0.05 + c * step, y + c * 0.05 + s * step, ang, 0.07, 0.05, 0, 0.13, '#2a2a22', { grain: 0 });
      box(g, x + s * 0.05 - c * step, y - c * 0.05 - s * step, ang, 0.07, 0.05, 0, 0.13, '#2a2a22', { grain: 0 });
      box(g, x - c * 0.08, y - s * 0.08, ang, 0.08, 0.13, 0.17 + bob, 0.14, '#3f4a2a');                 // backpack
      cylinder(g, x, y, 0.085, 0.12 + bob, 0.2, OLIVE);
      const sh = proj(x, y, 0.3 + bob); g.fillStyle = TEAM[o]; g.fillRect(sh.x - 4, sh.y - 1, 8, 3);
      const gx = x + c * 0.12, gy = y + s * 0.12, gz = 0.24 + bob;
      if (type === 'rocket') { box(g, gx + c * 0.05 + s * 0.06, gy + s * 0.05 - c * 0.06, ang, 0.42, 0.07, gz + 0.04, 0.07, '#39432a'); }
      else line3(g, proj(x + s * 0.05, y - c * 0.05, gz), proj(x + c * 0.3 + s * 0.05, y + s * 0.3 - c * 0.05, gz + 0.02), 2.2, '#151515');
      sphere(g, x, y, 0.38 + bob, 0.07, '#c49a72'); sphere(g, x - c * 0.01, y - s * 0.01, 0.41 + bob, 0.072, '#4c5733');
      if (flash) muzzle(g, proj(x + c * (type === 'rocket' ? 0.48 : 0.34), y + s * (type === 'rocket' ? 0.48 : 0.34), gz + 0.05), type === 'rocket' ? 7 : 5);
    } else if (type === 'jeep') {
      groundShadow(g, x, y, 0.42, 0.26, 0.4, ang);
      const wheels = [[0.22, 0.2], [0.22, -0.2], [-0.22, 0.2], [-0.22, -0.2]].map(([a, b]) => [x + a * c - b * s, y + a * s + b * c]).sort((p, q) => p[0] + p[1] - q[0] - q[1]);
      for (const [wx, wy] of wheels.slice(0, 2)) cylinder(g, wx, wy, 0.08, 0, 0.12, '#151515', { topColor: '#2a2a2a' });
      if (moving) dust(g, x, y, ang, now, 0.35);
      box(g, x, y, ang, 0.72, 0.42, 0.08, 0.15, HULL[o], { side: stripeSide(o), top: camo(o) });
      box(g, x - c * 0.1, y - s * 0.1, ang, 0.28, 0.36, 0.23, 0.1, shade(HULL[o], 0.85), { topK: 1.05 });
      for (const k of [-0.13, 0.13]) { const hl = proj(x + c * 0.37 - s * k, y + s * 0.37 + c * k, 0.17); g.fillStyle = '#fff6c8'; g.beginPath(); g.arc(hl.x, hl.y, 1.2, 0, 7); g.fill(); }
      cylinder(g, x - c * 0.38, y - s * 0.38, 0.08, 0.12, 0.06, '#151515', { topColor: '#2b2b2b' });                          // spare wheel
      const rb0 = proj(x - c * 0.22 + s * 0.17, y - s * 0.22 - c * 0.17, 0.23), rb1 = proj(x - c * 0.22 - s * 0.17, y - s * 0.22 + c * 0.17, 0.23);
      g.strokeStyle = '#25272b'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(rb0.x, rb0.y); g.lineTo(rb0.x, rb0.y - 9); g.lineTo(rb1.x, rb1.y - 9); g.lineTo(rb1.x, rb1.y); g.stroke();   // roll bar
      box(g, x + c * 0.1, y + s * 0.1, ang, 0.05, 0.34, 0.23, 0.08, '#7fb0c8', { grain: 0 });
      for (const [wx, wy] of wheels.slice(2)) cylinder(g, wx, wy, 0.08, 0, 0.12, '#151515', { topColor: '#2a2a2a' });
      const tc = Math.cos(tang), ts = Math.sin(tang), mx = x - c * 0.12, my = y - s * 0.12;
      cylinder(g, mx, my, 0.07, 0.33, 0.06, DARK);
      box(g, mx + tc * 0.14, my + ts * 0.14, tang, 0.28, 0.04, 0.38, 0.04, '#1a1a1a', { grain: 0 });
      if (flash) muzzle(g, proj(mx + tc * 0.3, my + ts * 0.3, 0.4), 6);
    } else if (type === 'tank') {
      groundShadow(g, x, y, 0.55, 0.38, 0.42, ang);
      const tr = [[0.28], [-0.28]].map(([b]) => ({ x: x - b * s, y: y + b * c })).sort((p, q) => p.x + p.y - q.x - q.y);
      const trackSide = (g2, q, nx, ny) => {
        g2.strokeStyle = 'rgba(255,255,255,.12)'; g2.lineWidth = 0.7; const off = moving ? (now / 60 % 1) : 0; for (let i = off; i < 10; i++) { const t2 = i / 10; g2.beginPath(); g2.moveTo(q[0].x + (q[1].x - q[0].x) * t2, q[0].y + (q[1].y - q[0].y) * t2); g2.lineTo(q[3].x + (q[2].x - q[3].x) * t2, q[3].y + (q[2].y - q[3].y) * t2); g2.stroke(); }
        const along = Math.abs(nx * c + ny * s) < 0.5;                // long side of the track: draw the road wheels
        if (along) for (let i = 0; i < 5; i++) { const p = onWall(q, 0.12 + i * 0.19, 0.48); g2.fillStyle = '#2f3134'; g2.beginPath(); g2.ellipse(p.x, p.y, 3.6, 3, 0, 0, 7); g2.fill(); g2.strokeStyle = '#4a4d52'; g2.lineWidth = 0.8; g2.stroke(); g2.fillStyle = '#6a6e74'; g2.beginPath(); g2.arc(p.x, p.y, 1.1, 0, 7); g2.fill(); }
      };
      if (moving) dust(g, x, y, ang, now, 0.5);
      box(g, tr[0].x, tr[0].y, ang, 0.96, 0.2, 0, 0.17, '#1e1f21', { side: trackSide, grain: 0.05 });
      box(g, x, y, ang, 0.84, 0.48, 0.08, 0.17, HULL[o], { side: panelSide(3) });
      box(g, tr[1].x, tr[1].y, ang, 0.96, 0.2, 0, 0.17, '#1e1f21', { side: trackSide, grain: 0.05 });
      for (const t2 of tr) box(g, t2.x, t2.y, ang, 0.9, 0.22, 0.17, 0.02, shade(HULL[o], 0.8), { grain: 0.05 });          // fenders
      box(g, x - c * 0.05, y - s * 0.05, ang, 0.6, 0.44, 0.25, 0.04, shade(HULL[o], 0.9), { top: camo(o) });
      box(g, x - c * 0.36 - s * 0.12, y - s * 0.36 + c * 0.12, ang, 0.12, 0.16, 0.25, 0.08, '#4b4632'); box(g, x - c * 0.36 + s * 0.12, y - s * 0.36 - c * 0.12, ang, 0.12, 0.16, 0.25, 0.08, '#4b4632');   // stowage boxes
      for (const k of [-0.18, 0.18]) { const hl = proj(x + c * 0.43 - s * k, y + s * 0.43 + c * k, 0.22); g.fillStyle = '#fff6c8'; g.beginPath(); g.arc(hl.x, hl.y, 1.3, 0, 7); g.fill(); }
      const tc = Math.cos(tang), ts = Math.sin(tang), back = tc + ts < 0;
      const barrel = () => { box(g, x + tc * 0.36, y + ts * 0.36, tang, 0.5, 0.07, 0.36, 0.06, '#24262a', { grain: 0 }); box(g, x + tc * 0.6, y + ts * 0.6, tang, 0.08, 0.1, 0.35, 0.08, '#1c1d20', { grain: 0 }); };
      if (back) barrel();
      box(g, x - tc * 0.02, y - ts * 0.02, tang, 0.42, 0.34, 0.29, 0.13, shade(HULL[o], 1.05), { side: stripeSide(o), top: (g2, top) => { const cx2 = (top[0].x + top[2].x) / 2, cy2 = (top[0].y + top[2].y) / 2; g2.fillStyle = '#202226'; g2.beginPath(); g2.ellipse(cx2 - 3, cy2, 4, 2.4, 0, 0, 7); g2.fill(); g2.fillStyle = TEAM_LIGHT[o]; g2.beginPath(); g2.arc(cx2 + 5, cy2 + 1, 1.4, 0, 7); g2.fill(); } });
      if (!back) barrel();
      const ant = proj(x - tc * 0.18 + ts * 0.1, y - ts * 0.18 - tc * 0.1, 0.42); line3(g, ant, { x: ant.x - 2, y: ant.y - 20 }, 0.8, '#222');
      if (flash) muzzle(g, proj(x + tc * 0.68, y + ts * 0.68, 0.39), 11);
    }
  }
  const AIR_GREY = ['#56708f', '#8f5a56'];
  function unitZ(type, now, id) { const a = D.UNITS[type].air || 0; return type === 'heli' ? a + Math.sin(now / 420 + id) * 0.05 : a; }
  function airShadow(g, x, y, ang, len, span, z) { g.save(); const p = proj(x + z * 0.35, y + z * 0.08); g.translate(p.x, p.y); g.scale(1, 0.5); g.rotate(Math.PI / 4 + ang); g.fillStyle = 'rgba(0,0,0,.22)'; g.beginPath(); g.ellipse(0, 0, len * HW * 1.414, span * HW * 1.414, 0, 0, 7); g.fill(); g.restore(); }
  function heli(g, o, x, y, ang, flash, now, Z) {
    const c = Math.cos(ang), s2 = Math.sin(ang), P = (a, b, z) => proj(x + a * c - b * s2, y + a * s2 + b * c, z);
    airShadow(g, x, y, ang, 0.55, 0.2, Z);
    for (const b of [-0.13, 0.13]) { const p0 = P(0.22, b, Z - 0.1), p1 = P(-0.25, b, Z - 0.1); line3(g, p0, p1, 1.6, '#1d1f22'); line3(g, P(0.1, b, Z - 0.1), P(0.1, b, Z), 1, '#1d1f22'); line3(g, P(-0.15, b, Z - 0.1), P(-0.15, b, Z), 1, '#1d1f22'); }   // skids
    box(g, x - c * 0.48, y - s2 * 0.48, ang, 0.55, 0.07, Z + 0.1, 0.06, shade(AIR_GREY[o], 0.9));                                    // tail boom
    box(g, x - c * 0.74, y - s2 * 0.74, ang, 0.1, 0.03, Z + 0.12, 0.17, TEAM[o]);                                                    // tail fin
    const tr = P(-0.74, 0.05, Z + 0.22), ta = now / 25; g.strokeStyle = 'rgba(30,30,30,.7)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(tr.x + Math.cos(ta) * 6, tr.y + Math.sin(ta) * 6); g.lineTo(tr.x - Math.cos(ta) * 6, tr.y - Math.sin(ta) * 6); g.stroke();
    for (const b of [-0.18, 0.18]) box(g, x - s2 * b, y + c * b, ang, 0.26, 0.06, Z + 0.03, 0.06, '#2b2d31');                       // rocket pods
    box(g, x, y, ang, 0.6, 0.26, Z, 0.2, AIR_GREY[o], { side: stripeSide(o), top: camo(o) });
    box(g, x + c * 0.3, y + s2 * 0.3, ang, 0.18, 0.22, Z + 0.03, 0.15, '#86b6cf', { topK: 1.3 });                                  // cockpit glass
    const hub = proj(x, y, Z + 0.32); line3(g, proj(x, y, Z + 0.2), hub, 2, '#222');
    g.fillStyle = 'rgba(40,40,40,.12)'; g.beginPath(); g.ellipse(hub.x, hub.y, 0.78 * HW * 1.41, 0.78 * HH * 1.41, 0, 0, 7); g.fill();   // rotor blur
    const ra = now / 45;
    for (const k of [0, Math.PI / 2]) { const a = ra + k, e1 = proj(x + Math.cos(a) * 0.78, y + Math.sin(a) * 0.78, Z + 0.32), e2 = proj(x - Math.cos(a) * 0.78, y - Math.sin(a) * 0.78, Z + 0.32); g.lineCap = 'round'; line3(g, e1, e2, 2.2, 'rgba(25,25,25,.85)'); g.lineCap = 'butt'; }
    if (flash) for (const b of [-0.18, 0.18]) muzzle(g, P(0.18, b, Z + 0.05), 5);
  }
  function bomber(g, o, x, y, ang, now, Z) {
    const c = Math.cos(ang), s2 = Math.sin(ang), P = (a, b, z) => proj(x + a * c - b * s2, y + a * s2 + b * c, z);
    airShadow(g, x, y, ang, 0.75, 0.85, Z);
    const wing = (a0, a1, a2, a3, span, z, col) => { for (const sg of [-1, 1]) fillPoly(g, [P(a0, 0.1 * sg, z), P(a1, span * sg, z), P(a2, span * sg, z), P(a3, 0.1 * sg, z)], col, 0, 'rgba(0,0,0,.5)'); };
    wing(0.18, -0.22, -0.4, -0.28, 0.9, Z + 0.06, shade(AIR_GREY[o], 1.12));                                                       // main wings
    for (const b of [-0.45, 0.45]) { box(g, x - c * 0.05 - s2 * b, y - s2 * 0.05 + c * b, ang, 0.32, 0.1, Z - 0.03, 0.09, '#2a2c30', { ao: false }); const ex = P(-0.22, b, Z + 0.01); g.fillStyle = 'rgba(255,150,60,.6)'; g.beginPath(); g.arc(ex.x, ex.y, 2, 0, 7); g.fill(); }   // engines
    for (const b of [-0.62, 0.62]) { const r = P(-0.25, b, Z + 0.06); g.fillStyle = '#f2f2f2'; g.beginPath(); g.ellipse(r.x, r.y, 4.5, 2.6, 0, 0, 7); g.fill(); g.fillStyle = TEAM[o]; g.beginPath(); g.ellipse(r.x, r.y, 3, 1.7, 0, 0, 7); g.fill(); }   // roundels
    box(g, x, y, ang, 1.3, 0.2, Z, 0.18, AIR_GREY[o], { side: both(stripeSide(o), panelSide(6)) });                                  // fuselage
    box(g, x + c * 0.72, y + s2 * 0.72, ang, 0.16, 0.14, Z + 0.03, 0.12, shade(AIR_GREY[o], 0.85));                                // nose
    box(g, x + c * 0.48, y + s2 * 0.48, ang, 0.16, 0.14, Z + 0.17, 0.05, '#86b6cf', { topK: 1.3 });                                // cockpit
    wing(-0.5, -0.65, -0.72, -0.6, 0.32, Z + 0.15, shade(AIR_GREY[o], 1.05));                                                      // tail plane
    box(g, x - c * 0.6, y - s2 * 0.6, ang, 0.2, 0.03, Z + 0.17, 0.22, TEAM[o]);                                                    // tail fin
    if (((now / 500) | 0) % 2) for (const b of [-0.9, 0.9]) { const l = P(-0.3, b, Z + 0.07); g.fillStyle = b < 0 ? '#ff4040' : '#40ff70'; g.beginPath(); g.arc(l.x, l.y, 1.6, 0, 7); g.fill(); }   // nav lights
  }
  function camo(o) {                                              // team-tinted camouflage blotches on the top plates
    return (g, t) => { g.save(); g.beginPath(); t.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.clip();
      const cols = o === 0 ? ['rgba(20,40,70,.35)', 'rgba(140,170,200,.18)'] : ['rgba(70,20,15,.35)', 'rgba(210,150,130,.18)'];
      for (let i = 0; i < 6; i++) { const a = lerp2(t[0], t[2], 0.15 + (i * 0.37 % 0.7)), b = lerp2(t[1], t[3], 0.2 + (i * 0.23 % 0.6)), m = lerp2(a, b, 0.5); g.fillStyle = cols[i % 2]; g.beginPath(); g.ellipse(m.x, m.y, 5 + (i % 3) * 2, 2.5 + (i % 2), i, 0, 7); g.fill(); }
      g.restore(); };
  }
  function dust(g, x, y, ang, now, size) {                       // dust kicked up behind moving vehicles
    for (let i = 0; i < 3; i++) { const t2 = ((now / 700) + i / 3) % 1, d = 0.35 + t2 * 0.6, p = proj(x - Math.cos(ang) * d, y - Math.sin(ang) * d, 0.05 + t2 * 0.25);
      g.fillStyle = `rgba(150,130,100,${0.22 * (1 - t2)})`; g.beginPath(); g.arc(p.x, p.y, (4 + t2 * 10) * size * 2, 0, 7); g.fill(); }
  }
  function muzzle(g, p, r) {
    g.fillStyle = 'rgba(255,245,180,.95)'; g.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, q = r * (i % 2 ? 0.4 : 1); g.lineTo(p.x + Math.cos(a) * q, p.y + Math.sin(a) * q * 0.8); } g.fill();
    g.fillStyle = 'rgba(255,150,40,.55)'; g.beginPath(); g.arc(p.x, p.y, r * 0.65, 0, 7); g.fill();
  }

  // ================= buildings =================
  const CONC = '#8f8b80', METAL = '#5d636b', METAL_D = '#4a4f56';
  function foundation(g, tx, ty, s) {
    const pts = [proj(tx + 0.05, ty + 0.05), proj(tx + s - 0.05, ty + 0.05), proj(tx + s - 0.05, ty + s - 0.05), proj(tx + 0.05, ty + s - 0.05)];
    fillPoly(g, pts.map(p => ({ x: p.x + 4, y: p.y + 3 })), 'rgba(0,0,0,.35)', 0, null);
    box(g, tx + s / 2, ty + s / 2, 0, s - 0.1, s - 0.1, 0, 0.07, CONC, { grain: 0.22, top: (g2, t) => {
      g2.strokeStyle = 'rgba(0,0,0,.18)'; g2.lineWidth = 0.6;                                  // expansion joints
      for (let k = 1; k < s * 2; k++) { const a = lerp2(t[0], t[1], k / (s * 2)), b = lerp2(t[3], t[2], k / (s * 2)); g2.beginPath(); g2.moveTo(a.x, a.y); g2.lineTo(b.x, b.y); g2.stroke(); const c2 = lerp2(t[0], t[3], k / (s * 2)), d2 = lerp2(t[1], t[2], k / (s * 2)); g2.beginPath(); g2.moveTo(c2.x, c2.y); g2.lineTo(d2.x, d2.y); g2.stroke(); }
      const st = lerp2(lerp2(t[0], t[2], 0.3), t[1], 0.2); g2.fillStyle = 'rgba(30,25,20,.18)'; g2.beginPath(); g2.ellipse(st.x, st.y, 7, 3, 0.2, 0, 7); g2.fill();   // oil stain
    } });
  }
  function buildingParts(g, type, o, tx, ty, progress, tang, now, mode) {
    const ST = mode !== 'dyn', DY = mode !== 'static';
    const s = D.BUILDINGS[type].size, cx = tx + s / 2, cy = ty + s / 2;
    if (type === 'hq') {
      if (ST) {
        box(g, cx, cy, 0, 1.55, 1.55, 0.07, 0.5, METAL, { side: both(panelSide(5), windows(5, 1, 0.15, 0.5), stripeSide(o), doorOn(0.5, 0.2, 0.42)) });
        box(g, cx - 0.1, cy - 0.1, 0, 1.0, 1.0, 0.57, 0.22, METAL_D, { side: both(panelSide(3), windows(4, 1, 0.3, 0.8, true)) });
        railing(g, tx + 0.28, ty + 0.28, tx + s - 0.28, ty + s - 0.28, 0.57);
        airCon(g, cx + 0.5, cy + 0.15, 0.57); airCon(g, cx + 0.15, cy + 0.5, 0.57);
        box(g, cx + 0.5, cy + 0.5, 0, 0.18, 0.3, 0.57, 0.05, '#3a3e44');
        cylinder(g, cx - 0.1, cy - 0.1, 0.05, 0.79, 0.25, '#2a2c30');                                  // radar mast
      }
      const ap = proj(tx + 0.35, ty + 0.35, 0.79), fl = proj(tx + s - 0.2, ty + s - 0.2, 0.07);
      if (ST) { line3(g, ap, { x: ap.x, y: ap.y - 30 }, 1, '#1c1c1c'); line3(g, fl, { x: fl.x, y: fl.y - 46 }, 1.2, '#222'); }
      if (DY) {
        const ra = now / 1100, dp = proj(cx - 0.1, cy - 0.1, 1.08);                                    // rotating radar dish
        g.save(); g.translate(dp.x, dp.y); g.scale(1, 0.6); g.rotate(ra); const dg = g.createLinearGradient(-14, 0, 14, 0); dg.addColorStop(0, '#e6e9ee'); dg.addColorStop(1, '#7d838b'); g.fillStyle = dg; g.beginPath(); g.ellipse(0, 0, 15, 7, 0, 0, 7); g.fill(); g.strokeStyle = '#444'; g.lineWidth = 0.8; g.stroke(); g.restore();
        glow(g, { x: ap.x, y: ap.y - 30 }, o, 5, now); glow(g, proj(tx + s - 0.25, ty + 0.25, 0.6), o, 6, now, 0.5); glow(g, proj(tx + 0.25, ty + s - 0.25, 0.6), o, 6, now);
        const w2 = Math.sin(now / 220) * 2; g.fillStyle = TEAM[o]; g.beginPath(); g.moveTo(fl.x, fl.y - 46); g.quadraticCurveTo(fl.x + 9, fl.y - 44 + w2, fl.x + 17, fl.y - 42 + w2); g.lineTo(fl.x, fl.y - 36); g.fill();
      }
    } else if (type === 'power') {
      const towers = [[tx + 0.55, ty + 0.65], [tx + 1.3, ty + 1.4]].sort((a, b) => a[0] + a[1] - b[0] - b[1]);
      if (ST) {
        for (const [x, y] of [[tx + 0.25, ty + 1.45], [tx + 0.25, ty + 1.75]]) { box(g, x, y, 0, 0.22, 0.2, 0.07, 0.2, '#6a7078'); for (const k of [-0.06, 0.06]) cylinder(g, x + k, y, 0.025, 0.27, 0.09, '#c9b48a', { topColor: '#e6d6b0' }); }   // transformers
        box(g, tx + 0.95, ty + 1.0, Math.PI / 4, 0.9, 0.06, 0.25, 0.06, '#7b8189');                       // pipe between the towers
        box(g, tx + 1.45, ty + 0.55, 0, 0.7, 0.75, 0.07, 0.42, METAL, { side: both(panelSide(3), stripeSide(o), doorOn(0.5, 0.25, 0.55, '#2a2e33')), top: (g2, top) => { const m = { x: (top[0].x + top[2].x) / 2, y: (top[0].y + top[2].y) / 2 }; g2.fillStyle = '#f2c018'; g2.beginPath(); g2.moveTo(m.x + 2, m.y - 6); g2.lineTo(m.x - 4, m.y + 1); g2.lineTo(m.x, m.y + 1); g2.lineTo(m.x - 2, m.y + 6); g2.lineTo(m.x + 5, m.y - 1); g2.lineTo(m.x + 1, m.y - 1); g2.fill(); } });
        for (const [x, y] of towers) {
          const cyl = cylinder(g, x, y, 0.36, 0.07, 0.75, '#a3a39b', { topColor: '#1b1c1e' });
          const tb = proj(x, y, 0.07), tt = proj(x, y, 0.82);
          g.strokeStyle = 'rgba(60,55,50,.25)'; g.lineWidth = 1.2; for (const k of [-0.6, -0.25, 0.2, 0.55]) { g.beginPath(); g.moveTo(tt.x + cyl.rx * k, tt.y + cyl.ry * 0.9); g.lineTo(tt.x + cyl.rx * k * 1.02, tb.y - 6 - Math.abs(k) * 6); g.stroke(); }   // rain streaks
          g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.ellipse(tt.x, tt.y, cyl.rx, cyl.ry, 0, Math.PI * 0.95, Math.PI * 1.9); g.stroke();
          g.strokeStyle = TEAM[o]; g.lineWidth = 2.2; g.beginPath(); const band = proj(x, y, 0.62); g.ellipse(band.x, band.y, cyl.rx, cyl.ry, 0, 0, Math.PI); g.stroke();
        }
        const pp = proj(tx + 0.3, ty + 1.7, 0.07); line3(g, pp, { x: pp.x, y: pp.y - 30 }, 1, '#333'); line3(g, { x: pp.x - 6, y: pp.y - 26 }, { x: pp.x + 6, y: pp.y - 26 }, 1, '#333');
      }
      if (DY && progress >= 1) for (const [x, y] of towers) for (let k = 0; k < 4; k++) { const t2 = (now / 1700 + k / 4 + x) % 1, p = proj(x, y, 0.85 + t2 * 1.2); g.fillStyle = `rgba(230,230,230,${0.45 * (1 - t2)})`; g.beginPath(); g.arc(p.x + t2 * 14, p.y, 7 + t2 * 14, 0, 7); g.fill(); }   // steam
    } else if (type === 'barracks') {
      const fl = proj(tx + 1.7, ty + 0.3, 0.07);
      if (ST) {
        for (const [x, y] of [[tx + 0.7, ty + 0.55], [tx + 0.7, ty + 1.35]]) {
          box(g, x, y, 0, 1.25, 0.6, 0.07, 0.24, '#5e6a43', { side: both(panelSide(6), windows(4, 1, 0.35, 0.8), doorOn(0.5, 0.14, 0.75)) }); gable(g, x, y, 0, 1.25, 0.6, 0.31, 0.2, '#4f5b36');
          g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.6; for (let k = -0.55; k <= 0.55; k += 0.11) { const a = proj(x + k, y + 0.3, 0.31), b = proj(x + k, y, 0.51); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }   // corrugated roof
        }
        sandbags(g, tx + 1.6, ty + 1.0, 0.22, 0.07, 7, 1);
        box(g, tx + 1.65, ty + 1.65, 0, 0.35, 0.18, 0.07, 0.1, '#7d6a45', { grain: 0.25 }); box(g, tx + 1.65, ty + 1.65, 0, 0.3, 0.16, 0.17, 0.08, '#86734c', { grain: 0.25 });
        line3(g, fl, { x: fl.x, y: fl.y - 52 }, 1.3, '#222');
      }
      if (DY) { const w2 = Math.sin(now / 200) * 2.5; g.fillStyle = TEAM[o]; g.beginPath(); g.moveTo(fl.x, fl.y - 52); g.quadraticCurveTo(fl.x + 10, fl.y - 50 + w2, fl.x + 20, fl.y - 47 + w2); g.lineTo(fl.x, fl.y - 40); g.fill(); }
    } else if (type === 'factory') {
      if (ST) {
        const door = (g2, q, nx, ny) => { if (ny > 0.9) { const a = lerp2(q[0], q[1], 0.28), b = lerp2(q[0], q[1], 0.72), a2 = lerp2(q[3], q[2], 0.28), b2 = lerp2(q[3], q[2], 0.72); const at = lerp2(a, a2, 0.62), bt = lerp2(b, b2, 0.62);
          fillPoly(g2, [a, b, bt, at], '#1c1d20', 0); g2.strokeStyle = '#3b3e43'; g2.lineWidth = 0.7; for (let k = 1; k < 6; k++) { const t2 = k / 6 * 0.62; const p1 = lerp2(a, a2, t2), p2 = lerp2(b, b2, t2); g2.beginPath(); g2.moveTo(p1.x, p1.y); g2.lineTo(p2.x, p2.y); g2.stroke(); }
          fillPoly(g2, [lerp2(a, a2, 0.62), lerp2(b, b2, 0.62), lerp2(b, b2, 0.72), lerp2(a, a2, 0.72)], '#e8b20e', 0, null); } };
        box(g, cx - 0.05, cy - 0.05, 0, 1.7, 1.5, 0.07, 0.5, METAL_D, { side: both(panelSide(7), windows(6, 1, 0.72, 0.92), door, stripeSide(o)) });
        gable(g, cx - 0.05, cy - 0.05, 0, 1.7, 1.5, 0.57, 0.28, '#6b7179');
        for (const k of [-0.5, 0, 0.5]) { const pts = [proj(cx - 0.05 + k - 0.15, cy - 0.05 + 0.15, 0.73), proj(cx - 0.05 + k + 0.15, cy - 0.05 + 0.15, 0.73), proj(cx - 0.05 + k + 0.15, cy - 0.05 + 0.5, 0.63), proj(cx - 0.05 + k - 0.15, cy - 0.05 + 0.5, 0.63)]; const gr = g.createLinearGradient(pts[0].x, pts[0].y, pts[2].x, pts[2].y); gr.addColorStop(0, '#c5e2f2'); gr.addColorStop(1, '#3b5d78'); fillPoly(g, pts, gr, 0, 'rgba(20,20,20,.7)'); }   // skylights
        airCon(g, tx + 1.55, ty + 0.4, 0.57);
        cylinder(g, tx + 0.35, ty + 0.35, 0.1, 0.57, 0.5, '#4a4d52', { topColor: '#111' });                // chimney
      }
      if (DY) {
        if (progress >= 1) for (let k = 0; k < 3; k++) { const t2 = (now / 1400 + k / 3) % 1, p = proj(tx + 0.35, ty + 0.35, 1.1 + t2); g.fillStyle = `rgba(70,70,70,${0.4 * (1 - t2)})`; g.beginPath(); g.arc(p.x + t2 * 10, p.y, 4 + t2 * 10, 0, 7); g.fill(); }
        glow(g, proj(tx + s - 0.15, ty + s - 0.5, 0.5), o, 6, now); glow(g, proj(tx + 0.5, ty + s - 0.15, 0.5), o, 6, now, 0.5);
      }
    } else if (type === 'pump') {
      if (ST) {
        cylinder(g, tx + 1.5, ty + 0.5, 0.3, 0.07, 0.45, '#6d6249', { topColor: '#4a4232' });
        const tankBand = proj(tx + 1.5, ty + 0.5, 0.3); g.fillStyle = TEAM[o]; g.fillRect(tankBand.x - 12, tankBand.y - 2, 24, 3);
        const A = proj(tx + 0.4, ty + 1.0, 0.07), B = proj(tx + 1.1, ty + 1.6, 0.07), C = proj(tx + 1.1, ty + 0.4, 0.07), apex = proj(tx + 0.9, ty + 1.0, 0.95);
        for (const p of [A, B, C]) line3(g, p, apex, 2.4, '#2c2e32');
        box(g, tx + 1.55, ty + 1.0, 0, 0.3, 0.25, 0.07, 0.2, '#3b3e43');
        box(g, tx + 1.5, ty + 0.85, Math.PI / 2, 0.35, 0.05, 0.15, 0.05, '#555a61');                       // pipe to the tank
        const vw = proj(tx + 1.55, ty + 1.13, 0.2); g.strokeStyle = '#c0392b'; g.lineWidth = 1.4; g.beginPath(); g.ellipse(vw.x, vw.y, 3.5, 2, 0, 0, 7); g.stroke();   // valve wheel
        const ld0 = proj(tx + 1.25, ty + 0.62, 0.07), ld1 = proj(tx + 1.25, ty + 0.62, 0.52); line3(g, ld0, ld1, 0.8, '#ccc'); line3(g, { x: ld0.x + 3, y: ld0.y + 1.5 }, { x: ld1.x + 3, y: ld1.y + 1.5 }, 0.8, '#ccc');
        for (let k = 0.1; k < 0.45; k += 0.08) { const a = proj(tx + 1.25, ty + 0.62, k); g.strokeStyle = '#ccc'; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x + 3, a.y + 1.5); g.stroke(); }   // ladder
      }
      if (DY) {                                                                                         // nodding walking beam
        const a = progress >= 1 ? Math.sin(now / 380) * 0.3 : 0;
        const head = proj(tx + 0.25, ty + 1.0, 0.95 + a), tail = proj(tx + 1.55, ty + 1.0, 0.95 - a);
        g.lineCap = 'round'; line3(g, head, tail, 6, '#3a3d42'); line3(g, head, tail, 3, TEAM[o]); g.lineCap = 'butt';
        g.fillStyle = '#1b1c1f'; g.beginPath(); g.ellipse(head.x, head.y + 4, 4, 8, 0.3, 0, 7); g.fill();
        line3(g, { x: head.x, y: head.y + 10 }, proj(tx + 0.25, ty + 1.0, 0.07), 1, '#111');
      }
    } else if (type === 'airfield') {
      const tw = [tx + 1.6, ty + 0.35], ws = proj(tx + 0.22, ty + 1.78, 0.07);
      if (ST) {
        const pc = proj(tx + 0.65, ty + 0.75, 0.075), rx = 0.5 * HW * 1.41, ry = 0.5 * HH * 1.41;              // painted landing pad
        g.fillStyle = '#5b5e63'; g.beginPath(); g.ellipse(pc.x, pc.y, rx, ry, 0, 0, 7); g.fill(); g.strokeStyle = TEAM[o]; g.lineWidth = 2.2; g.stroke();
        g.strokeStyle = '#f2f2f2'; g.lineWidth = 2; const Hp = (a, b) => proj(tx + 0.65 + a, ty + 0.75 + b, 0.075);
        for (const [a, b, c2, d2] of [[-0.15, -0.2, -0.15, 0.2], [0.15, -0.2, 0.15, 0.2], [-0.15, 0, 0.15, 0]]) { const p1 = Hp(a, b), p2 = Hp(c2, d2); g.beginPath(); g.moveTo(p1.x, p1.y); g.lineTo(p2.x, p2.y); g.stroke(); }
        box(g, tx + 1.45, ty + 1.3, 0, 0.8, 1.15, 0.07, 0.34, '#5b636b', { side: both(panelSide(5), doorOn(0.5, 0.6, 0.85, '#1b1d20')) });   // hangar
        gable(g, tx + 1.45, ty + 1.3, Math.PI / 2, 1.15, 0.8, 0.41, 0.22, '#6d7279');
        cylinder(g, tw[0], tw[1], 0.12, 0.07, 0.68, '#8d9299');                                                   // control tower
        box(g, tw[0], tw[1], 0, 0.34, 0.34, 0.75, 0.15, '#86b6cf', { topK: 1.2 }); box(g, tw[0], tw[1], 0, 0.38, 0.38, 0.9, 0.04, '#3a3e44');
        line3(g, ws, { x: ws.x, y: ws.y - 34 }, 1.1, '#ddd');
      }
      if (DY) {
        glow(g, proj(tw[0], tw[1], 1.0), o, 7, now);
        const w2 = Math.sin(now / 260) * 3; g.fillStyle = '#ff7a1a'; g.beginPath(); g.moveTo(ws.x, ws.y - 34); g.lineTo(ws.x + 14, ws.y - 32 + w2); g.lineTo(ws.x + 14, ws.y - 28 + w2); g.lineTo(ws.x, ws.y - 29); g.fill();
        g.fillStyle = '#fff'; g.fillRect(ws.x + 5, ws.y - 32.5 + w2 * 0.4, 3, 3.5);
      }
    } else if (type === 'turret') {
      if (ST) { sandbags(g, cx, cy, 0.42, 0.07, 12, 0); cylinder(g, cx, cy, 0.33, 0.15, 0.16, METAL, { topColor: shade(METAL_D, 1.1) }); }
      if (DY) {
        const tc = Math.cos(tang), ts = Math.sin(tang), back = tc + ts < 0;
        const barrels = () => { for (const off of [-0.07, 0.07]) box(g, cx + tc * 0.36 - ts * off, cy + ts * 0.36 + tc * off, tang, 0.48, 0.05, 0.38, 0.05, '#1c1d20', { grain: 0 }); };
        if (back) barrels();
        box(g, cx, cy, tang, 0.44, 0.36, 0.29, 0.17, shade(METAL, 1.05), { side: both(stripeSide(o), panelSide(2)) });
        if (!back) barrels();
      }
    }
  }
  // buildings: the static part is drawn once per type & team into a cached image; only moving parts are drawn every frame
  const bcache = new Map(), CS = 2.6;
  function levelExtras(g, type, o, part, s) {              // upgraded buildings look tougher
    if (part === 'skirt') {                                      // level 2+: armour skirt around the foundation
      for (const [x, y, a, L] of [[s / 2, 0.06, 0, s - 0.2], [s / 2, s - 0.06, 0, s - 0.2], [0.06, s / 2, Math.PI / 2, s - 0.2], [s - 0.06, s / 2, Math.PI / 2, s - 0.2]]) box(g, x, y, a, L, 0.08, 0.07, 0.09, '#3c4047', { side: panelSide(Math.round(L * 4)) });
    }
    if (part === 'posts') {                                      // level 3: gold trim posts with team lamps
      for (const [x, y] of [[0.1, 0.1], [s - 0.1, 0.1], [s - 0.1, s - 0.1], [0.1, s - 0.1]]) { cylinder(g, x, y, 0.06, 0.07, 0.28, '#c8a23a', { topColor: '#f3d57a' }); const p = proj(x, y, 0.36); g.fillStyle = TEAM_LIGHT[o]; g.beginPath(); g.arc(p.x, p.y, 2.2, 0, 7); g.fill(); }
    }
  }
  function staticBuilding(type, o, lvl = 1) {
    const key = type + o + lvl; let c = bcache.get(key); if (c) return c;
    const s = D.BUILDINGS[type].size, left = -s * HW - 10, right = s * HW + 26, top = -(BH[type] + 0.5) * ZH - 12, bottom = 2 * s * HH + 10;
    const cv = document.createElement('canvas'); cv.width = Math.ceil((right - left) * CS); cv.height = Math.ceil((bottom - top) * CS);
    const x = cv.getContext('2d'); x.scale(CS, CS); x.translate(-left, -top);
    cacheMode = true; foundation(x, 0, 0, s); if (lvl >= 2) levelExtras(x, type, o, 'skirt', s); buildingParts(x, type, o, 0, 0, 1, 0, 0, 'static'); if (lvl >= 3) levelExtras(x, type, o, 'posts', s); cacheMode = false;
    c = { cv, left, top, w: right - left, h: bottom - top }; bcache.set(key, c); return c;
  }
  function building(g, type, o, tx, ty, progress, tang, now, lvl = 1, up = -1) {
    const s = D.BUILDINGS[type].size, cx = tx + s / 2, cy = ty + s / 2, c = staticBuilding(type, o, lvl), p0 = proj(tx, ty);
    if (progress < 1) g.globalAlpha = 0.45 + progress * 0.45;
    g.drawImage(c.cv, p0.x + c.left, p0.y + c.top, c.w, c.h);
    buildingParts(g, type, o, tx, ty, progress, tang, now, 'dyn');
    g.globalAlpha = 1;
    if (lvl >= 2) {                                              // rank badge: gold chevrons
      const p = proj(tx + s - 0.05, ty + s - 0.05, 0.2); g.fillStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.ellipse(p.x, p.y - 2 - (lvl - 2) * 2.5, 8, 5 + (lvl - 2) * 3, 0, 0, 7); g.fill();
      for (let i = 0; i < lvl - 1; i++) { const y = p.y + 1 - i * 5; g.strokeStyle = '#f5c542'; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath(); g.moveTo(p.x - 5, y); g.lineTo(p.x, y - 3.5); g.lineTo(p.x + 5, y); g.stroke(); }
    }
    if (up >= 0) {                                               // upgrade in progress: crane hook, sparks and a blue bar
      const top = proj(cx, cy, BH[type] + 0.35), sw = Math.sin(now / 300) * 6;
      line3(g, { x: top.x - 22, y: top.y - 6 }, { x: top.x + 14, y: top.y - 12 }, 2, '#e8b20e'); line3(g, { x: top.x + 8 + sw * 0.2, y: top.y - 11 }, { x: top.x + 8 + sw, y: top.y + 10 }, 0.8, '#222');
      if (((now / 120) | 0) % 3 === 0) { g.fillStyle = '#fff4b0'; for (let i = 0; i < 4; i++) g.fillRect(top.x + 8 + sw + (Math.random() - 0.5) * 10, top.y + 12 + Math.random() * 8, 1.6, 1.6); }
      g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(top.x - 24, top.y - 26, 48, 8); g.fillStyle = '#38bdf8'; g.fillRect(top.x - 23, top.y - 25, 46 * up, 6);
    }
    if (progress < 1) {                                      // scaffolding + progress bar
      const hmax = 0.8, c4 = [[tx + 0.1, ty + 0.1], [tx + s - 0.1, ty + 0.1], [tx + s - 0.1, ty + s - 0.1], [tx + 0.1, ty + s - 0.1]];
      g.strokeStyle = 'rgba(232,178,14,.9)'; g.lineWidth = 1.2;
      for (const [x, y] of c4) line3(g, proj(x, y, 0), proj(x, y, hmax), 1.2, 'rgba(232,178,14,.9)');
      for (const z of [0.3, 0.6]) { g.beginPath(); c4.forEach(([x, y], i) => { const p = proj(x, y, z); i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); }); g.closePath(); g.stroke(); }
      const p = proj(cx, cy, hmax + 0.3); g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(p.x - 24, p.y - 4, 48, 8); g.fillStyle = '#e8b20e'; g.fillRect(p.x - 23, p.y - 3, 46 * progress, 6);
    }
  }
  const BH = { hq: 1.3, power: 1.0, barracks: 0.7, factory: 1.0, pump: 1.1, turret: 0.6, airfield: 1.0 };   // visual heights (for bars & hit tests)
  function hpBar(g, px, py, w, frac) {
    g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(px - w / 2 - 1, py - 1, w + 2, 6);
    g.fillStyle = frac > 0.55 ? '#4ade80' : frac > 0.28 ? '#facc15' : '#ef4444'; g.fillRect(px - w / 2, py, w * Math.max(0, frac), 4);
    g.fillStyle = 'rgba(0,0,0,.45)'; for (let k = 6; k < w; k += 6) g.fillRect(px - w / 2 + k, py, 0.8, 4);
  }

  // ================= effects =================
  const DUR = [150, 450, 330, 900, 1500, 1300, 1900];
  function effect(g, f, now) {
    const t = (now - f.t0) / f.dur; if (t >= 1) return false; if (t < 0) return true;
    const [k, x1, y1, x2, y2] = f.e, seed = f.seed || (f.seed = Math.random() * 1000);
    if (k === 0) {
      const a = proj(x1, y1, 0.3), b = proj(x2, y2, 0.22), q = t * 0.6;
      g.strokeStyle = `rgba(255,235,150,${1 - t})`; g.lineWidth = 1.4; g.beginPath(); g.moveTo(a.x + (b.x - a.x) * q, a.y + (b.y - a.y) * q); g.lineTo(b.x, b.y); g.stroke();
      if (t > 0.6) { g.fillStyle = `rgba(255,220,120,${(1 - t) * 2})`; g.beginPath(); g.arc(b.x, b.y, 3, 0, 7); g.fill(); }
    } else if (k === 1 || k === 2) {
      const arc = k === 2 ? 0.9 : 0.35, at = q2 => { const q = Math.min(1, q2); return proj(x1 + (x2 - x1) * q, y1 + (y2 - y1) * q, 0.35 + Math.sin(q * Math.PI) * arc * Math.hypot(x2 - x1, y2 - y1) / 4); };
      const ft = Math.min(1, t / 0.85);
      if (k === 1) { for (let i = 1; i < 9; i++) { const p = at(Math.max(0, ft - i * 0.045)); g.fillStyle = `rgba(190,190,190,${0.32 - i * 0.032})`; g.beginPath(); g.arc(p.x, p.y, 2 + i * 1.1, 0, 7); g.fill(); } }
      if (t < 0.85) { const p = at(ft); g.fillStyle = k === 1 ? '#ffd07a' : '#fff3b0'; g.beginPath(); g.arc(p.x, p.y, k === 1 ? 2.8 : 2.4, 0, 7); g.fill(); if (k === 1) { g.fillStyle = 'rgba(255,120,30,.6)'; g.beginPath(); g.arc(p.x, p.y, 5, 0, 7); g.fill(); } }
      else { const r = (t - 0.85) / 0.15, p = proj(x2, y2, 0.1); g.fillStyle = `rgba(255,${160 - r * 80 | 0},50,${1 - r})`; g.beginPath(); g.arc(p.x, p.y, 7 + r * 12, 0, 7); g.fill(); }
    } else if (k === 6) {                                         // bomb: falls from the bomber, then a big explosion
      const fall = 0.25;
      if (t < fall) { const q = t / fall, p = proj(x1 + (x2 - x1) * q, y1 + (y2 - y1) * q, 2.0 * (1 - q * q)); g.fillStyle = '#1d1f22'; g.beginPath(); g.ellipse(p.x, p.y, 2.4, 4.5, 0.3, 0, 7); g.fill(); g.fillStyle = '#5a5e63'; g.fillRect(p.x - 3, p.y - 6, 6, 1.6); return true; }
      if (!f.sub) f.sub = { e: [4, x2, y2, x2, y2], t0: f.t0 + f.dur * fall, dur: f.dur * (1 - fall), seed: f.seed };
      return effect(g, f.sub, now) || true;
    } else if (k === 5) {                                         // upgrade complete: golden ring and rising sparkles
      const base = proj(x1, y1, 0); g.strokeStyle = `rgba(255,215,90,${1 - t})`; g.lineWidth = 2.5; g.beginPath(); g.ellipse(base.x, base.y, 20 + t * 50, 10 + t * 25, 0, 0, 7); g.stroke();
      for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, r = 20 + (i % 3) * 8, p = proj(x1 + Math.cos(a) * r / HW / 1.4, y1 + Math.sin(a) * r / HW / 1.4, t * 1.6 + (i % 4) * 0.1); g.fillStyle = `rgba(255,${220 - (i % 3) * 30},120,${1 - t})`; g.beginPath(); g.arc(p.x, p.y, 2.2, 0, 7); g.fill(); }
    } else {
      const big = k === 4, R0 = (big ? 1.5 : 0.75) * HW, base = proj(x1, y1, 0), c0 = proj(x1, y1, 0.25);
      if (t < 0.35) { const q = t / 0.35; g.strokeStyle = `rgba(255,230,180,${0.6 * (1 - q)})`; g.lineWidth = 2 + (big ? 3 : 1.5) * (1 - q); g.beginPath(); g.ellipse(base.x, base.y, R0 * 1.6 * q, R0 * 0.8 * q, 0, 0, 7); g.stroke(); }
      if (t < 0.12) { g.fillStyle = `rgba(255,255,220,${1 - t / 0.12})`; g.beginPath(); g.arc(c0.x, c0.y, R0 * 0.7, 0, 7); g.fill(); }
      for (let i = 0; i < (big ? 7 : 4); i++) { const a = seed + i * 1.9, q = Math.min(1, t * 1.3); const sx = c0.x + Math.cos(a) * R0 * 0.4 * q + q * 8, sy = c0.y - q * R0 * 1.6 + Math.sin(a) * R0 * 0.2; g.fillStyle = `rgba(${40 + i * 6},${36 + i * 5},${32 + i * 4},${0.55 * (1 - t)})`; g.beginPath(); g.arc(sx, sy, R0 * (0.25 + 0.45 * q), 0, 7); g.fill(); }
      if (t < 0.6) { const q = t / 0.6; for (let i = 0; i < (big ? 8 : 5); i++) { const a = seed * 3 + i * 2.4, d = R0 * 0.4 * Math.sqrt(q) * (0.5 + (i % 3) * 0.25); const bx = c0.x + Math.cos(a) * d, by = c0.y + Math.sin(a) * d * 0.6 - q * R0 * 0.3, br = R0 * (0.25 + 0.3 * q) * (1 - q * 0.5); const gr = g.createRadialGradient(bx, by, 0, bx, by, br); gr.addColorStop(0, `rgba(255,250,200,${1 - q})`); gr.addColorStop(0.4, `rgba(255,${170 - q * 90 | 0},40,${1 - q})`); gr.addColorStop(1, 'rgba(180,40,10,0)'); g.fillStyle = gr; g.beginPath(); g.arc(bx, by, br, 0, 7); g.fill(); } }
      for (let i = 0; i < (big ? 14 : 7); i++) { const a = seed * 7 + i * 2.17, sp = R0 * (0.9 + (i % 4) * 0.35), q = Math.min(1, t * 1.6); const dx = c0.x + Math.cos(a) * sp * q, dy = c0.y + Math.sin(a) * sp * q * 0.5 - Math.sin(q * Math.PI) * R0 * 0.8;
        if (i % 3 === 0) { g.fillStyle = `rgba(255,200,90,${1 - q})`; g.fillRect(dx, dy, 2, 2); } else { g.fillStyle = `rgba(30,28,25,${1 - t})`; g.save(); g.translate(dx, dy); g.rotate(a + q * 6); g.fillRect(-2.5, -1.5, 5, 3); g.restore(); } }
    }
    return true;
  }
  return { unitZ, buildingShadow, groundFx, grade, THEMES, theme, HW, HH, ZH, proj, unproj, groundTransform, ground, props, drawProp, minimapBase, unit, building, BH, hpBar, effect, DUR, scorchLayer, resetScorch, addScorch, hash };
})();
