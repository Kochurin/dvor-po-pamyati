import { AD, REPO, adLink } from './config.js';
import { BadLink, cleanText, decodeDoc, encodeDoc } from './codec.js';
import { makeCard } from './card.js';
import { createCompare, solve } from './compare.js';
import { createEditor } from './editor.js';
import { exampleDoc } from './example.js';
import { createMap, findPlace } from './map.js';
import { CHALK_NAMES, colorIndex, docBounds, drawDoc, flatView, paintAsphalt, sizeCanvas } from './render.js';
import { QUIZ, STAMPS, TRAY, stampIndex } from './stamps.js';
import { createStore, mergeShared, newDoc } from './store.js';

const $ = (id) => document.getElementById(id);
const memory = {};
const safeStorage = {
  getItem: (k) => { try { return localStorage.getItem(k); } catch { return memory[k] ?? null; } },
  setItem: (k, v) => { memory[k] = v; localStorage.setItem(k, v); },
};
const store = createStore(safeStorage);
let doc = null, saveFailed = false, quiz = [], friendHint = '';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3800); }
function save() {
  if (!doc || doc.example) return;
  if (!store.save(doc) && !saveFailed) { saveFailed = true; toast('Браузер не даёт сохранять. Отправь себе ссылку на рисунок, чтобы его не потерять.'); }
}

/* экраны */
let screen = 'home';
function show(name, push = true) {
  for (const id of ['home', 'draw', 'compare']) $(id).hidden = id !== name;
  if (push && screen !== name) history.pushState({ screen: name }, '');
  screen = name;
  window.scrollTo(0, 0);
  if (name === 'home') { renderMine(); paintHero(); }
}
addEventListener('popstate', (e) => {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  if (location.hash.startsWith('#d=')) return openLink();
  const s = e.state?.screen || 'home';
  if (s === 'home' || !doc || (doc.example && s === 'draw')) return show('home', false);
  if (s === 'draw') return openDraw(doc, false);
  openCompare(false);
});

