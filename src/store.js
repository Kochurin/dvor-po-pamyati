// Всё лежит только в браузере человека.
const KEY = 'dvor:v1';
const rnd = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const newTag = (taken = []) => { let t; do t = 1 + rnd(16000); while (taken.includes(t)); return t; };
export const uid = () => rnd(4294967295).toString(36) + Date.now().toString(36).slice(-4);

export function newDoc() {
  const me = newTag();
  return { id: 1 + rnd(2 ** 31), title: '', me, authors: [{ tag: me, name: '' }], items: [], pins: [], gone: [], at: Date.now() };
}

// Склейка по авторам: своё берём из браузера, чужое из ссылки, а тех, кого
// в ссылке нет, не теряем. Поэтому двор можно послать сразу двум друзьям.
export function mergeShared(local, incoming) {
  const doc = structuredClone(incoming);
  if (!local) {
    doc.me = newTag(doc.authors.map((a) => a.tag));
    doc.authors.push({ tag: doc.me, name: '' });
    return { ...doc, at: Date.now() };
  }
  const inLink = new Set(incoming.authors.map((a) => a.tag));
  const keep = (tag) => tag === local.me || !inLink.has(tag);
  const authors = incoming.authors.map((a) => (a.tag === local.me ? local.authors.find((x) => x.tag === a.tag) || a : a));
  for (const a of local.authors) if (!inLink.has(a.tag)) authors.push(a);
  // Свой мел остаётся того же цвета, что и раньше.
  const order = local.authors.map((a) => a.tag);
  authors.sort((p, q) => (order.indexOf(p.tag) + 1 || 99) - (order.indexOf(q.tag) + 1 || 99));
  const fresh = doc.items.filter((i) => !keep(i.a));
  const ids = new Map(fresh.map((i) => [i.id, uid()]));
  const items = [...local.items.filter((i) => keep(i.a)), ...fresh.map((i) => ({ ...i, id: ids.get(i.id) }))];
  const usePins = !local.pins.length && doc.pins.length;
  const pins = usePins ? doc.pins.map((p) => ({ ...p, i: ids.get(p.i) || null })) : local.pins;
  return { ...local, title: local.title || doc.title, authors, items, pins, at: Date.now() };
}

export function createStore(storage) {
  let docs = {};
  let current = null;
  const load = () => {
    try {
      const d = JSON.parse(storage.getItem(KEY) || '{}');
      docs = d.docs || {};
      current = docs[d.current] ? d.current : null;
    } catch { docs = {}; current = null; }
  };
  load();
  const write = () => {
    try { storage.setItem(KEY, JSON.stringify({ docs, current })); return true; } catch { return false; }
  };
  return {
    list: () => Object.values(docs).filter((d) => d.items.length).sort((a, b) => b.at - a.at),
    get: (id) => docs[id] || null,
    current: () => (current ? docs[current] : null),
    save(doc) { load(); docs[doc.id] = { ...doc, at: Date.now() }; current = String(doc.id); return write(); },
    remove(id) { load(); delete docs[id]; if (current === String(id)) current = null; return write(); },
  };
}
