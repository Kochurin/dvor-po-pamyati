import { applyFit, deg, dist, looksMirrored, normDeg } from './geometry.js';

const WINDS = ['север', 'северо-восток', 'восток', 'юго-восток', 'юг', 'юго-запад', 'запад', 'северо-запад'];
const MIN_M = 6; // меньше этого не отличить от промаха пальцем по карте
const times = (n) => {
  const r = n < 3 ? Math.round(n * 10) / 10 : Math.round(n);
  const few = !Number.isInteger(r) || ([2, 3, 4].includes(r % 10) && ![12, 13, 14].includes(r % 100));
  return `${String(r).replace('.', ',')} ${few ? 'раза' : 'раз'}`;
};
export const metres = (m) => (m < 10 ? Math.round(m) : m < 200 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// marks: [{p:{x,y}, q:{x,y}, nom, gen}] — точка рисунка, она же на местности и её имя.
export function summarize(fit, marks, gone = []) {
  const out = [];
  if (marks.length >= 3) {
    const mem = marks.map((m) => applyFit(fit, m.p));
    if (looksMirrored(marks.map((m) => m.p), marks.map((m) => m.q))) {
      out.push({ kind: 'mirror', text: 'Похоже, двор запомнился зеркально: право и лево поменялись местами.' });
    } else {
      const pairs = [];
      for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
        const A = marks[i], B = marks[j];
        if (A.gen === B.gen) continue;
        const real = dist(A.q, B.q);
        const was = dist(mem[i], mem[j]);
        const ang = normDeg(deg(Math.atan2(mem[j].y - mem[i].y, mem[j].x - mem[i].x) - Math.atan2(B.q.y - A.q.y, B.q.x - A.q.x)));
        pairs.push({ i, j, A, B, real, was, ang, k: was / Math.max(real, 1) });
      }
      const far = pairs.filter((p) => p.k > 1.25 && p.was - p.real > MIN_M).sort((a, b) => b.k - a.k)[0];
      const near = pairs.filter((p) => p.k < 0.8 && p.real - p.was > MIN_M).sort((a, b) => a.k - b.k)[0];
      if (far) out.push({ kind: 'far', text: `От ${far.A.gen} до ${far.B.gen} в памяти дальше, чем на карте, примерно в ${times(far.k)}. На карте тут ${metres(far.real)} м.` });
      if (near) out.push({ kind: 'near', text: `От ${near.A.gen} до ${near.B.gen} в памяти ближе, чем на карте, примерно в ${times(near.real / Math.max(near.was, 1))}. На карте тут ${metres(near.real)} м.` });
      // Поворот считаем от первой отметки: обычно это дом или подъезд.
      const turned = pairs.filter((p) => p.i === 0 && Math.abs(p.ang) > 25 && Math.min(p.was, p.real) > 12)
        .sort((a, b) => Math.abs(b.ang) - Math.abs(a.ang))[0];
      if (turned) out.push({ kind: 'turn', text: `Если смотреть от ${turned.A.gen}, место «${turned.B.nom}» в памяти повернулось ${turned.ang > 0 ? 'по часовой стрелке' : 'против часовой стрелки'} примерно на ${Math.round(Math.abs(turned.ang) / 5) * 5}°.` });
      const miss = marks.map((m, i) => ({ m, d: dist(mem[i], m.q) }));
      const mean = miss.reduce((s, x) => s + x.d, 0) / miss.length;
      if (!out.length) out.push({ kind: 'exact', text: 'Память почти не ошиблась: заметных искажений между отметками нет.' });
      const best = miss.slice().sort((a, b) => a.d - b.d)[0];
      if (mean > 3) out.push({ kind: 'mean', text: `В среднем промах ${metres(mean)} м. Точнее всего на месте: ${best.m.nom}.` });
    }
  }
  const b = ((deg(fit.rot) % 360) + 360) % 360;
  const wind = WINDS[Math.round(b / 45) % 8];
  if (wind !== 'север') out.push({ kind: 'north', text: `Наверху рисунка оказался ${wind}, а не север.` });
  if (gone.length) out.push({ kind: 'gone', text: `${cap('на карте не нашлось')}: ${[...new Set(gone)].join(', ')}.` });
  return out;
}
