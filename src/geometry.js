// Координаты рисунка: x вправо, y вниз. Координаты места: метры, x на восток, y на юг.
export const rad = (d) => (d * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const normDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

const M_PER_DEG = 111320;
export const toLocal = (ll, o) => ({
  x: normDeg(ll.lon - o.lon) * M_PER_DEG * Math.cos(rad(o.lat)),
  y: (o.lat - ll.lat) * M_PER_DEG,
});
export const toLatLon = (p, o) => ({
  lat: o.lat - p.y / M_PER_DEG,
  lon: o.lon + p.x / (M_PER_DEG * Math.cos(rad(o.lat))),
});

const centroid = (ps) => ({
  x: ps.reduce((s, p) => s + p.x, 0) / ps.length,
  y: ps.reduce((s, p) => s + p.y, 0) / ps.length,
});

export function applyFit(f, p) {
  const x = p.x - f.from.x;
  const y = p.y - f.from.y;
  return {
    x: f.to.x + f.scale * (x * Math.cos(f.rot) - y * Math.sin(f.rot)),
    y: f.to.y + f.scale * (x * Math.sin(f.rot) + y * Math.cos(f.rot)),
  };
}

// Сдвиг, поворот и масштаб. Масштаб берём как отношение разбросов точек:
// обычные наименьшие квадраты сжимают рисунок, когда память ошибается.
export function fitSimilarity(P, Q) {
  if (P.length !== Q.length || P.length < 2) return null;
  const from = centroid(P);
  const to = centroid(Q);
  let a = 0, b = 0, pp = 0, qq = 0;
  P.forEach((p0, i) => {
    const p = { x: p0.x - from.x, y: p0.y - from.y };
    const q = { x: Q[i].x - to.x, y: Q[i].y - to.y };
    a += p.x * q.x + p.y * q.y;
    b += p.x * q.y - p.y * q.x;
    pp += p.x * p.x + p.y * p.y;
    qq += q.x * q.x + q.y * q.y;
  });
  if (Math.sqrt(pp / P.length) < 5 || Math.sqrt(qq / P.length) < 1) return null;
  const f = { from, to, scale: Math.sqrt(qq / pp), rot: Math.atan2(b, a) };
  f.rms = Math.sqrt(P.reduce((s, p, i) => s + dist(applyFit(f, p), Q[i]) ** 2, 0) / P.length);
  return f;
}

// Похоже ли, что двор запомнился зеркально: отражённый рисунок ложится намного лучше.
export function looksMirrored(P, Q) {
  if (P.length < 4) return false;
  const plain = fitSimilarity(P, Q);
  const flipped = fitSimilarity(P.map((p) => ({ x: -p.x, y: p.y })), Q);
  if (!plain || !flipped) return false;
  const spread = Math.sqrt(Q.reduce((s, q) => s + dist(q, plain.to) ** 2, 0) / Q.length);
  return plain.rms > spread * 0.4 && flipped.rms < plain.rms * 0.4;
}

// Плавный перенос всего рисунка: отмеченные точки попадают точно на место,
// остальное подтягивается за ближайшими (взвешивание по расстоянию).
export function makeWarp(fit, P, Q) {
  const base = P.map((p) => applyFit(fit, p));
  const shift = base.map((b, i) => ({ x: Q[i].x - b.x, y: Q[i].y - b.y }));
  return (p, t = 1) => {
    const b = applyFit(fit, p);
    let sw = 0, sx = 0, sy = 0;
    for (let i = 0; i < base.length; i++) {
      const d2 = (b.x - base[i].x) ** 2 + (b.y - base[i].y) ** 2;
      if (d2 < 1e-6) return { x: b.x + shift[i].x * t, y: b.y + shift[i].y * t };
      const w = 1 / d2;
      sw += w; sx += w * shift[i].x; sy += w * shift[i].y;
    }
    return { x: b.x + (sx / sw) * t, y: b.y + (sy / sw) * t };
  };
}

export function simplify(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = pts[i];
    const dx = pts[j][0] - ax;
    const dy = pts[j][1] - ay;
    const len2 = dx * dx + dy * dy;
    let best = tol, at = -1;
    for (let k = i + 1; k < j; k++) {
      const px = pts[k][0] - ax;
      const py = pts[k][1] - ay;
      const u = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      const d = Math.hypot(px - u * dx, py - u * dy);
      if (d > best) { best = d; at = k; }
    }
    if (at > 0) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export function distToLine([px, py], pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[Math.max(0, i - 1)];
    const [bx, by] = pts[i];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const u = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(px - ax - u * dx, py - ay - u * dy));
  }
  return best;
}
