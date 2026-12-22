// Одна настройка рекламы: false убирает её с сайта и с карточки.
export const AD = true;
export const AD_BOT = 'https://t.me/SkyrimVPN_bot?start=';
export const AD_MARK = 'dvor';
export const REPO = 'https://github.com/Kochurin/dvor-po-pamyati';
export const SITE_LABEL = 'kochurin.github.io/dvor-po-pamyati';

export const TILES = 'https://tiles.openfreemap.org/planet';
export const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
export const GEOCODER = 'https://nominatim.openstreetmap.org/search';

// Сообщение Telegram вмещает 4096 знаков, оставляем место для текста рядом.
export const LINK_SOFT = 2000;
export const LINK_MAX = 3800;

// ?from=vk превращает метку dvor в dvor_vk. Чужие символы отбрасываются.
export function adLink(search = '') {
  const from = (new URLSearchParams(search).get('from') || '').toLowerCase();
  return AD_BOT + AD_MARK + (/^[a-z0-9]{1,16}$/.test(from) ? '_' + from : '');
}
