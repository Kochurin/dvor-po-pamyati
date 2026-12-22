import test from 'node:test';
import assert from 'node:assert/strict';
import { BadLink, cleanText, decodeDoc, encodeDoc, fromBase62, toBase62 } from '../src/codec.js';
import { createStore, mergeShared, newDoc } from '../src/store.js';
import { adLink, LINK_MAX, LINK_SOFT } from '../src/config.js';

const line = (n, ph = 0) => Array.from({ length: n }, (_, i) => [Math.round(100 + i * 6), Math.round(400 + 200 * Math.sin(i / 9 + ph) + ((i * 7919) % 13))]);
function yard(lines = 4, pts = 40) {
  const d = newDoc();
  d.title = 'Наш двор';
  d.authors[0].name = 'Саня';
  for (let i = 0; i < lines; i++) d.items.push({ id: 'l' + i, k: 'l', a: d.me, p: line(pts, i) });
  for (let t = 0; t < 12; t++) d.items.push({ id: 's' + t, k: 's', a: d.me, t, x: 80 * t, y: -40 + 90 * t, r: 30 * t, s: 1.25, l: 1.5, text: t === 10 ? 'дом Саши 🏠' : '' });
  d.pins = [{ i: 's1', x: 80, y: 50, lat: 55.68923, lon: 37.57748 }, { i: null, x: 10, y: 20, lat: -33.9, lon: -70.5 }];
  return d;
}
const strip = (d) => d.items.map(({ id, ...r }) => r);

test('base62 обратим на любой длине', () => {
  for (let n = 0; n < 100; n++) {
    const b = Uint8Array.from({ length: n }, (_, i) => (i * 73 + n) & 255);
    assert.deepEqual(fromBase62(toBase62(b)), b);
    assert.deepEqual(fromBase62(toBase62(new Uint8Array(n).fill(255))), new Uint8Array(n).fill(255));
  }
});
test('рисунок переживает ссылку без потерь', async () => {
  const d = yard(2, 20);
  const { code } = await encodeDoc(d);
  assert.match(code, /^[0-9A-Za-z]+$/);
  const back = await decodeDoc(code);
  assert.deepEqual(strip(back), strip(d));
  assert.equal(back.title, 'Наш двор'); assert.equal(back.authors[0].name, 'Саня'); assert.equal(back.id, d.id);
});
test('координаты не попадают в ссылку без согласия', async () => {
  const d = yard();
  assert.deepEqual((await decodeDoc((await encodeDoc(d)).code)).pins, []);
  const withPlace = await decodeDoc((await encodeDoc(d, { place: true })).code);
  assert.equal(withPlace.pins.length, 2);
  assert.equal(withPlace.pins[0].lat, 55.68923); assert.equal(withPlace.pins[1].lon, -70.5);
  const same = { ...d, pins: [] };
  assert.equal((await encodeDoc(d)).code, (await encodeDoc(same)).code);
});
test('обычный двор помещается в 2000 знаков, большой упрощается', async () => {
  const a = await encodeDoc(yard(12, 30));
  assert.ok(a.code.length <= LINK_SOFT, String(a.code.length));
  const b = await encodeDoc(yard(60, 80));
  assert.ok(b.code.length <= LINK_MAX || b.tooLong, String(b.code.length));
  await decodeDoc(b.code);
});
test('слишком большой рисунок честно помечается', async () => {
  const d = yard(0);
  let r = 1;
  const next = () => (r = (r * 48271) % 2147483647) % 1900;
  for (let i = 0; i < 300; i++) d.items.push({ id: 'z' + i, k: 'l', a: d.me, p: Array.from({ length: 30 }, () => [next(), next()]) });
  assert.equal((await encodeDoc(d)).tooLong, true);
});
test('обрезанная, испорченная и чужая ссылка дают BadLink', async () => {
  const { code } = await encodeDoc(yard());
  const broken = [code.slice(0, -1), code.slice(0, -20), code.slice(0, 40), '', 'a', 'b', 'zzz', 'a!!', '<script>', 'b' + '0'.repeat(300), code.slice(0, 50) + (code[50] === 'x' ? 'y' : 'x') + code.slice(51), 'a' + '1'.repeat(30000)];
  for (const c of broken) await assert.rejects(decodeDoc(c), BadLink, c.slice(0, 20));
});
test('бомба из сжатых нулей не распаковывается', async () => {
  const z = new Response(new Blob([new Uint8Array(5e6)]).stream().pipeThrough(new CompressionStream('deflate-raw')));
  await assert.rejects(decodeDoc('b' + toBase62(new Uint8Array(await z.arrayBuffer()))), BadLink);
});
test('управляющие символы в тексте вычищаются', () => {
  assert.equal(cleanText('а\u202eб\n\n в', 10), 'а б в');
});

const add = (d, a, x) => d.items.push({ id: 'i' + Math.random(), k: 's', a, t: 7, x, y: 0, r: 0, s: 1, l: 1, text: '' });
const send = async (d) => decodeDoc((await encodeDoc(d)).code);
test('друг дорисовывает другим мелом, хозяин получает оба слоя', async () => {
  const me = yard(1, 10);
  const friend = mergeShared(null, await send(me));
  assert.notEqual(friend.me, me.me); assert.equal(friend.authors.length, 2);
  add(friend, friend.me, 777);
  add(me, me.me, 555); // хозяин тем временем дорисовал ещё
  const merged = mergeShared(me, await send(friend));
  assert.equal(merged.me, me.me);
  assert.ok(merged.items.some((i) => i.x === 777 && i.a === friend.me));
  assert.ok(merged.items.some((i) => i.x === 555));
  assert.equal(merged.items.length, me.items.length + 1);
  assert.equal(merged.pins.length, 2);
  const again = mergeShared(merged, await send(friend));
  assert.equal(again.items.length, merged.items.length, 'повторное открытие не плодит копии');
});
test('два друга рисуют одновременно, никто не пропадает', async () => {
  const me = yard(1, 10);
  const link = await send(me);
  const a = mergeShared(null, link), b = mergeShared(null, link);
  add(a, a.me, 1001); add(b, b.me, 1002);
  const m = mergeShared(mergeShared(me, await send(a)), await send(b));
  assert.deepEqual(m.items.filter((i) => i.x > 1000).map((i) => i.x).sort(), [1001, 1002]);
  assert.equal(m.authors[0].tag, me.me, 'цвет хозяина не меняется');
});
test('хранилище: автосохранение, несколько дворов, битые данные', () => {
  const mem = {}; const s = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const st = createStore(s); const a = yard(), b = yard();
  st.save(a); st.save(b);
  assert.equal(createStore(s).current().id, b.id); assert.equal(st.list().length, 2);
  st.remove(b.id); assert.equal(st.current(), null);
  mem['dvor:v1'] = '{битое'; assert.equal(createStore(s).current(), null);
});
test('метка канала', () => {
  assert.match(adLink('?from=vk'), /start=dvor_vk$/); assert.match(adLink('?from=%3Cx'), /start=dvor$/); assert.match(adLink(''), /start=dvor$/);
});
