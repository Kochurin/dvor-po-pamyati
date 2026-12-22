// Рисунок в ссылке: короткая двоичная запись, сжатие deflate, буквы и цифры.
// Только 0-9A-Za-z: мессенджеры портят «_», «-» и «~» разметкой и автозаменой.
import { simplify } from './geometry.js';
import { STAMPS } from './stamps.js';
import { LINK_MAX, LINK_SOFT } from './config.js';

const ABC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BLOCK = 32;
const lenFor = (bytes) => Math.ceil((bytes * 8) / Math.log2(62));
const MAX = { chars: 20000, bytes: 60000, items: 400, points: 20000, name: 16, text: 40, title: 40, pins: 30, authors: 12 };
export const LIMITS = MAX;

export class BadLink extends Error {}
const bad = (why) => { throw new BadLink(why); };

export function toBase62(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += BLOCK) {
    const part = bytes.subarray(i, i + BLOCK);
    let n = 0n;
    for (const b of part) n = (n << 8n) | BigInt(b);
    let s = '';
    for (let k = lenFor(part.length); k > 0; k--) { s = ABC[Number(n % 62n)] + s; n /= 62n; }
    out += s;
  }
  return out;
}
export function fromBase62(str) {
  const full = lenFor(BLOCK);
  const out = [];
  for (let i = 0; i < str.length; i += full) {
    const part = str.slice(i, i + full);
    let size = BLOCK;
    if (part.length < full) {
      size = 1;
      while (size < BLOCK && lenFor(size) < part.length) size++;
      if (lenFor(size) !== part.length) bad('length');
    }
    let n = 0n;
    for (const c of part) {
      const v = ABC.indexOf(c);
      if (v < 0) bad('char');
      n = n * 62n + BigInt(v);
    }
    const buf = new Array(size);
    for (let k = size - 1; k >= 0; k--) { buf[k] = Number(n & 255n); n >>= 8n; }
    if (n) bad('overflow');
    out.push(...buf);
  }
  return Uint8Array.from(out);
}

