// Jungle Front – all artwork is drawn in code (no image files), in tile units.
'use strict';
const R = (() => {
  const D = window.DEFS, N = D.MAP;
  const TERRAIN_PX = 48;                               // terrain cache resolution per tile
  function hash(x, y, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

  // ---------- terrain (rendered once per match) ----------
  function terrain(map) {
    const c = document.createElement('canvas'); c.width = c.height = N * TERRAIN_PX;
    const g = c.getContext('2d'); g.scale(TERRAIN_PX, TERRAIN_PX);
    const T = D.T, t = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? T.GRASS : map.tiles[y * N + x]);
    // grass base with soft colour variation
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = hash(x, y); g.fillStyle = `hsl(${92 + v * 14},${38 + v * 10}%,${30 + v * 6}%)`; g.fillRect(x, y, 1.02, 1.02);
    }
    for (let i = 0; i < N * N * 3; i++) { const x = hash(i, 1) * N, y = hash(i, 2) * N, v = hash(i, 3); g.fillStyle = v < 0.5 ? 'rgba(20,50,10,.18)' : 'rgba(190,210,120,.12)'; g.beginPath(); g.ellipse(x, y, 0.35 + v * 0.5, 0.2 + v * 0.3, v * 3, 0, 7); g.fill(); }
    // dirt patches & sand / shores
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.SAND) { g.fillStyle = '#b79b62'; g.beginPath(); g.arc(x + 0.5, y + 0.5, 0.78, 0, 7); g.fill(); }
    for (const o of map.oil) { g.fillStyle = '#6b5a3a'; g.beginPath(); g.ellipse(o.x + 1, o.y + 1, 1.35, 1.15, 0.3, 0, 7); g.fill(); }
    // water
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.WATER) { g.fillStyle = '#2c6e8f'; g.beginPath(); g.arc(x + 0.5, y + 0.5, 0.74, 0, 7); g.fill(); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.WATER) {
      g.fillStyle = '#1f5675'; g.fillRect(x - 0.02, y - 0.02, 1.04, 1.04);
      if (hash(x, y, 5) < 0.4) { g.strokeStyle = 'rgba(200,235,255,.25)'; g.lineWidth = 0.05; g.beginPath(); const yy = y + 0.3 + hash(x, y, 6) * 0.4; g.moveTo(x + 0.15, yy); g.quadraticCurveTo(x + 0.5, yy - 0.12, x + 0.85, yy); g.stroke(); }
    }
    // oil puddles
    for (const o of map.oil) {
      const gr = g.createRadialGradient(o.x + 0.8, o.y + 0.8, 0.1, o.x + 1, o.y + 1, 0.9); gr.addColorStop(0, '#3a3550'); gr.addColorStop(0.6, '#121018'); gr.addColorStop(1, '#121018');
      g.fillStyle = gr; g.beginPath(); g.ellipse(o.x + 1, o.y + 1, 0.85, 0.65, 0.3, 0, 7); g.fill();
      g.fillStyle = 'rgba(150,120,255,.25)'; g.beginPath(); g.ellipse(o.x + 0.75, o.y + 0.85, 0.25, 0.1, 0.3, 0, 7); g.fill();
    }
    // rocks
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.ROCK) for (let k = 0; k < 3; k++) {
      const cx = x + 0.2 + hash(x, y, k) * 0.6, cy = y + 0.2 + hash(x, y, k + 9) * 0.6, r = 0.32 + hash(x, y, k + 4) * 0.25;
      g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(cx + 0.1, cy + 0.12, r, r * 0.8, 0, 0, 7); g.fill();
      const gr = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r); gr.addColorStop(0, '#a8a29a'); gr.addColorStop(1, '#58534d');
      g.fillStyle = gr; g.beginPath(); for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2, rr = r * (0.75 + hash(x * 7 + i, y, k) * 0.35); g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.85); } g.fill();
    }
    // jungle canopy (drawn last so trees overhang neighbouring tiles)
    const trees = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (t(x, y) === T.JUNGLE) for (let k = 0; k < 2; k++) trees.push([x + hash(x, y, k + 20), y + hash(x, y, k + 30), 0.42 + hash(x, y, k + 40) * 0.35, hash(x, y, k + 50)]);
    trees.sort((a, b) => a[1] - b[1]);
    for (const [x, y, r] of trees) { g.fillStyle = 'rgba(0,15,0,.35)'; g.beginPath(); g.arc(x + 0.12, y + 0.16, r, 0, 7); g.fill(); }
    for (const [x, y, r, v] of trees) {
      const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      gr.addColorStop(0, `hsl(${100 + v * 25},55%,${36 + v * 8}%)`); gr.addColorStop(1, `hsl(${115 + v * 20},60%,${14 + v * 5}%)`);
      g.fillStyle = gr; g.beginPath(); for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, rr = r * (0.82 + 0.18 * Math.sin(i * 2.3 + v * 9)); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill();
    }
    return c;
  }
  function minimapBase(map) {
    const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); const img = g.createImageData(N, N);
    const col = { 0: [70, 105, 45], 1: [28, 70, 25], 2: [30, 85, 120], 3: [110, 105, 98], 4: [170, 150, 100] };
    for (let i = 0; i < N * N; i++) { const k = col[map.tiles[i]]; img.data.set([k[0], k[1], k[2], 255], i * 4); }
    for (const o of map.oil) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) img.data.set([20, 18, 26, 255], ((o.y + dy) * N + o.x + dx) * 4);
    g.putImageData(img, 0, 0); return c;
  }

  // ---------- helpers ----------
  const col = o => D.COLORS[o], dark = o => D.COLORS_DARK[o], light = o => D.COLORS_LIGHT[o];
  function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function shadow(g, x, y, rx, ry) { g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x + 0.08, y + 0.1, rx, ry, 0, 0, 7); g.fill(); }

  // ---------- units (centre x,y; angles in radians) ----------
  function unit(g, type, o, x, y, ang, tang, flash, now) {
    g.save(); g.translate(x, y); g.lineJoin = 'round';
    if (type === 'rifle' || type === 'rocket') {
      shadow(g, 0, 0, 0.2, 0.15);
      g.rotate(ang);
      const step = Math.sin(now / 90 + x * 9) * 0.04;
      g.fillStyle = '#2b2a22'; g.fillRect(-0.06 + step, -0.12, 0.1, 0.07); g.fillRect(-0.06 - step, 0.05, 0.1, 0.07); // boots
      g.fillStyle = col(o); g.strokeStyle = dark(o); g.lineWidth = 0.035; g.beginPath(); g.ellipse(0, 0, 0.13, 0.17, 0, 0, 7); g.fill(); g.stroke();
      if (type === 'rocket') { g.fillStyle = '#3d4a2c'; g.fillRect(-0.05, 0.06, 0.38, 0.08); g.fillStyle = '#c9a227'; g.fillRect(0.31, 0.065, 0.04, 0.07); }
      else { g.strokeStyle = '#1b1b1b'; g.lineWidth = 0.045; g.beginPath(); g.moveTo(0.02, 0.07); g.lineTo(0.3, 0.07); g.stroke(); }
      g.fillStyle = '#d8b48a'; g.beginPath(); g.arc(0.02, 0, 0.075, 0, 7); g.fill();
      g.fillStyle = type === 'rocket' ? '#4b5a33' : '#55642f'; g.beginPath(); g.arc(0.0, 0, 0.07, Math.PI * 0.5, Math.PI * 1.5); g.fill();
      if (flash) { g.fillStyle = '#ffe08a'; g.beginPath(); g.arc(type === 'rocket' ? 0.38 : 0.33, 0.07, 0.07, 0, 7); g.fill(); }
    } else if (type === 'jeep') {
      shadow(g, 0, 0, 0.42, 0.3); g.rotate(ang);
      g.fillStyle = '#1d1d1d'; for (const [wx, wy] of [[-0.24, -0.25], [0.2, -0.25], [-0.24, 0.19], [0.2, 0.19]]) rrect(g, wx, wy, 0.16, 0.07, 0.02), g.fill();
      g.fillStyle = col(o); g.strokeStyle = dark(o); g.lineWidth = 0.04; rrect(g, -0.36, -0.21, 0.72, 0.42, 0.09); g.fill(); g.stroke();
      g.fillStyle = 'rgba(0,0,0,.25)'; rrect(g, 0.12, -0.17, 0.2, 0.34, 0.05); g.fill();
      g.fillStyle = '#9fc3d8'; rrect(g, 0.06, -0.16, 0.08, 0.32, 0.03); g.fill();
      g.restore(); g.save(); g.translate(x, y); g.rotate(tang);
      g.fillStyle = '#333'; g.beginPath(); g.arc(-0.08, 0, 0.09, 0, 7); g.fill(); g.strokeStyle = '#222'; g.lineWidth = 0.05; g.beginPath(); g.moveTo(-0.08, 0); g.lineTo(0.22, 0); g.stroke();
      if (flash) { g.fillStyle = '#ffe08a'; g.beginPath(); g.arc(0.27, 0, 0.07, 0, 7); g.fill(); }
    } else if (type === 'tank') {
      shadow(g, 0, 0, 0.48, 0.38); g.rotate(ang);
      g.fillStyle = '#262626'; rrect(g, -0.42, -0.34, 0.84, 0.16, 0.05); g.fill(); rrect(g, -0.42, 0.18, 0.84, 0.16, 0.05); g.fill();
      g.strokeStyle = '#4a4a4a'; g.lineWidth = 0.02; const tread = (now / 60 % 1) * 0.12; for (let k = -0.4 + tread; k < 0.42; k += 0.12) { g.beginPath(); g.moveTo(k, -0.34); g.lineTo(k, -0.18); g.moveTo(k, 0.18); g.lineTo(k, 0.34); g.stroke(); }
      const gr = g.createLinearGradient(0, -0.25, 0, 0.25); gr.addColorStop(0, light(o)); gr.addColorStop(0.5, col(o)); gr.addColorStop(1, dark(o));
      g.fillStyle = gr; g.strokeStyle = dark(o); g.lineWidth = 0.04; rrect(g, -0.38, -0.24, 0.76, 0.48, 0.08); g.fill(); g.stroke();
      g.restore(); g.save(); g.translate(x, y); g.rotate(tang);
      g.fillStyle = '#2f2f2f'; g.fillRect(0.05, -0.045, 0.5, 0.09);
      const tg = g.createRadialGradient(-0.05, -0.06, 0.02, 0, 0, 0.22); tg.addColorStop(0, light(o)); tg.addColorStop(1, dark(o));
      g.fillStyle = tg; g.beginPath(); g.arc(0, 0, 0.2, 0, 7); g.fill(); g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 0.03; g.stroke();
      if (flash) { g.fillStyle = '#ffd36b'; g.beginPath(); g.arc(0.6, 0, 0.12, 0, 7); g.fill(); }
    }
    g.restore();
  }

  // ---------- buildings (tile x,y of top-left) ----------
  function building(g, type, o, x, y, progress, tang, now) {
    const s = D.BUILDINGS[type].size; g.save(); g.translate(x, y);
    g.globalAlpha = progress < 1 ? 0.45 + progress * 0.4 : 1;
    // foundation
    g.fillStyle = 'rgba(0,0,0,.35)'; rrect(g, 0.12, 0.16, s - 0.1, s - 0.1, 0.12); g.fill();
    g.fillStyle = '#8d8a80'; g.strokeStyle = '#5c5a53'; g.lineWidth = 0.05; rrect(g, 0.06, 0.06, s - 0.12, s - 0.12, 0.12); g.fill(); g.stroke();
    g.fillStyle = col(o); g.fillRect(0.06, s - 0.24, s - 0.12, 0.1);
    const c = s / 2;
    if (type === 'hq') {
      g.fillStyle = '#4b4d52'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + Math.PI / 8; g.lineTo(c + Math.cos(a) * 0.82, c + Math.sin(a) * 0.82); } g.closePath(); g.fill();
      const gr = g.createLinearGradient(c - 0.6, c - 0.6, c + 0.6, c + 0.6); gr.addColorStop(0, light(o)); gr.addColorStop(1, dark(o));
      g.fillStyle = gr; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + Math.PI / 8; g.lineTo(c + Math.cos(a) * 0.55, c + Math.sin(a) * 0.55); } g.closePath(); g.fill();
      g.fillStyle = '#2a2b2e'; g.beginPath(); g.arc(c, c, 0.22, 0, 7); g.fill();
      g.strokeStyle = '#ddd'; g.lineWidth = 0.04; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(now / 900) * 0.35, c + Math.sin(now / 900) * 0.35); g.stroke();
      g.fillStyle = '#eee'; g.beginPath(); g.arc(c + Math.cos(now / 900) * 0.35, c + Math.sin(now / 900) * 0.35, 0.08, 0, 7); g.fill();
      g.fillStyle = (now / 500 | 0) % 2 ? '#ff5' : '#552'; g.beginPath(); g.arc(c - 0.5, c - 0.5, 0.05, 0, 7); g.fill();
    } else if (type === 'power') {
      for (const [cx, cy] of [[0.62, 0.7], [1.38, 1.25]]) {
        const gr = g.createRadialGradient(cx - 0.12, cy - 0.12, 0.05, cx, cy, 0.42); gr.addColorStop(0, '#d9d6cc'); gr.addColorStop(1, '#7c786d');
        g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 0.4, 0, 7); g.fill(); g.fillStyle = '#3a3833'; g.beginPath(); g.arc(cx, cy, 0.22, 0, 7); g.fill();
        if (progress >= 1) for (let k = 0; k < 3; k++) { const t = ((now / 1400 + k / 3 + cx) % 1); g.fillStyle = `rgba(240,240,240,${0.35 * (1 - t)})`; g.beginPath(); g.arc(cx + t * 0.3, cy - t * 0.6, 0.15 + t * 0.25, 0, 7); g.fill(); }
      }
      g.fillStyle = col(o); g.fillRect(1.15, 0.35, 0.5, 0.35); g.fillStyle = '#ffd400'; g.beginPath(); g.moveTo(1.42, 0.38); g.lineTo(1.3, 0.55); g.lineTo(1.42, 0.55); g.lineTo(1.35, 0.68); g.lineTo(1.52, 0.5); g.lineTo(1.4, 0.5); g.closePath(); g.fill();
    } else if (type === 'barracks') {
      for (const [bx, by] of [[0.25, 0.3], [0.25, 1.0]]) { const gr = g.createLinearGradient(0, by, 0, by + 0.55); gr.addColorStop(0, '#7a8a52'); gr.addColorStop(0.5, '#5d6b3c'); gr.addColorStop(1, '#45512c'); g.fillStyle = gr; rrect(g, bx, by, 1.2, 0.55, 0.08); g.fill(); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 0.03; g.beginPath(); g.moveTo(bx, by + 0.275); g.lineTo(bx + 1.2, by + 0.275); g.stroke(); }
      g.strokeStyle = '#333'; g.lineWidth = 0.04; g.beginPath(); g.moveTo(1.65, 0.3); g.lineTo(1.65, 1.2); g.stroke();
      g.fillStyle = col(o); g.beginPath(); const w = Math.sin(now / 200) * 0.05; g.moveTo(1.65, 0.3); g.lineTo(1.95, 0.4 + w); g.lineTo(1.65, 0.55); g.fill();
    } else if (type === 'factory') {
      const gr = g.createLinearGradient(0.2, 0, 1.8, 0); gr.addColorStop(0, '#6d7077'); gr.addColorStop(0.5, '#9a9da3'); gr.addColorStop(1, '#5c5f66');
      g.fillStyle = gr; rrect(g, 0.2, 0.2, 1.6, 1.25, 0.08); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 0.03; for (let k = 0.35; k < 1.8; k += 0.2) { g.beginPath(); g.moveTo(k, 0.22); g.lineTo(k, 1.43); g.stroke(); }
      g.fillStyle = '#2d2d2d'; g.fillRect(0.55, 1.35, 0.9, 0.42); g.fillStyle = '#f5c400'; for (let k = 0; k < 5; k++) g.fillRect(0.55 + k * 0.18, 1.35, 0.09, 0.07);
      g.fillStyle = col(o); g.fillRect(0.3, 0.3, 0.35, 0.2);
    } else if (type === 'pump') {
      g.strokeStyle = '#3b3b3b'; g.lineWidth = 0.08; g.beginPath(); g.moveTo(0.5, 1.7); g.lineTo(1, 0.5); g.lineTo(1.5, 1.7); g.stroke();
      const a = progress >= 1 ? Math.sin(now / 350) * 0.35 : 0;
      g.save(); g.translate(1, 0.6); g.rotate(a); g.fillStyle = col(o); g.strokeStyle = dark(o); g.lineWidth = 0.03; rrect(g, -0.7, -0.08, 1.2, 0.16, 0.05); g.fill(); g.stroke(); g.fillStyle = '#222'; g.beginPath(); g.arc(-0.7, 0, 0.14, 0, 7); g.fill(); g.restore();
      g.fillStyle = '#5a4630'; rrect(g, 1.2, 1.25, 0.6, 0.5, 0.1); g.fill(); g.fillStyle = '#16131b'; g.beginPath(); g.ellipse(1.5, 1.35, 0.22, 0.08, 0, 0, 7); g.fill();
    } else if (type === 'turret') {
      g.fillStyle = '#55524b'; g.beginPath(); g.arc(c, c, 0.4, 0, 7); g.fill();
      g.save(); g.translate(c, c); g.rotate(tang); g.fillStyle = '#2a2a2a'; g.fillRect(0, -0.05, 0.5, 0.1); g.fillRect(0, 0.06, 0.45, 0.06);
      const tg = g.createRadialGradient(-0.05, -0.05, 0.02, 0, 0, 0.25); tg.addColorStop(0, light(o)); tg.addColorStop(1, dark(o)); g.fillStyle = tg; g.beginPath(); g.arc(0, 0, 0.24, 0, 7); g.fill(); g.restore();
    }
    g.globalAlpha = 1;
    if (progress < 1) {                                      // scaffolding + progress
      g.strokeStyle = 'rgba(255,200,60,.8)'; g.lineWidth = 0.04; g.setLineDash([0.12, 0.1]); g.strokeRect(0.1, 0.1, s - 0.2, s - 0.2); g.setLineDash([]);
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0.2, c - 0.08, s - 0.4, 0.16); g.fillStyle = '#ffc83c'; g.fillRect(0.22, c - 0.06, (s - 0.44) * progress, 0.12);
    }
    g.restore();
  }
  function hpBar(g, x, y, w, frac, o) {
    g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(x - 0.02, y - 0.02, w + 0.04, 0.12);
    g.fillStyle = frac > 0.55 ? '#4ade80' : frac > 0.28 ? '#facc15' : '#ef4444'; g.fillRect(x, y, w * Math.max(0, frac), 0.08);
  }
  // ---------- effects ----------
  function effect(g, f, now) {
    const t = (now - f.t0) / f.dur; if (t >= 1) return false;
    const [k, x1, y1, x2, y2] = f.e;
    if (k === 0) { g.strokeStyle = `rgba(255,230,140,${1 - t})`; g.lineWidth = 0.035; g.beginPath(); g.moveTo(x1 + (x2 - x1) * t * 0.6, y1 + (y2 - y1) * t * 0.6); g.lineTo(x2, y2); g.stroke(); }
    else if (k === 1 || k === 2) {
      const px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t;
      if (k === 1) { for (let i = 1; i < 6; i++) { const q = Math.max(0, t - i * 0.05); g.fillStyle = `rgba(200,200,200,${0.25 - i * 0.04})`; g.beginPath(); g.arc(x1 + (x2 - x1) * q, y1 + (y2 - y1) * q, 0.06 + i * 0.02, 0, 7); g.fill(); } g.fillStyle = '#ffb347'; g.beginPath(); g.arc(px, py, 0.07, 0, 7); g.fill(); }
      else { g.fillStyle = '#fff1a8'; g.beginPath(); g.arc(px, py, 0.06, 0, 7); g.fill(); }
      if (t > 0.85) { const r = (t - 0.85) / 0.15; g.fillStyle = `rgba(255,170,60,${1 - r})`; g.beginPath(); g.arc(x2, y2, 0.15 + r * 0.25, 0, 7); g.fill(); }
    } else {
      const big = k === 4, R0 = big ? 1.1 : 0.55;
      g.fillStyle = `rgba(255,${(200 - t * 150) | 0},60,${(1 - t) * 0.9})`; g.beginPath(); g.arc(x1, y1, R0 * (0.3 + t), 0, 7); g.fill();
      g.fillStyle = `rgba(60,55,50,${(1 - t) * 0.6})`; g.beginPath(); g.arc(x1 + t * 0.2, y1 - t * 0.5, R0 * (0.2 + t * 0.8), 0, 7); g.fill();
      for (let i = 0; i < (big ? 8 : 4); i++) { const a = i * 2.4 + x1, d = t * R0 * 1.6; g.fillStyle = `rgba(80,60,40,${1 - t})`; g.fillRect(x1 + Math.cos(a) * d, y1 + Math.sin(a) * d, 0.08, 0.08); }
    }
    return true;
  }
  return { terrain, minimapBase, unit, building, hpBar, effect, TERRAIN_PX, hash };
})();
