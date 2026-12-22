import { applyFit, deg, dist, fitSimilarity, makeWarp, rad, toLatLon, toLocal } from './geometry.js';
import { itemGen, itemName, STAMPS } from './stamps.js';
import { docBounds, drawDoc, fitCamera, flatView, paintAsphalt, sizeCanvas, INK } from './render.js';
import { summarize } from './summary.js';

const ORDER = ['house', 'door', 'school', 'garages', 'kiosk', 'swings', 'bar', 'sand', 'bench', 'text', 'fight', 'tree'];
export const targets = (doc) => doc.items.filter((i) => i.k === 's').sort((a, b) => ORDER.indexOf(STAMPS[a.t].id) - ORDER.indexOf(STAMPS[b.t].id));

// Всё, что нужно для показа: совмещение, перенос и слова.
export function solve(doc) {
  const byId = new Map(doc.items.map((i) => [i.id, i]));
  const pins = doc.pins.map((p) => { const it = byId.get(p.i); return { ...p, x: it?.x ?? p.x, y: it?.y ?? p.y, it }; });
  if (pins.length < 2) return null;
  const origin = { lat: pins[0].lat, lon: pins[0].lon };
  const P = pins.map((p) => ({ x: p.x, y: p.y }));
  const Q = pins.map((p) => toLocal(p, origin));
  const fit = fitSimilarity(P, Q);
  if (!fit) return null;
  const marks = pins.map((p, i) => ({ p: P[i], q: Q[i], nom: p.it ? itemName(p.it) : `точка ${i + 1}`, gen: p.it ? itemGen(p.it) : `точки ${i + 1}` }));
  const gone = doc.gone.filter((id) => byId.has(id));
  return { origin, fit, P, Q, warp: makeWarp(fit, P, Q), gone, lines: summarize(fit, marks, gone.map((id) => itemName(byId.get(id)))) };
}

// Рамка, в которую влезают и память, и настоящие места (в единицах рисунка).
export function solvedBounds(doc, S) {
  const b = docBounds(doc);
  const inv = (q) => {
    const x = (q.x - S.fit.to.x) / S.fit.scale, y = (q.y - S.fit.to.y) / S.fit.scale, c = Math.cos(-S.fit.rot), s = Math.sin(-S.fit.rot);
    return { x: S.fit.from.x + x * c - y * s, y: S.fit.from.y + x * s + y * c };
  };
  for (const q of S.Q) { const p = inv(q); b.x0 = Math.min(b.x0, p.x - 70); b.y0 = Math.min(b.y0, p.y - 70); b.x1 = Math.max(b.x1, p.x + 70); b.y1 = Math.max(b.y1, p.y + 90); }
  return b;
}
export function mapCamera(doc, S, w, h, pad = 34) {
  const c = fitCamera(solvedBounds(doc, S), w, h, pad, 1.4);
  const m = applyFit(S.fit, { x: c.cx, y: c.cy });
  const ll = toLatLon(m, S.origin);
  const mpp = S.fit.scale / c.k;
  const zoom = Math.log2((40075016.686 * Math.cos(rad(ll.lat))) / (512 * mpp));
  return { center: [ll.lon, ll.lat], zoom: Math.min(20, zoom), bearing: deg(S.fit.rot) };
}
export function mapView(map, S, t, center) {
  const mpp = (40075016.686 * Math.cos(rad(map.getCenter().lat))) / (512 * 2 ** map.getZoom());
  const at = (p) => { const ll = toLatLon(S.warp(p, t), S.origin); const q = map.project([ll.lon, ll.lat]); return center ? [q.x + center[0], q.y + center[1]] : [q.x, q.y]; };
  return { k: S.fit.scale / mpp, rot: S.fit.rot - rad(map.getBearing()), at };
}
// Пунктир от места «как помню» к месту «как есть».
export function drawShifts(ctx, S, view0, view1, alpha, unit = 1) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha; ctx.strokeStyle = ctx.fillStyle = INK[2]; ctx.lineWidth = 2 * unit;
  for (const p of S.P) {
    const a = view0.at(p), b = view1.at(p);
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 9 * unit) continue;
    ctx.setLineDash([]); ctx.beginPath(); ctx.arc(...a, 5 * unit, 0, 7); ctx.stroke();
    ctx.setLineDash([5 * unit, 5 * unit]); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
  }
  ctx.restore();
}

