import { STAMPS, itemName, itemSize } from './stamps.js';
import { rad } from './geometry.js';

// Мел: один человек, один цвет. Для бумаги те же цвета темнее, чтобы читались.
export const CHALK = ['#f6f2e7', '#ffd84d', '#ff93b0', '#7ecbff', '#a4e57c', '#ffb066'];
export const INK = ['#27364f', '#8a6200', '#b8245a', '#0c639f', '#377016', '#a8480a'];
export const CHALK_NAMES = ['белый', 'жёлтый', 'розовый', 'голубой', 'зелёный', 'оранжевый'];
export const ASPHALT = '#3a3e42';
export const PAPER = '#efe9da';
export const colorIndex = (doc, tag) => Math.max(0, doc.authors.findIndex((a) => a.tag === tag)) % CHALK.length;

let seed = 7;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const tile = (size, paint) => {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d'), size);
  return c;
};
let grain, asphaltTile;
const textures = () => {
  grain ||= tile(256, (g, s) => {
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(0,0,0,${0.15 + rand() * 0.6})`; g.fillRect(rand() * s, rand() * s, 1 + rand() * 1.3, 1 + rand() * 1.3); }
  });
  asphaltTile ||= tile(256, (g, s) => {
    g.fillStyle = ASPHALT; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 6500; i++) { const v = rand() > 0.5 ? 255 : 0; g.fillStyle = `rgba(${v},${v},${v},${rand() * 0.11})`; g.fillRect(rand() * s, rand() * s, 1 + rand() * 1.6, 1 + rand() * 1.6); }
  });
};
export function paintAsphalt(ctx, w, h, dx = 0, dy = 0) {
  textures();
  ctx.save();
  const p = ctx.createPattern(asphaltTile, 'repeat');
  p.setTransform(new DOMMatrix([1, 0, 0, 1, dx % 256, dy % 256]));
  ctx.fillStyle = p;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

const layers = new Map();
function layerFor(name, w, h) {
  let c = layers.get(name);
  if (!c) layers.set(name, (c = document.createElement('canvas')));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w, h);
  return [c, g];
}

function strokeLine(g, pts) {
  g.beginPath();
  g.moveTo(...pts[0]);
  if (pts.length === 1) g.lineTo(pts[0][0] + 0.1, pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  }
  if (pts.length > 1) g.lineTo(...pts.at(-1));
  g.stroke();
}

// view: at({x,y}) -> [px,py]; k — пикселей в единице рисунка; rot — поворот в радианах.
export function drawDoc(ctx, doc, view, { theme = 'chalk', w, h, dpr = 1, alpha = 1, gone = [], captions = true, layer = 'main' } = {}) {
  if (alpha <= 0.01) return;
  textures();
  const W = Math.round(w * dpr), H = Math.round(h * dpr);
  const [c, g] = layerFor(layer, W, H);
  g.scale(dpr, dpr);
  g.lineCap = g.lineJoin = 'round';
  const palette = theme === 'chalk' ? CHALK : INK;
  const base = Math.max(1.8, 6.5 * view.k);
  const caps = [];
  for (const it of doc.items) {
    g.strokeStyle = g.fillStyle = palette[colorIndex(doc, it.a)];
    g.globalAlpha = gone.includes(it.id) ? 0.45 : 1;
    if (it.k === 'l') {
      g.lineWidth = base * 1.15;
      strokeLine(g, it.p.map(([x, y]) => view.at({ x, y })));
      continue;
    }
    const st = STAMPS[it.t];
    const [px, py] = view.at(it);
    const k = view.k * it.s;
    const { w: iw, h: ih } = itemSize(it);
    const turn = view.rot + rad(it.r);
    if (st.id !== 'text') {
      g.save();
      g.translate(px, py); g.rotate(turn); g.scale(k, k);
      g.lineWidth = (base * 0.8) / k;
      if (gone.includes(it.id)) g.setLineDash([9 / it.s, 9 / it.s]);
      g.stroke(new Path2D(st.path(it.l)));
      g.restore();
    }
    if (captions && (it.text || !st.quiet)) {
      const drop = st.id === 'text' ? 0 : ((Math.abs(Math.sin(turn)) * iw + Math.abs(Math.cos(turn)) * ih) / 2) * view.k;
      caps.push({ it, px, py: py + drop, center: st.id === 'text' });
    }
  }
  // Подписи всегда ровно по экрану.
  g.textAlign = 'center';
  for (const { it, px, py, center } of caps) {
    const size = Math.max(center ? 13 : 11, Math.min(center ? 60 : 26, (center ? 38 * it.s : 27) * view.k));
    g.globalAlpha = gone.includes(it.id) ? 0.55 : 1;
    g.fillStyle = palette[colorIndex(doc, it.a)];
    g.font = `${size}px Neucha, cursive`;
    g.textBaseline = center ? 'middle' : 'top';
    if (theme !== 'chalk') { g.strokeStyle = 'rgba(239,233,218,.9)'; g.lineWidth = 4; g.strokeText(itemName(it), px, py + (center ? 0 : 3)); }
    else { g.globalCompositeOperation = 'destination-out'; g.lineWidth = 5; g.strokeText(itemName(it), px, py + (center ? 0 : 3)); g.globalCompositeOperation = 'source-over'; }
    g.fillText(itemName(it), px, py + (center ? 0 : 3));
  }
  g.globalAlpha = 1;
  if (theme === 'chalk') {
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = g.createPattern(grain, 'repeat');
    g.fillRect(0, 0, w, h);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha;
  ctx.drawImage(c, 0, 0);
  ctx.restore();
}

export function docBounds(doc) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const add = (x, y) => { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); };
  for (const it of doc.items) {
    if (it.k === 'l') it.p.forEach(([x, y]) => add(x, y));
    else { const s = itemSize(it); const r = Math.hypot(s.w, s.h) / 2; add(it.x - r, it.y - r); add(it.x + r, it.y + r + 20); }
  }
  return a === Infinity ? { x0: 0, y0: 0, x1: 1000, y1: 1000 } : { x0: a, y0: b, x1: c, y1: d };
}
export function flatView(cx, cy, k, w, h) {
  return { k, rot: 0, at: (p) => [w / 2 + (p.x - cx) * k, h / 2 + (p.y - cy) * k], back: (px, py) => ({ x: cx + (px - w / 2) / k, y: cy + (py - h / 2) / k }) };
}
export function fitCamera(b, w, h, pad = 24, maxK = 1.2) {
  const k = Math.min(maxK, (w - pad * 2) / Math.max(200, b.x1 - b.x0), (h - pad * 2) / Math.max(200, b.y1 - b.y0));
  return { cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, k: Math.max(0.05, k) };
}
export function sizeCanvas(canvas) {
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h, dpr };
}
