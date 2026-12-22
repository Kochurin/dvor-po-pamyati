import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFit, deg, dist, fitSimilarity, looksMirrored, makeWarp, rad, simplify, toLatLon, toLocal } from '../src/geometry.js';
import { metres, summarize } from '../src/summary.js';

const P = [{ x: 100, y: 100 }, { x: 600, y: 150 }, { x: 300, y: 700 }, { x: 800, y: 620 }];
const move = (p, s, a, tx, ty) => ({ x: tx + s * (p.x * Math.cos(a) - p.y * Math.sin(a)), y: ty + s * (p.x * Math.sin(a) + p.y * Math.cos(a)) });
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test('точный сдвиг, поворот и масштаб восстанавливаются', () => {
  for (const angle of [0, 37, 179, -120]) {
    const Q = P.map((p) => move(p, 0.2, rad(angle), 40, -70));
    const f = fitSimilarity(P, Q);
    near(f.scale, 0.2); near(Math.cos(f.rot), Math.cos(rad(angle))); near(Math.sin(f.rot), Math.sin(rad(angle)));
    near(f.rms, 0);
    P.forEach((p, i) => near(dist(applyFit(f, p), Q[i]), 0));
  }
});
test('две точки совмещаются точно', () => {
  const Q = P.slice(0, 2).map((p) => move(p, 0.3, 1, 5, 5));
  near(fitSimilarity(P.slice(0, 2), Q).rms, 0);
});
test('одна точка и слипшиеся точки не дают совмещения', () => {
  assert.equal(fitSimilarity([P[0]], [P[0]]), null);
  assert.equal(fitSimilarity([P[0], P[0]], [P[1], P[2]]), null);
  assert.equal(fitSimilarity([P[0], P[1]], [P[2], P[2]]), null);
});
test('деформация ставит отметки точно на место, при t=0 ничего не двигает', () => {
  const Q = P.map((p, i) => { const q = move(p, 0.2, 0.5, 0, 0); return { x: q.x + i * 7, y: q.y - i * 4 }; });
  const f = fitSimilarity(P, Q);
  const w = makeWarp(f, P, Q);
  P.forEach((p, i) => { near(dist(w(p, 1), Q[i]), 0); near(dist(w(p, 0), applyFit(f, p)), 0); });
  const mid = w({ x: 450, y: 400 }, 1);
  assert.ok(Number.isFinite(mid.x) && Number.isFinite(mid.y));
});
test('зеркальный двор распознаётся, обычный нет', () => {
  assert.equal(looksMirrored(P, P.map((p) => move({ x: -p.x, y: p.y }, 0.2, 1, 0, 0))), true);
  assert.equal(looksMirrored(P, P.map((p) => move(p, 0.2, 1, 0, 0))), false);
});
test('координаты туда и обратно, метры правдоподобны', () => {
  const o = { lat: 55.689, lon: 37.577 };
  const ll = { lat: 55.6905, lon: 37.5801 };
  const back = toLatLon(toLocal(ll, o), o);
  near(back.lat, ll.lat, 1e-9); near(back.lon, ll.lon, 1e-9);
  const m = toLocal({ lat: 55.69, lon: 37.577 }, o);
  near(m.y, -111.32, 0.01); near(m.x, 0);
});
test('упрощение линии сохраняет концы и форму', () => {
  const line = Array.from({ length: 200 }, (_, i) => [i * 3, Math.round(80 * Math.sin(i / 20))]);
  const s = simplify(line, 3);
  assert.ok(s.length < 40);
  assert.deepEqual(s[0], line[0]); assert.deepEqual(s.at(-1), line.at(-1));
});

const names = [['дом', 'дома'], ['гаражи', 'гаражей'], ['школа', 'школы'], ['ларёк', 'ларька']];
const marks = (Q) => P.map((p, i) => ({ p, q: Q[i], nom: names[i][0], gen: names[i][1] }));
test('итог: точный рисунок не объявляется ошибкой', () => {
  const Q = P.map((p) => move(p, 0.2, 0, 0, 0));
  const s = summarize(fitSimilarity(P, Q), marks(Q));
  assert.deepEqual(s.map((x) => x.kind), ['exact']);
});
test('итог: дальше и ближе считаются в верную сторону', () => {
  const Q = P.map((p) => move(p, 0.2, 0, 0, 0));
  Q[1] = { x: Q[0].x + 30, y: Q[0].y + 5 }; // гаражи на деле у самого дома
  const s = summarize(fitSimilarity(P, Q), marks(Q));
  const far = s.find((x) => x.kind === 'far');
  assert.match(far.text, /^От дома до гаражей в памяти дальше/);
  assert.match(far.text, /тут 30 м/);
});
test('итог: поворот по часовой стрелке', () => {
  const p = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 0, y: 500 }, { x: -500, y: 0 }, { x: 0, y: -500 }];
  const q = p.map((a) => ({ x: a.x / 5, y: a.y / 5 }));
  q[1] = { x: 100 * Math.cos(rad(-50)), y: 100 * Math.sin(rad(-50)) }; // на карте выше, рисунок повернул вниз
  const f = fitSimilarity(p, q);
  const s = summarize(f, p.map((a, i) => ({ p: a, q: q[i], nom: 'n' + i, gen: 'g' + i })));
  assert.match(s.find((x) => x.kind === 'turn').text, /«n1».* по часовой/);
});
test('итог: две отметки не дают выводов об искажениях, сторона света и пропажи есть', () => {
  const Q = P.slice(0, 2).map((p) => move(p, 0.2, rad(180), 0, 0));
  const s = summarize(fitSimilarity(P.slice(0, 2), Q), marks(P).slice(0, 2).map((m, i) => ({ ...m, q: Q[i] })), ['ларёк']);
  assert.deepEqual(s.map((x) => x.kind), ['north', 'gone']);
  assert.match(s[0].text, /юг,/);
  assert.equal(metres(43), 45); assert.equal(Math.round(deg(rad(33))), 33);
});
