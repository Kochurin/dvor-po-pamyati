// Порядок зашит в ссылки: новые значки добавлять только в конец.
// Контуры в единицах рисунка, центр в нуле. w и h задают область нажатия.
const house = (l) => {
  const w = 110 * l;
  const n = Math.max(2, Math.round(5 * l));
  let d = `M${-w} -38H${w}V38H${-w}Z`;
  for (let i = 0; i < n; i++) {
    const x = -w + ((i + 0.5) * 2 * w) / n;
    d += `M${x - 9} -16h18v14h-18zM${x - 9} 10h18v14h-18z`;
  }
  return d;
};
const garages = (l) => {
  const n = Math.max(1, Math.round(3 * l));
  let d = '';
  for (let i = 0; i < n; i++) {
    const x = (i - n / 2) * 44;
    d += `M${x + 2} 26V-18L${x + 22} -30L${x + 42} -18V26ZM${x + 10} 26V-8H${x + 34}V26M${x + 22} -8V26`;
  }
  return d;
};
export const STAMPS = [
  { id: 'house', nom: 'дом', gen: 'дома', q: 'Где стоял твой дом?', w: 220, h: 76, stretch: true, path: house, quiet: true },
  { id: 'door', nom: 'подъезд', gen: 'подъезда', q: 'Где был твой подъезд?', w: 56, h: 64, path: () => 'M-28 -18L0 -32L28 -18M-20 30V-18H20V30ZM0 -18V30M-6 8v6M6 8v6' },
  { id: 'garages', nom: 'гаражи', gen: 'гаражей', q: 'Были гаражи?', w: 132, h: 60, stretch: true, path: garages },
  { id: 'bar', nom: 'турник', gen: 'турника', q: 'Где был турник?', w: 78, h: 60, path: () => 'M-36 30V-28M36 30V-28M-36 -26H36M-12 30V-8M12 30V4M-36 -8H-12M12 4H36' },
  { id: 'swings', nom: 'качели', gen: 'качелей', q: 'Где были качели?', w: 82, h: 64, path: () => 'M-40 32L-26 -30L-14 32M40 32L26 -30L14 32M-26 -30H26M-7 -30L-12 12M7 -30L2 12M-16 12H6' },
  { id: 'kiosk', nom: 'ларёк', gen: 'ларька', q: 'Куда бегали за мороженым?', w: 72, h: 68, path: () => 'M-28 34V-14H28V34ZM-34 -14L-26 -32H26L34 -14ZM-18 -2H18V14H-18ZM-22 14H22M-12 -14L-9 -32M12 -14L9 -32' },
  { id: 'school', nom: 'школа', gen: 'школы', q: 'В какой стороне школа?', w: 130, h: 80, path: () => 'M-62 38V-10H62V38ZM-20 -10L0 -28L20 -10M0 -28V-42L14 -37L0 -32M-9 38V16H9V38M-50 4h16v14h-16zM34 4h16v14h-16z' },
  { id: 'tree', nom: 'дерево', gen: 'дерева', w: 64, h: 72, path: () => 'M-4 34L-3 8M6 34L4 8M0 10C-22 14 -34 0 -26 -12C-32 -28 -10 -38 0 -32C12 -40 32 -28 26 -12C34 2 20 14 0 10M0 8V-10M0 0L10 -10' },
  { id: 'bench', nom: 'лавочка', gen: 'лавочки', q: 'Где сидели на лавочке?', w: 80, h: 48, path: () => 'M-38 4H38M-38 -10H38M-34 -22H34M-28 -22V22M28 -22V22M-38 4V22M38 4V22' },
  { id: 'fight', nom: 'тут была драка', gen: 'места драки', q: 'Где случилась самая громкая драка?', w: 72, h: 72, path: () => 'M0 -34L8 -14L28 -24L18 -4L36 4L16 10L22 30L4 18L-8 34L-10 14L-32 18L-18 2L-34 -12L-12 -12Z' },
  { id: 'text', nom: 'подпись', gen: 'подписи', w: 120, h: 44, path: () => '', quiet: true },
  { id: 'sand', nom: 'песочница', gen: 'песочницы', w: 72, h: 60, path: () => 'M-34 -24H34V26H-34ZM-26 -16H26V18H-26ZM-14 12C-8 -8 6 -8 14 12Z' },
];
export const stampIndex = (id) => STAMPS.findIndex((s) => s.id === id);
export const TRAY = ['house', 'door', 'garages', 'bar', 'swings', 'kiosk', 'school', 'tree', 'bench', 'sand', 'fight', 'text'];
export const QUIZ = ['house', 'door', 'swings', 'garages', 'bar', 'kiosk', 'bench', 'school', 'fight'];

export const itemName = (it) => (it.k === 'l' ? 'линия' : it.text || STAMPS[it.t].nom);
export const itemGen = (it) => (it.text ? `места «${it.text}»` : STAMPS[it.t].gen);
export const itemSize = (it) => {
  const s = STAMPS[it.t];
  const w = s.id === 'text' ? Math.max(60, (it.text || '').length * 17) : s.w * (s.stretch ? it.l : 1);
  return { w: w * it.s, h: s.h * it.s };
};