export function createCompare({ sketch, pane, mapBox, overlay, onState, onNeedZoom }) {
  let doc, S = null, mapObj = null, gl = null, markers = [], target = null, skipped = new Set(), t = 1, mode = 'pins', raf = 0, view = null;

  const paintSketch = () => {
    if (!doc || !sketch.clientWidth) return;
    const { ctx, w, h, dpr } = sizeCanvas(sketch);
    const c = fitCamera(docBounds(doc), w, h, 22, 0.8);
    view = flatView(c.cx, c.cy, c.k, w, h);
    paintAsphalt(ctx, w, h);
    drawDoc(ctx, doc, view, { w, h, dpr, gone: doc.gone, captions: c.k > 0.22 });
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '700 13px "Golos Text", sans-serif';
    const dot = (p, text, ring) => {
      const [x, y] = view.at(p);
      if (ring) { ctx.strokeStyle = '#ffd84d'; ctx.lineWidth = 3; ctx.setLineDash([7, 5]); ctx.beginPath(); ctx.arc(x, y, 24, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      if (!text) return;
      ctx.fillStyle = '#ffd84d'; ctx.beginPath(); ctx.arc(x, y, 11, 0, 7); ctx.fill();
      ctx.fillStyle = '#26292c'; ctx.fillText(text, x, y + 0.5);
    };
    doc.pins.forEach((p, i) => dot(posOf(p), String(i + 1), false));
    if (target) dot(target, '', true);
  };
  const posOf = (p) => doc.items.find((i) => i.id === p.i) || p;
  const paintOverlay = () => {
    raf = 0;
    if (mode !== 'result' || !S || !mapObj || !overlay.clientWidth) return;
    const { ctx, w, h, dpr } = sizeCanvas(overlay);
    ctx.clearRect(0, 0, w, h);
    const v = mapView(mapObj, S, t);
    ctx.save(); ctx.globalAlpha = 1 - t; paintAsphaltAlpha(ctx, w, h, 1 - t); ctx.restore();
    drawDoc(ctx, doc, v, { w, h, dpr, alpha: 1 - t, gone: S.gone, layer: 'a' });
    drawShifts(ctx, S, mapView(mapObj, S, 0), v, t);
    drawDoc(ctx, doc, v, { theme: 'ink', w, h, dpr, alpha: t, gone: S.gone, layer: 'b' });
  };
  const paintAsphaltAlpha = (ctx, w, h, a) => { if (a > 0.01) { ctx.globalAlpha = a; paintAsphalt(ctx, w, h); } };
  const ask = () => { if (!raf) raf = requestAnimationFrame(paintOverlay); };

  const next = () => {
    const done = new Set([...doc.pins.map((p) => p.i), ...doc.gone, ...skipped]);
    const it = targets(doc).find((i) => !done.has(i.id));
    target = it ? { i: it.id, x: it.x, y: it.y } : null;
  };
  const emit = () => {
    paintSketch();
    const it = target && doc.items.find((i) => i.id === target.i);
    onState({ pins: doc.pins.length, target, name: it ? itemName(it) : null, ready: !!solve(doc), zoomed: mapObj ? mapObj.getZoom() >= 14.5 : false, more: targets(doc).length > doc.pins.length + doc.gone.length });
  };
  const drawMarkers = () => {
    markers.forEach((m) => m.remove());
    markers = [];
    if (!mapObj || mode === 'result') return;
    markers = doc.pins.map((p, i) => {
      const el = document.createElement('div');
      el.className = 'pin'; el.textContent = i + 1;
      const m = new gl.Marker({ element: el, draggable: true, anchor: 'bottom' }).setLngLat([p.lon, p.lat]).addTo(mapObj);
      m.on('dragend', () => { const ll = m.getLngLat(); p.lat = ll.lat; p.lon = ll.lng; onState({ saved: true }); emit(); });
      return m;
    });
  };

  sketch.addEventListener('click', (e) => {
    if (!view) return;
    const r = sketch.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const near = targets(doc).map((i) => ({ i, d: dist({ x, y }, { x: view.at(i)[0], y: view.at(i)[1] }) })).sort((a, b) => a.d - b.d)[0];
    const p = view.back(x, y);
    if (near && near.d < 34) {
      doc.gone = doc.gone.filter((g) => g !== near.i.id);
      target = { i: near.i.id, x: near.i.x, y: near.i.y };
    } else target = { i: null, x: Math.round(p.x), y: Math.round(p.y) };
    emit();
  });
  new ResizeObserver(paintSketch).observe(sketch);
  new ResizeObserver(() => { mapObj?.resize(); ask(); }).observe(pane);

  return {
    async open(d, createMap) {
      doc = d; skipped = new Set(); S = null; mode = 'pins';
      if (!mapObj) {
        const r = await createMap(mapBox);
        mapObj = r.map; gl = r.gl;
        mapObj.getCanvasContainer().after(overlay);
        mapObj.on('move', ask);
        mapObj.on('zoomend', () => { if (mode === 'pins') emit(); });
        mapObj.on('click', (e) => {
          if (mode !== 'pins') return;
          if (mapObj.getZoom() < 14.5) return onNeedZoom();
          if (!target) return emit();
          const pin = { ...target, lat: e.lngLat.lat, lon: e.lngLat.lng };
          const old = target.i ? doc.pins.findIndex((p) => p.i === target.i) : -1;
          if (old >= 0) doc.pins[old] = pin; else if (doc.pins.length < 30) doc.pins.push(pin);
          next(); drawMarkers(); onState({ saved: true }); emit();
        });
      }
      return mapObj;
    },
    sketchOnly(d) { doc = d; paintSketch(); },
    pins() {
      mode = 'pins'; overlay.hidden = true; skipped = new Set(); next();
      mapObj.resize(); drawMarkers(); emit();
      if (doc.pins.length) {
        const ls = doc.pins.map((p) => [p.lon, p.lat]);
        const xs = ls.map((l) => l[0]), ys = ls.map((l) => l[1]);
        mapObj.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 60, maxZoom: 17.5, bearing: 0, duration: 0 });
      } else mapObj.jumpTo({ bearing: 0 });
    },
    skip() { if (target?.i) skipped.add(target.i); next(); emit(); },
    missing() { if (target?.i) { doc.gone.push(target.i); doc.pins = doc.pins.filter((p) => p.i !== target.i); } next(); drawMarkers(); onState({ saved: true }); emit(); },
    undoPin() { doc.pins.pop(); skipped = new Set(); next(); drawMarkers(); onState({ saved: true }); emit(); },
    result() {
      S = solve(doc);
      if (!S) return null;
      mode = 'result'; overlay.hidden = false; drawMarkers();
      mapObj.resize();
      mapObj.jumpTo(mapCamera(doc, S, pane.clientWidth, pane.clientHeight));
      ask();
      return S;
    },
    goto(r) {
      if (r.box && !r.small) mapObj.fitBounds([[r.box[2], r.box[0]], [r.box[3], r.box[1]]], { padding: 20, maxZoom: 17, duration: 0 });
      else mapObj.jumpTo({ center: [r.lon, r.lat], zoom: 17 });
      emit();
    },
    setT(v) { t = v; ask(); },
    // Снимок только того куска карты, что попадёт на карточку.
    async snapshot(w, h) {
      const keep = { center: mapObj.getCenter(), zoom: mapObj.getZoom(), bearing: mapObj.getBearing() };
      const css = mapBox.style.cssText, ratio = mapObj.getPixelRatio();
      try {
        mapBox.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${h}px;visibility:hidden`;
        mapObj.setPixelRatio(2); mapObj.resize();
        mapObj.jumpTo(mapCamera(doc, S, w, h, 26));
        const shot = document.createElement('canvas');
        shot.width = w * 2; shot.height = h * 2;
        await new Promise((ok, no) => {
          const timer = setTimeout(() => no(new Error('map')), 15000);
          mapObj.once('idle', () => {
            mapObj.once('render', () => { clearTimeout(timer); shot.getContext('2d').drawImage(mapObj.getCanvas(), 0, 0, shot.width, shot.height); ok(); });
            mapObj.triggerRepaint();
          });
          mapObj.triggerRepaint();
        });
        return shot;
      } finally {
        mapBox.style.cssText = css; mapObj.setPixelRatio(ratio); mapObj.resize(); mapObj.jumpTo(keep); ask();
      }
    },
    get solved() { return S; },
  };
}
