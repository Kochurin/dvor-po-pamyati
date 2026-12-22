import { distToLine, rad, simplify } from './geometry.js';
import { STAMPS, itemSize } from './stamps.js';
import { docBounds, drawDoc, fitCamera, flatView, paintAsphalt, sizeCanvas } from './render.js';
import { uid } from './store.js';
import { LIMITS } from './codec.js';

const TAP = 7; // пикселей: меньше этого палец не вёл, а нажал

export function createEditor(canvas, { onChange, onSelect, onPlaced, onFull }) {
  let doc = null;
  let cam = { cx: 500, cy: 500, k: 0.4 };
  let tool = 'chalk'; // chalk | hand | stamp
  let stampType = 0;
  let selected = null;
  let live = null; // линия или значок под пальцем
  let act = null;
  const undo = [], redo = [];
  const ptrs = new Map();
  let raf = 0;

  const size = () => ({ w: canvas.clientWidth, h: canvas.clientHeight });
  const view = () => { const { w, h } = size(); return flatView(cam.cx, cam.cy, cam.k, w, h); };
  const mine = (it) => it.a === doc.me;
  const sel = () => doc?.items.find((i) => i.id === selected) || null;
  const snap = () => JSON.stringify(doc.items);
  const ask = () => { if (!raf) raf = requestAnimationFrame(paint); };

  function remember(before = snap()) { undo.push(before); if (undo.length > 80) undo.shift(); redo.length = 0; }
  function changed() { onChange(doc, { undo: undo.length > 0, redo: redo.length > 0 }); ask(); }
  function select(id) { if (selected !== id) { selected = id; onSelect(sel()); } ask(); }
  const full = () => doc.items.length >= LIMITS.items && (onFull(), true);

  function handle(it) {
    const v = view();
    const [x, y] = v.at(it);
    const s = itemSize(it);
    const a = rad(it.r);
    const hx = (s.w / 2) * v.k + 24, hy = -(s.h / 2) * v.k - 24;
    return { x, y, hx: x + hx * Math.cos(a) - hy * Math.sin(a), hy: y + hx * Math.sin(a) + hy * Math.cos(a) };
  }

  function paint() {
    raf = 0;
    if (!doc || !canvas.clientWidth) return;
    const { ctx, w, h, dpr } = sizeCanvas(canvas);
    const v = view();
    paintAsphalt(ctx, w, h, -cam.cx * cam.k, -cam.cy * cam.k);
    const shown = live ? { ...doc, items: [...doc.items, live] } : doc;
    drawDoc(ctx, shown, v, { w, h, dpr });
    const it = sel();
    if (!it) return;
    ctx.save();
    ctx.strokeStyle = '#ffd84d'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
    if (it.k === 's') {
      const s = itemSize(it), p = handle(it);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(rad(it.r));
      const bw = s.w * v.k + 16, bh = s.h * v.k + 16;
      ctx.strokeRect(-bw / 2, -bh / 2, bw, bh); ctx.restore();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffd84d'; ctx.beginPath(); ctx.arc(p.hx, p.hy, 15, 0, 7); ctx.fill();
      ctx.strokeStyle = '#26292c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.hx, p.hy, 6.5, -0.6, 4.2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.hx + 1.5, p.hy - 5.5); ctx.lineTo(p.hx + 6.5, p.hy - 3.5); ctx.lineTo(p.hx + 7.5, p.hy - 9); ctx.stroke();
    } else {
      ctx.lineWidth = 2; ctx.beginPath();
      it.p.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](...v.at({ x, y }))); ctx.stroke();
    }
    ctx.restore();
  }

  function hit(px, py) {
    const v = view();
    const p = v.back(px, py);
    const slack = 14 / v.k;
    for (let i = doc.items.length - 1; i >= 0; i--) {
      const it = doc.items[i];
      if (!mine(it) || it.k !== 's') continue;
      const s = itemSize(it), a = -rad(it.r), dx = p.x - it.x, dy = p.y - it.y;
      const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(lx) < s.w / 2 + slack / 2 && Math.abs(ly) < s.h / 2 + slack / 2) return it;
    }
    for (let i = doc.items.length - 1; i >= 0; i--) {
      const it = doc.items[i];
      if (mine(it) && it.k === 'l' && distToLine([p.x, p.y], it.p) < slack) return it;
    }
    return null;
  }
  const makeStamp = (t, p) => ({ id: uid(), k: 's', a: doc.me, t, x: Math.round(p.x), y: Math.round(p.y), r: 0, s: 1, l: 1, text: '' });
  function place(t, p, text = '') {
    if (full()) return null;
    remember();
    const it = { ...makeStamp(t, p), text };
    doc.items.push(it);
    select(it.id); changed();
    return it;
  }

  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  canvas.addEventListener('pointerdown', (e) => {
    if (!doc) return;
    canvas.focus({ preventScroll: true, focusVisible: false });
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    ptrs.set(e.pointerId, [x, y]);
    if (ptrs.size === 2) {
      // Второй палец: это жест с картинкой, а не рисование.
      if (act?.before && act.moved) { doc.items = JSON.parse(act.before); }
      live = null;
      const [p, q] = [...ptrs.values()];
      act = { kind: 'pinch', d: Math.hypot(p[0] - q[0], p[1] - q[1]), m: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], cam: { ...cam } };
      return ask();
    }
    if (ptrs.size > 2) return;
    const cur = sel();
    if (e.button === 1 || e.button === 2) { act = { kind: 'pan', x, y, cam: { ...cam } }; return; }
    if (cur?.k === 's') {
      const h = handle(cur);
      if (Math.hypot(x - h.hx, y - h.hy) < 26) {
        act = { kind: 'turn', x, y, before: snap(), it: cur, a0: Math.atan2(y - h.y, x - h.x), d0: Math.hypot(x - h.x, y - h.y), r: cur.r, s: cur.s, c: [h.x, h.y] };
        return;
      }
    }
    const under = hit(x, y);
    if (under && (under.id === selected || (tool === 'hand'))) {
      act = { kind: 'move', x, y, before: snap(), it: under, from: structuredClone(under) };
      if (under.id !== selected) select(under.id);
      return;
    }
    const p = view().back(x, y);
    if (tool === 'stamp') { live = makeStamp(stampType, p); act = { kind: 'place', x, y }; return ask(); }
    if (tool === 'hand') { act = { kind: 'pan', x, y, cam: { ...cam }, tap: true }; return; }
    act = { kind: 'line', x, y, pts: [[p.x, p.y]], under };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const [x, y] = at(e);
    ptrs.set(e.pointerId, [x, y]);
    if (!act) return;
    if (act.kind === 'pinch') {
      if (ptrs.size < 2) return;
      const [p, q] = [...ptrs.values()];
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const k = clampK((act.cam.k * Math.hypot(p[0] - q[0], p[1] - q[1])) / Math.max(20, act.d));
      const { w, h } = size();
      const wx = act.cam.cx + (act.m[0] - w / 2) / act.cam.k, wy = act.cam.cy + (act.m[1] - h / 2) / act.cam.k;
      cam = keepNear({ k, cx: wx - (m[0] - w / 2) / k, cy: wy - (m[1] - h / 2) / k });
      return ask();
    }
    if (Math.hypot(x - act.x, y - act.y) > TAP) act.moved = true;
    if (!act.moved && act.kind !== 'place') return;
    const dx = (x - act.x) / cam.k, dy = (y - act.y) / cam.k;
    if (act.kind === 'pan') cam = keepNear({ ...act.cam, cx: act.cam.cx - (x - act.x) / act.cam.k, cy: act.cam.cy - (y - act.y) / act.cam.k });
    if (act.kind === 'move') {
      if (act.it.k === 's') { act.it.x = Math.round(act.from.x + dx); act.it.y = Math.round(act.from.y + dy); }
      else act.it.p = act.from.p.map(([a, b]) => [Math.round(a + dx), Math.round(b + dy)]);
    }
    if (act.kind === 'turn') {
      const a = Math.atan2(y - act.c[1], x - act.c[0]);
      let r = act.r + ((a - act.a0) * 180) / Math.PI;
      const q = Math.round(r / 90) * 90;
      if (Math.abs(r - q) < 5) r = q;
      act.it.r = ((Math.round(r / 3) * 3) % 360 + 360) % 360;
      act.it.s = clampS((act.s * Math.hypot(x - act.c[0], y - act.c[1])) / act.d0);
    }
    if (act.kind === 'place') { const p = view().back(x, y); live.x = p.x; live.y = p.y; }
    if (act.kind === 'line') {
      const evs = e.getCoalescedEvents?.() || [];
      for (const ev of evs.length ? evs : [e]) { const p = view().back(...at(ev)); act.pts.push([p.x, p.y]); }
      live = { id: 'live', k: 'l', a: doc.me, p: act.pts };
      if (selected) select(null);
    }
    ask();
  });

  function end(e, cancelled) {
    if (!ptrs.delete(e.pointerId) || !act) return;
    if (act.kind === 'pinch') { if (!ptrs.size) act = null; return; }
    const a = act;
    act = null;
    const ghost = live;
    live = null;
    if (cancelled) { if (a.before && a.moved) doc.items = JSON.parse(a.before); return ask(); }
    if (a.kind === 'line') {
      if (a.moved && !full()) {
        remember();
        const p = simplify(a.pts, Math.min(3, 1.2 / cam.k)).map(([x, y]) => [Math.round(x), Math.round(y)]);
        doc.items.push({ id: uid(), k: 'l', a: doc.me, p });
        changed();
      } else select(a.under?.id || null);
    } else if (a.kind === 'place') {
      const it = place(stampType, ghost);
      if (it) onPlaced(it);
    } else if ((a.kind === 'move' || a.kind === 'turn') && a.moved) { remember(a.before); changed(); }
    else if (a.kind === 'pan' && a.tap && !a.moved) select(null);
    ask();
  }
  canvas.addEventListener('pointerup', (e) => end(e, false));
  canvas.addEventListener('pointercancel', (e) => end(e, true));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(...at(e), Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  const clampK = (k) => Math.max(0.05, Math.min(3, k));
  const clampS = (s) => Math.max(0.4, Math.min(4, Math.round(s * 20) / 20));
  const keepNear = (c) => ({ k: c.k, cx: Math.max(-6000, Math.min(7000, c.cx)), cy: Math.max(-6000, Math.min(7000, c.cy)) });
  function zoomAt(x, y, f) {
    const { w, h } = size();
    const p = view().back(x, y);
    const k = clampK(cam.k * f);
    cam = keepNear({ k, cx: p.x - (x - w / 2) / k, cy: p.y - (y - h / 2) / k });
    ask();
  }
  function step(from, to) {
    if (!from.length) return;
    to.push(snap());
    doc.items = JSON.parse(from.pop());
    selected = null; onSelect(null); changed();
  }
  function edit(fn) { const it = sel(); if (!it) return; remember(); fn(it); changed(); onSelect(it); }

  canvas.addEventListener('keydown', (e) => {
    const it = sel();
    const d = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (it && d) { e.preventDefault(); edit((i) => { if (i.k === 's') { i.x += d[0]; i.y += d[1]; } else i.p = i.p.map(([x, y]) => [x + d[0], y + d[1]]); }); }
    if (it && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); api.removeSelected(); }
    if (e.key === 'Escape') select(null);
  });
  new ResizeObserver(ask).observe(canvas);

  const api = {
    open(d) { doc = d; undo.length = redo.length = 0; selected = null; onSelect(null); api.home(); onChange(doc, { undo: false, redo: false, quiet: true }); },
    home() {
      const { w, h } = size();
      if (doc.items.length) cam = fitCamera(docBounds(doc), w, h, 40, 0.8);
      else cam = { cx: 500, cy: 500, k: Math.min(0.75, Math.min(w, h) / 760) || 0.4 };
      ask();
    },
    setTool(t, type) { tool = t; if (type !== undefined) stampType = type; if (t !== 'hand') select(null); },
    placeCenter(type, text) { return place(type, { x: cam.cx, y: cam.cy }, text); },
    undo: () => step(undo, redo),
    redo: () => step(redo, undo),
    turn: (d) => edit((i) => { i.r = (i.r + d + 360) % 360; }),
    grow: (f) => edit((i) => { i.s = clampS(i.s * f); }),
    stretch: (f) => edit((i) => { i.l = Math.max(0.5, Math.min(4, Math.round((i.l + f) * 10) / 10)); }),
    label: (t) => edit((i) => { i.text = t; }),
    removeSelected() { if (!sel()) return; remember(); doc.items = doc.items.filter((i) => i.id !== selected); select(null); onSelect(null); changed(); },
    deselect: () => select(null),
    zoom: (f) => zoomAt(size().w / 2, size().h / 2, f),
    paint: ask,
    get selected() { return sel(); },
    get stampName() { return STAMPS[stampType].nom; },
  };
  return api;
}