async function pipe(bytes, stream, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { reader.cancel().catch(() => {}); bad('too big'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

const checksum = (bytes) => {
  let a = 1, b = 0;
  for (const x of bytes) { a = (a + x) % 251; b = (b + a) % 251; }
  return [a, b];
};

class Writer {
  b = [];
  u(n) { n = Math.max(0, Math.round(n)); while (n > 127) { this.b.push((n % 128) | 128); n = Math.floor(n / 128); } this.b.push(n); }
  z(n) { n = Math.round(n); this.u(n < 0 ? -n * 2 - 1 : n * 2); }
  s(t, max) { const e = new TextEncoder().encode([...String(t || '')].slice(0, max).join('')); this.u(e.length); this.b.push(...e); }
}
class Reader {
  i = 0;
  constructor(b) { this.b = b; }
  byte() { if (this.i >= this.b.length) bad('short'); return this.b[this.i++]; }
  u() { let n = 0, m = 1; for (let k = 0; k < 7; k++) { const x = this.byte(); n += (x & 127) * m; if (x < 128) return n; m *= 128; } return bad('varint'); }
  z() { const n = this.u(); return n % 2 ? -(n + 1) / 2 : n / 2; }
  s(max) {
    const n = this.u();
    if (n > max * 4 || this.i + n > this.b.length) bad('text');
    const t = new TextDecoder().decode(this.b.subarray(this.i, this.i + n));
    this.i += n;
    return cleanText(t, max);
  }
  max(limit) { const n = this.u(); if (n > limit) bad('count'); return n; }
}
export const cleanText = (t, max) => [...String(t).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('');

function pack(doc, { place, tol }) {
  const w = new Writer();
  const authors = doc.authors.filter((a) => doc.items.some((i) => i.a === a.tag)).slice(0, MAX.authors);
  const items = doc.items.filter((i) => authors.some((a) => a.tag === i.a)).slice(0, MAX.items);
  const pins = place ? (doc.pins || []).slice(0, MAX.pins) : [];
  w.u(1); // версия
  w.u(doc.id);
  w.s(doc.title, MAX.title);
  w.u(authors.length);
  for (const a of authors) { w.u(a.tag); w.s(a.name, MAX.name); }
  w.u(items.length);
  let x = 500, y = 500;
  const go = (nx, ny) => { nx = Math.round(nx); ny = Math.round(ny); w.z(nx - x); w.z(ny - y); x = nx; y = ny; };
  for (const it of items) {
    w.u(authors.findIndex((a) => a.tag === it.a));
    if (it.k === 'l') {
      const p = tol ? simplify(it.p, tol) : it.p;
      w.u(0); w.u(p.length);
      for (const [px, py] of p) go(px, py);
    } else {
      w.u(it.t + 1); go(it.x, it.y);
      w.u((((Math.round(it.r / 3) % 120) + 120) % 120));
      w.u(it.s * 20); w.u(it.l * 10); w.s(it.text, MAX.text);
    }
  }
  w.u(pins.length);
  for (const p of pins) { w.u(items.findIndex((i) => i.id === p.i) + 1); w.z(p.x); w.z(p.y); w.z(p.lat * 1e5); w.z(p.lon * 1e5); }
  return Uint8Array.from(w.b);
}

function unpack(bytes) {
  const r = new Reader(bytes);
  if (r.u() !== 1) bad('version');
  const doc = { id: r.u(), title: r.s(MAX.title), authors: [], items: [], pins: [], gone: [] };
  for (let n = r.max(MAX.authors); n > 0; n--) doc.authors.push({ tag: r.u(), name: r.s(MAX.name) });
  let x = 500, y = 500, total = 0;
  const step = () => { x += r.z(); y += r.z(); if (Math.abs(x) > 20000 || Math.abs(y) > 20000) bad('range'); return [x, y]; };
  const count = r.max(MAX.items);
  for (let n = 0; n < count; n++) {
    const a = doc.authors[r.u()]?.tag ?? bad('author');
    const kind = r.u();
    if (kind === 0) {
      const len = r.max(MAX.points);
      if (!len || (total += len) > MAX.points) bad('points');
      const p = [];
      for (let k = 0; k < len; k++) p.push(step());
      doc.items.push({ id: 'n' + n, k: 'l', a, p });
    } else {
      if (!STAMPS[kind - 1]) bad('stamp');
      const [sx, sy] = step();
      const rr = r.max(119) * 3, s = r.max(200) / 20, l = r.max(60) / 10;
      doc.items.push({ id: 'n' + n, k: 's', a, t: kind - 1, x: sx, y: sy, r: rr, s: Math.max(0.3, s), l: Math.max(0.3, l), text: r.s(MAX.text) });
    }
  }
  for (let n = r.max(MAX.pins); n > 0; n--) {
    const i = r.max(count);
    const p = { i: i ? 'n' + (i - 1) : null, x: r.z(), y: r.z(), lat: r.z() / 1e5, lon: r.z() / 1e5 };
    if (Math.abs(p.lat) > 85 || Math.abs(p.lon) > 180) bad('place');
    doc.pins.push(p);
  }
  if (r.i !== bytes.length) bad('tail');
  return doc;
}

async function seal(raw) {
  const body = new Uint8Array(raw.length + 2);
  body.set(checksum(raw)); body.set(raw, 2);
  let best = 'a' + toBase62(body);
  if (typeof CompressionStream !== 'undefined') {
    try {
      const z = 'b' + toBase62(await pipe(body, new CompressionStream('deflate-raw'), Infinity));
      if (z.length < best.length) best = z;
    } catch { /* старый браузер: остаётся запись без сжатия */ }
  }
  return best;
}

// place=false по умолчанию: координаты попадают в ссылку только по явному согласию.
// Длинный рисунок сначала упрощаем, пока ссылка не станет удобной для мессенджера.
export async function encodeDoc(doc, { place = false } = {}) {
  let code = '';
  for (const tol of [0, 3, 5, 8, 12, 18]) {
    code = await seal(pack(doc, { place, tol }));
    if (code.length <= LINK_SOFT) return { code, simplified: tol > 5, tooLong: false };
  }
  return { code, simplified: true, tooLong: code.length > LINK_MAX };
}

export async function decodeDoc(code) {
  if (typeof code !== 'string' || !/^[ab][0-9A-Za-z]+$/.test(code)) bad('format');
  if (code.length > MAX.chars) bad('too long');
  let body = fromBase62(code.slice(1));
  if (code[0] === 'b') {
    if (typeof DecompressionStream === 'undefined') bad('old browser');
    try { body = await pipe(body, new DecompressionStream('deflate-raw'), MAX.bytes); } catch (e) { bad(e.message); }
  }
  if (body.length < 3) bad('short');
  const raw = body.subarray(2);
  const [a, b] = checksum(raw);
  if (a !== body[0] || b !== body[1]) bad('checksum');
  return unpack(raw);
}