/* главная */
function paintHero() {
  const { ctx, w, h, dpr } = sizeCanvas($('heroCanvas'));
  if (!w) return;
  const d = exampleDoc(), b = docBounds(d), text = document.querySelector('.hero-text').offsetHeight;
  const room = Math.max(200, h - text + 50);
  const k = Math.max((w * 0.98) / (b.x1 - b.x0), room / (b.y1 - b.y0));
  const kk = Math.min(k, (w * 1.02) / (b.x1 - b.x0), room / (b.y1 - b.y0 - 60));
  paintAsphalt(ctx, w, h);
  // На широком экране рисунок занимает правую часть, текст остаётся слева.
  const wide = w > 860;
  const v = flatView((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, wide ? Math.min((w * 0.56) / (b.x1 - b.x0), (h - 60) / (b.y1 - b.y0)) : kk, wide ? w * 1.4 : w, wide ? h : room);
  drawDoc(ctx, d, v, { w, h, dpr });
}
function renderMine() {
  const list = store.list();
  $('mine').hidden = !list.length;
  $('startBtn').textContent = list.length ? 'Нарисовать ещё один' : 'Нарисовать свой двор';
  $('mineList').replaceChildren(...list.map((d) => {
    const li = document.createElement('li'), name = document.createElement('span'), when = document.createElement('small');
    name.textContent = d.title || 'Двор без названия';
    when.textContent = `${new Date(d.at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}, штрихов и значков: ${d.items.length}`;
    name.append(when);
    const open = document.createElement('button'); open.className = 'btn primary'; open.textContent = 'Продолжить'; open.onclick = () => openDraw(d);
    const del = document.createElement('button'); del.className = 'btn plain'; del.textContent = 'Удалить';
    del.onclick = () => { if (del.dataset.sure) { store.remove(d.id); renderMine(); } else { del.dataset.sure = 1; del.textContent = 'Точно удалить?'; } };
    li.append(name, open, del);
    return li;
  }));
}

/* рисование */
const editor = createEditor($('board'), {
  onChange(d, { undo, redo, quiet }) {
    $('undo').disabled = !undo; $('redo').disabled = !redo;
    if (!quiet) save();
    const enough = d.items.some((i) => i.k === 's') || d.items.length > 1;
    $('toCompare').disabled = $('toShare').disabled = !enough;
  },
  onSelect(it) {
    $('selBar').hidden = !it;
    if (!it) return;
    $('selBar').querySelectorAll('.stretch').forEach((b) => (b.hidden = !(it.k === 's' && STAMPS[it.t].stretch)));
    $('selBar').querySelectorAll('.notline,[data-do=left],[data-do=right],[data-do=less],[data-do=more]').forEach((b) => (b.hidden = it.k !== 's'));
  },
  async onPlaced(it) {
    if (quiz.length) { quiz.shift(); return askNext(); }
    if (STAMPS[it.t].id === 'text') { const t = await askText(''); if (t) editor.label(t); else editor.removeSelected(); }
    setTool('hand', undefined, true);
  },
  onFull: () => toast('Асфальт кончился: больше 400 штрихов и значков не поместится.'),
});
function setTool(t, type, keep) {
  const cur = editor.selected;
  editor.setTool(t, type);
  if (!keep && cur) editor.deselect();
  $('toolChalk').setAttribute('aria-pressed', t === 'chalk');
  $('toolHand').setAttribute('aria-pressed', t === 'hand');
  $('board').classList.toggle('hand', t === 'hand');
  [...$('stamps').children].forEach((b) => b.setAttribute('aria-pressed', t === 'stamp' && +b.dataset.t === type));
  if (t === 'stamp') $('stamps').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm ? 'auto' : 'smooth' });
}
function hint(text, buttons = false) {
  $('ask').hidden = !text;
  $('askText').textContent = text;
  $('askSkip').hidden = $('askEnd').hidden = !buttons;
}
function askNext() {
  if (quiz.length) { const s = STAMPS[stampIndex(quiz[0])]; hint(`${s.q} Ткни в асфальт.`, true); return setTool('stamp', stampIndex(quiz[0]), true); }
  setTool('chalk');
  hint('Теперь проведи мелом дорожки, по которым ходил.');
}
function endQuiz() { quiz = []; askNext(); }
function pickTool(t, type) {
  quiz = [];
  hint(t === 'stamp' ? `Ткни, где ${STAMPS[type].id === 'text' ? 'написать' : 'поставить'}: ${STAMPS[type].nom}.` : t === 'hand' ? 'Нажми на свой рисунок, чтобы сдвинуть, повернуть или убрать. Двумя пальцами двор приближается.' : friendHint);
  setTool(t, type);
}
for (const id of TRAY) {
  const t = stampIndex(id), b = document.createElement('button'), s = STAMPS[t];
  b.className = 'tool'; b.dataset.t = t; b.setAttribute('aria-pressed', 'false');
  b.innerHTML = `<svg viewBox="${id === 'house' ? '-116 -60 232 120' : id === 'school' || id === 'garages' ? '-70 -50 140 100' : '-50 -50 100 100'}" aria-hidden="true"><path d="${id === 'text' ? 'M-34 34L-6 -34H6L34 34M-22 8H22' : s.path(1)}" vector-effect="non-scaling-stroke" stroke-width="2"/></svg><span></span>`;
  b.lastChild.textContent = id === 'fight' ? 'драка' : s.nom;
  b.onclick = async (e) => {
    if (e.detail) return pickTool('stamp', t);
    // С клавиатуры значок встаёт в центр, дальше его двигают стрелки.
    const text = id === 'text' ? await askText('') : '';
    if (id === 'text' && !text) return;
    pickTool('hand'); editor.placeCenter(t, text); $('board').focus();
  };
  $('stamps').append(b);
}
$('toolChalk').onclick = () => pickTool('chalk');
$('toolHand').onclick = () => pickTool('hand');
$('askSkip').onclick = () => { quiz.shift(); editor.deselect(); askNext(); };
$('askEnd').onclick = endQuiz;
$('undo').onclick = editor.undo;
$('redo').onclick = editor.redo;
$('fitAll').onclick = editor.home;
$('selBar').onclick = async (e) => {
  const act = e.target.closest('button')?.dataset.do;
  const run = { left: () => editor.turn(-15), right: () => editor.turn(15), less: () => editor.grow(0.87), more: () => editor.grow(1.15), short: () => editor.stretch(-0.3), long: () => editor.stretch(0.3), del: () => editor.removeSelected() };
  if (act === 'label') { const t = await askText(editor.selected.text); if (t !== null) editor.label(t); } else run[act]?.();
};
addEventListener('keydown', (e) => {
  if (screen !== 'draw' || document.querySelector('dialog[open]') || !(e.ctrlKey || e.metaKey)) return;
  const k = e.code;
  if (k === 'KeyZ') { e.preventDefault(); e.shiftKey ? editor.redo() : editor.undo(); }
  if (k === 'KeyY') { e.preventDefault(); editor.redo(); }
});
function askText(value) {
  return new Promise((ok) => {
    const d = $('textDlg');
    $('textInput').value = value || '';
    d.returnValue = '';
    d.addEventListener('close', () => ok(d.returnValue === 'ok' ? cleanText($('textInput').value, 40) : null), { once: true });
    d.showModal();
  });
}
function openDraw(d, push = true, friend = '') {
  doc = d;
  show('draw', push);
  editor.open(doc);
  friendHint = friend;
  quiz = !doc.items.length ? [...QUIZ] : [];
  if (quiz.length) return askNext();
  setTool('chalk');
  hint(friend);
}
$('startBtn').onclick = $('ownBtn').onclick = () => openDraw(newDoc());
document.querySelectorAll('[data-home]').forEach((b) => (b.onclick = () => show('home')));

