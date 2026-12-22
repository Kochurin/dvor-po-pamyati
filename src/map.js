import { GEOCODER, GLYPHS, TILES } from './config.js';

const name = ['coalesce', ['get', 'name:ru'], ['get', 'name']];
const font = ['Noto Sans Regular'];
const halo = { 'text-halo-color': '#f3eee1', 'text-halo-width': 1.4 };
const road = (id, classes, color, w14, w18) => ({
  id, type: 'line', source: 'osm', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', classes]],
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: { 'line-color': color, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 8, 0.4, 14, w14, 18, w18] },
});
const BIG = ['motorway', 'trunk', 'primary', 'secondary'];
const MID = ['tertiary', 'minor'];
// Свой стиль: бумажный план, на котором видно дома и номера.
const style = {
  version: 8,
  glyphs: GLYPHS,
  sources: { osm: { type: 'vector', url: TILES, attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>' } },
  layers: [
    { id: 'paper', type: 'background', paint: { 'background-color': '#efe9da' } },
    { id: 'green', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood', 'farmland']]], paint: { 'fill-color': '#d5e0b6', 'fill-opacity': 0.8 } },
    { id: 'use', type: 'fill', source: 'osm', 'source-layer': 'landuse', filter: ['in', ['get', 'class'], ['literal', ['school', 'kindergarten', 'playground', 'pitch', 'stadium', 'hospital']]], paint: { 'fill-color': '#ecd9b0', 'fill-opacity': 0.8 } },
    { id: 'park', type: 'fill', source: 'osm', 'source-layer': 'park', paint: { 'fill-color': '#cfddb0', 'fill-opacity': 0.5 } },
    { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': '#a9cdd8' } },
    { id: 'river', type: 'line', source: 'osm', 'source-layer': 'waterway', paint: { 'line-color': '#a9cdd8', 'line-width': 2 } },
    road('mid-case', MID, '#c9bfa6', 3.4, 20), road('big-case', BIG, '#c4a566', 5, 30),
    { ...road('path', ['path', 'pedestrian'], '#b39b6d', 0.8, 2.4), paint: { 'line-color': '#b39b6d', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.6, 18, 2.2], 'line-dasharray': [2, 1.6] } },
    road('service', ['service', 'track'], '#ffffff', 1, 8), road('mid', MID, '#ffffff', 2.4, 17), road('big', BIG, '#fbe3a6', 4, 27),
    { ...road('rail', ['rail', 'transit'], '#9d9688', 1, 2.5) },
    { id: 'house', type: 'fill', source: 'osm', 'source-layer': 'building', minzoom: 13, paint: { 'fill-color': '#d9c6a2', 'fill-outline-color': '#94815b' } },
    { id: 'house-line', type: 'line', source: 'osm', 'source-layer': 'building', minzoom: 15, paint: { 'line-color': '#94815b', 'line-width': 1 } },
    { id: 'street', type: 'symbol', source: 'osm', 'source-layer': 'transportation_name', minzoom: 13, layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': font, 'text-size': 12 }, paint: { 'text-color': '#5c5342', ...halo } },
    { id: 'num', type: 'symbol', source: 'osm', 'source-layer': 'housenumber', minzoom: 16, layout: { 'text-field': ['get', 'housenumber'], 'text-font': font, 'text-size': 12 }, paint: { 'text-color': '#4a3d22', ...halo } },
    { id: 'poi', type: 'symbol', source: 'osm', 'source-layer': 'poi', minzoom: 16.5, filter: ['in', ['get', 'class'], ['literal', ['school', 'kindergarten', 'park', 'playground', 'hospital', 'college', 'library']]], layout: { 'text-field': name, 'text-font': font, 'text-size': 11, 'text-max-width': 8 }, paint: { 'text-color': '#6d5426', ...halo } },
    { id: 'place', type: 'symbol', source: 'osm', 'source-layer': 'place', maxzoom: 15, filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'suburb', 'quarter', 'country']]], layout: { 'text-field': name, 'text-font': font, 'text-size': ['match', ['get', 'class'], 'country', 15, 'city', 16, 'town', 14, 12] }, paint: { 'text-color': '#2f3440', ...halo } },
  ],
};

let lib;
function loadLib() {
  lib ||= new Promise((ok, no) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'vendor/maplibre-gl.css';
    const js = document.createElement('script');
    js.src = 'vendor/maplibre-gl.js';
    js.onload = () => ok(window.maplibregl);
    js.onerror = () => { lib = null; js.remove(); css.remove(); no(new Error('lib')); };
    document.head.append(css, js);
  });
  return lib;
}
const RU = {
  'NavigationControl.ZoomIn': 'Ближе', 'NavigationControl.ZoomOut': 'Дальше', 'AttributionControl.ToggleAttribution': 'Источники карты', 'Map.Title': 'Карта',
  'CooperativeGesturesHandler.WindowsHelpText': '', 'CooperativeGesturesHandler.MacHelpText': '', 'CooperativeGesturesHandler.MobileHelpText': '',
};
export async function createMap(box) {
  const gl = await loadLib();
  const map = new gl.Map({ container: box, style, center: [50, 56], zoom: 3, maxZoom: 20, attributionControl: false, locale: RU, pitchWithRotate: false, touchPitch: false, maxPitch: 0, fadeDuration: 150 });
  map.addControl(new gl.AttributionControl({ compact: false }), 'bottom-right');
  map.addControl(new gl.NavigationControl({ showCompass: false }), 'top-right');
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('slow')), 25000); map.once('style.load', () => { clearTimeout(t); ok(); }); });
  return { map, gl };
}

// Nominatim: только по кнопке, не чаще раза в секунду, повтор берём из памяти.
const seen = new Map();
let last = 0;
export async function findPlace(q) {
  const key = q.trim().toLowerCase().replace(/\s+/g, ' ');
  if (seen.has(key)) return seen.get(key);
  const wait = last + 1100 - Date.now();
  last = Math.max(Date.now(), last + 1100);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const u = new URL(GEOCODER);
  u.search = new URLSearchParams({ format: 'jsonv2', limit: '5', 'accept-language': 'ru', q: key });
  const res = await fetch(u, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error('geocoder ' + res.status);
  const list = (await res.json()).map((r) => ({
    label: String(r.display_name), lat: +r.lat, lon: +r.lon,
    box: r.boundingbox?.map(Number), small: r.place_rank >= 28,
  })).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  seen.set(key, list);
  return list;
}
