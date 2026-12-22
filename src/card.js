import { AD, SITE_LABEL } from './config.js';
import { applyFit } from './geometry.js';
import { docBounds, drawDoc, fitCamera, flatView, paintAsphalt, PAPER } from './render.js';
import { drawShifts, solvedBounds } from './compare.js';

const W = 1080, H = 1350, SHIFT = 92;
let logo;
const loadLogo = () => (logo ||= new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { logo = null; ok(null); }; i.src = 'skyrim.png'; }));
function wrap(ctx, text, width) {
  const out = [''];
  for (const w of text.split(' ')) { const next = (out.at(-1) + ' ' + w).trim(); if (ctx.measureText(next).width > width && out.at(-1)) out.push(w); else out[out.length - 1] = next; }
  return out;
}
// Без карты по умолчанию. mapShot передаётся только после явного выбора человека.
export async function makeCard(doc, S, mapShot = null) {
  await Promise.all([document.fonts.load('40px Neucha', 'Двор yard'), document.fonts.load('600 30px "Golos Text"', 'Двор yard')]);
  const mark = AD ? await loadLogo() : null;
  const FOOT = AD ? 300 : 230;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const panel = (y, h, paint) => { ctx.save(); ctx.beginPath(); ctx.rect(0, y, W, h); ctx.clip(); ctx.translate(0, y); paint(h); ctx.restore(); };
  // Рисуем слой в отдельный холст: drawDoc кладёт слой от левого верхнего угла.
  const layer = (h, fn) => { const l = document.createElement('canvas'); l.width = W; l.height = h; fn(l.getContext('2d')); ctx.drawImage(l, 0, 0); };
  const title = (text, color, bg) => {
    ctx.font = '58px Neucha'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, ctx.measureText(text).width + 72, 88); }
    ctx.fillStyle = color; ctx.fillText(text, 36, 18);
  };
  const ph = S ? (H - FOOT) / 2 : H - FOOT;
  const b = S ? solvedBounds(doc, S) : docBounds(doc);
  const cam = fitCamera(b, W, ph - 80, 40, 2);
  const mem = flatView(cam.cx, cam.cy - 40 / cam.k, cam.k, W, ph);
  panel(0, ph, () => {
    paintAsphalt(ctx, W, ph);
    layer(ph, (g) => drawDoc(g, doc, mem, { w: W, h: ph, layer: 'card' }));
    title(doc.title || 'Как я помню двор', '#ffd84d');
  });
  if (S) panel(ph, ph, () => {
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, ph);
    let v0 = mem, v1;
    if (mapShot) {
      // Снимок сделан той же камерой с полем 26 при ширине 540.
      const half = fitCamera(b, W / 2, ph / 2, 26, 1.4);
      v0 = flatView(half.cx, half.cy, half.k * 2, W, ph);
      ctx.drawImage(mapShot, 0, 0, W, ph);
    }
    const inv = (m) => {
      const x = (m.x - S.fit.to.x) / S.fit.scale, y = (m.y - S.fit.to.y) / S.fit.scale, co = Math.cos(S.fit.rot), si = Math.sin(S.fit.rot);
      return { x: S.fit.from.x + x * co + y * si, y: S.fit.from.y - x * si + y * co };
    };
    v1 = { ...v0, at: (p) => v0.at(inv(S.warp(p, 1))) };
    drawShifts(ctx, S, { at: (p) => v0.at(inv(applyFit(S.fit, p))) }, v1, 0.9, 2);
    layer(ph, (g) => drawDoc(g, doc, v1, { theme: 'ink', w: W, h: ph, gone: S.gone, layer: 'card' }));
    title('Как на самом деле', '#27364f', mapShot ? 'rgba(239,233,218,.92)' : null);
    if (mapShot) {
      const text = '© OpenStreetMap contributors · openstreetmap.org/copyright · © OpenMapTiles · OpenFreeMap';
      ctx.font = '22px "Golos Text"'; const w = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillRect(W - w - 24, ph - 36, w + 24, 36);
      ctx.fillStyle = '#26292c'; ctx.textBaseline = 'middle'; ctx.fillText(text, W - w - 12, ph - 17);
    }
  });
  ctx.fillStyle = '#26292c'; ctx.fillRect(0, H - FOOT, W, FOOT);
  ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = '#f6f2e7';
  ctx.font = '600 32px "Golos Text"';
  const said = S ? S.lines.filter((l) => l.kind !== 'north')[0]?.text || S.lines[0]?.text : null;
  wrap(ctx, said || 'Нарисовано по памяти. А ты помнишь свой двор?', W - 72).slice(0, 3).forEach((t, i) => ctx.fillText(t, 36, H - FOOT + 28 + i * 43));
  ctx.font = '26px "Golos Text"'; ctx.fillStyle = '#c9c4b6'; ctx.fillText(SITE_LABEL, 36, H - (AD ? SHIFT + 44 : 52));
  if (AD) {
    ctx.fillStyle = '#f6f2e7'; ctx.fillRect(0, H - SHIFT, W, SHIFT);
    ctx.fillStyle = '#26292c'; ctx.fillRect(0, H - SHIFT, 112, SHIFT);
    if (mark) { const h = 74, w = (mark.width / mark.height) * h; ctx.drawImage(mark, 56 - w / 2, H - SHIFT + 9, w, h); }
    ctx.textBaseline = 'middle';
    ctx.font = '800 42px "Golos Text"'; ctx.fillText('SkyrimVPN', 136, H - SHIFT / 2 + 1);
    const x = 136 + ctx.measureText('SkyrimVPN').width + 26;
    ctx.font = '600 34px "Golos Text"'; ctx.fillText('@SkyrimVPN_bot', x, H - SHIFT / 2 + 2);
    ctx.textAlign = 'right'; ctx.font = '26px "Golos Text"'; ctx.fillText('Реклама', W - 36, H - SHIFT / 2 + 2);
  }
  return c;
}