/* ссылка от друга */
async function openLink() {
  const code = location.hash.slice(3);
  history.replaceState({ screen: 'home' }, '', location.pathname + location.search);
  try {
    const incoming = await decodeDoc(code);
    const mine = store.get(incoming.id);
    const d = mergeShared(mine, incoming);
    const others = d.authors.filter((a) => a.tag !== d.me && a.name).map((a) => a.name);
    const color = CHALK_NAMES[colorIndex(d, d.me)];
    screen = 'home';
    openDraw(d, true, mine
      ? `Рисунок обновился${others.length ? `, тут мел: ${others.join(', ')}` : ''}. Твой мел ${color}.`
      : `${others.length ? `Этот двор рисует ${others.join(', ')}` : 'Этот двор рисует твой друг'}. Дорисуй, что помнишь: твой мел ${color}. Потом отправь обратно.`);
    save();
  } catch (e) {
    if (!(e instanceof BadLink)) console.error(e);
    show('home', false);
    toast(e.message === 'old browser' ? 'Этот браузер слишком старый для такой ссылки. Открой её в Chrome или Safari.' : 'Ссылка повреждена или обрезалась. Попроси прислать её ещё раз целиком.');
  }
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#d=')) openLink(); });

/* отправка */
let shareUrl = '';
const SHARE_TEXT = 'Рисую наш двор по памяти. Дорисуй, что помнишь:';
async function buildLink() {
  const { code, simplified, tooLong } = await encodeDoc(doc, { place: $('withPlace').checked && doc.pins.length > 0 });
  shareUrl = `${location.origin}${location.pathname}#d=${code}`;
  $('linkInfo').textContent = tooLong ? 'Рисунок слишком подробный: такая ссылка не влезет в одно сообщение. Убери часть линий.'
    : `В ссылке ${shareUrl.length} знаков: в них весь рисунок. В сообщение Telegram помещается 4096.${simplified ? ' Линии в ней чуть сглажены.' : ''}`;
  $('shareTg').href = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(SHARE_TEXT)}`;
  $('shareTg').hidden = $('shareCopy').hidden = tooLong;
  $('shareSys').hidden = tooLong || !navigator.share;
}
async function openShare() {
  $('author').value = doc.authors.find((a) => a.tag === doc.me)?.name || '';
  $('withPlace').checked = false;
  $('placeRow').hidden = !doc.pins.length;
  await buildLink();
  $('shareDlg').showModal();
}
$('toShare').onclick = $('toShare2').onclick = openShare;
$('author').oninput = () => { const a = doc.authors.find((x) => x.tag === doc.me); a.name = cleanText($('author').value, 16); save(); buildLink(); };
$('withPlace').onchange = buildLink;
$('shareCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(shareUrl); toast('Ссылка скопирована.'); } catch {
    const t = document.createElement('textarea'); t.value = shareUrl; $('shareDlg').append(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); toast(ok ? 'Ссылка скопирована.' : 'Не получилось скопировать. Нажми «Отправить в Telegram».');
  }
};
$('shareSys').onclick = () => navigator.share({ text: SHARE_TEXT, url: shareUrl }).catch(() => {});

/* сравнение с картой */
const compare = createCompare({
  sketch: $('sketch'), pane: $('pane'), mapBox: $('map'), overlay: $('overlay'),
  onNeedZoom: () => toast('Сначала найди свой двор: приблизь карту или введи улицу.'),
  onState(s) {
    if (s.saved) return save();
    $('toResult').disabled = !s.ready;
    $('pinUndo').hidden = !s.pins;
    const ask = s.zoomed && s.target;
    $('pinMissing').hidden = !(ask && s.name); $('pinSkip').hidden = !(ask && s.name);
    $('pinText').textContent = !s.zoomed ? 'Найди свой двор на карте.'
      : s.name ? `${s.pins + 1}. Где на карте ${s.name}? Нажми туда.`
      : s.target ? `${s.pins + 1}. Теперь нажми это место на карте.`
      : s.pins < 2 ? 'Нажми место на рисунке, потом то же место на карте.'
      : s.pins < 3 ? 'Третья точка покажет, где память ошиблась. Нажми её на рисунке.' : 'Все точки стоят. Жми «Наложить».';
  },
});
async function openCompare(push = true, straight = false) {
  show('compare', push);
  $('compare').classList.remove('done');
  $('mapFail').hidden = true;
  $('found').hidden = true;
  $('toResult').disabled = true;
  $('compareBack').textContent = doc.example ? 'На главную' : 'К рисунку';
  $('pinText').textContent = 'Загружаю карту…';
  $('pinMissing').hidden = $('pinSkip').hidden = $('pinUndo').hidden = true;
  if (straight) $('compare').classList.add('done');
  compare.sketchOnly(doc);
  try { await compare.open(doc, createMap); } catch (e) {
    console.warn('Карта не загрузилась:', e.message);
    $('compare').classList.remove('done'); $('mapFail').hidden = false; $('pinText').textContent = 'Карта пока недоступна.';
    return;
  }
  if (screen !== 'compare') return;
  if (straight) showResult(); else compare.pins();
}
$('mapRetry').onclick = () => openCompare(false, !!doc.example);
$('toCompare').onclick = () => openCompare();
$('compareBack').onclick = () => {
  if (doc.example) return show('home');
  if ($('compare').classList.contains('done')) { stopPlay(); $('compare').classList.remove('done'); $('compareBack').textContent = 'К рисунку'; return compare.pins(); }
  openDraw(doc);
};
$('pinMissing').onclick = compare.missing;
$('pinSkip').onclick = compare.skip;
$('pinUndo').onclick = compare.undoPin;
$('toResult').onclick = () => showResult();

let searching = false;
$('search').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('q').value.trim();
  if (q.length < 3) return toast('Напиши город и улицу.');
  if (searching) return;
  searching = true;
  const box = $('found'); box.hidden = false;
  const say = (t) => { const p = document.createElement('p'); p.textContent = t; const li = document.createElement('li'); li.append(p); box.replaceChildren(li); };
  say('Ищу…');
  try {
    const list = await findPlace(q);
    if (!list.length) say('Не нашлось. Попробуй только город и улицу или найди место на карте руками.');
    else box.replaceChildren(...list.map((r) => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.textContent = r.label;
      b.onclick = () => { box.hidden = true; compare.goto(r); };
      li.append(b); return li;
    }));
  } catch { say('Поиск сейчас не отвечает. Карту можно двигать и приближать руками.'); } finally { searching = false; }
};
addEventListener('pointerdown', (e) => { if (!$('search').contains(e.target)) $('found').hidden = true; });

/* итог */
let play = 0;
const stopPlay = () => { cancelAnimationFrame(play); play = 0; };
const setT = (v) => { $('slider').value = v * 100; $('slider').setAttribute('aria-valuetext', v < 0.3 ? 'как помню' : v > 0.7 ? 'как на самом деле' : 'посередине'); compare.setT(v); };
function showResult() {
  $('compare').classList.add('done');
  $('compareBack').textContent = doc.example ? 'На главную' : 'Поправить точки';
  $('resultButtons').hidden = !!doc.example;
  $('exampleButtons').hidden = !doc.example;
  const S = solve(doc);
  if (!S) { $('compare').classList.remove('done'); compare.pins(); return toast('Точки стоят слишком близко друг к другу. Раздвинь их.'); }
  const lines = S.lines.map((l) => { const li = document.createElement('li'); li.textContent = l.text; return li; });
  if (doc.pins.length < 3) { const li = document.createElement('li'); li.textContent = 'По двум точкам рисунок только встаёт на место. Поставь третью, и станет видно, где память ошиблась.'; lines.unshift(li); }
  $('lines').replaceChildren(...lines.slice(0, 2));
  $('linesMore').replaceChildren(...lines.slice(2));
  $('resultNote').textContent = (doc.example ? 'Рисунок придуман для примера, место на карте настоящее. ' : '') + 'Считаем относительно размера всего рисунка и только по отмеченным точкам. Остальные линии подтянуты за ними приблизительно.';
  stopPlay();
  setT(0);
  compare.result(); // после текста: от него зависит высота карты
  if (calm) return setT(1);
  const t0 = performance.now() + 900;
  const tick = (now) => { const u = Math.max(0, Math.min(1, (now - t0) / 2400)); setT(u * u * (3 - 2 * u)); play = u < 1 ? requestAnimationFrame(tick) : 0; };
  play = requestAnimationFrame(tick);
}
$('slider').addEventListener('pointerdown', stopPlay);
$('slider').addEventListener('input', () => { stopPlay(); setT($('slider').value / 100); });
$('exampleBtn').onclick = () => { doc = exampleDoc(); openCompare(true, true); };

/* карточка */
let cardUrl = '', cardBlob = null, cardJob = 0;
async function drawCard() {
  const job = ++cardJob;
  $('cardInfo').textContent = 'Рисую карточку…';
  const S = solve(doc);
  let shot = null, info = $('withMap').checked ? 'На карточке видна карта. Проверь, что готов её показать.' : 'На карточке нет карты, адреса и координат.';
  if ($('withMap').checked && S) { try { shot = await compare.snapshot(540, 280); } catch { $('withMap').checked = false; info = 'Карта не догрузилась, карточка сделана без неё.'; } }
  const c = await makeCard(doc, S, shot);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  if (job !== cardJob) return;
  URL.revokeObjectURL(cardUrl);
  cardBlob = blob; cardUrl = URL.createObjectURL(blob);
  $('cardImg').src = $('cardSave').href = cardUrl;
  const file = new File([blob], 'dvor-po-pamyati.png', { type: 'image/png' });
  $('cardShare').hidden = !navigator.canShare?.({ files: [file] });
  $('cardInfo').textContent = info;
}
$('toCard').onclick = () => { $('withMap').checked = false; $('cardTitle').value = doc.title; $('cardDlg').showModal(); drawCard(); };
$('withMap').onchange = drawCard;
let titleTimer;
$('cardTitle').oninput = () => { doc.title = cleanText($('cardTitle').value, 40); save(); clearTimeout(titleTimer); titleTimer = setTimeout(drawCard, 400); };
$('cardShare').onclick = () => navigator.share({ files: [new File([cardBlob], 'dvor-po-pamyati.png', { type: 'image/png' })] }).catch(() => {});
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));

/* запуск */
document.querySelectorAll('[data-ad]').forEach((b) => { if (!AD) return b.remove(); b.hidden = false; b.querySelector('[data-ad-link]').href = adLink(location.search); });
$('repo').href = REPO;
let rz;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (screen === 'home') paintHero(); }, 80); });
history.replaceState({ screen: 'home' }, '');
show('home', false);
if (location.hash.startsWith('#d=')) openLink();
document.fonts.load('30px Neucha', 'двор').then(() => { if (screen === 'home') paintHero(); editor.paint(); });
