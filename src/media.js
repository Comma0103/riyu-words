const cacheKey = 'jp_media_cache_v1';
const pending = new Map();

function readCache() {
  try {
    const rows = JSON.parse(globalThis.localStorage.getItem(cacheKey)) || [];
    return new Map(rows.slice(-300));
  } catch {
    return new Map();
  }
}
let cache;

function remember(kanji, list) {
  cache.set(kanji, list);
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  try {
    globalThis.localStorage?.setItem(cacheKey, JSON.stringify([...cache]));
  } catch {
    // 存储空间不足时继续使用本页缓存。
  }
}

async function search(kanji) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = new URL('https://apiv2.immersionkit.com/search');
    url.search = new URLSearchParams({ q: kanji, category: 'anime', showUrlInMedia: 'true', limit: '5' });
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return [];
    const data = await response.json();
    const isUrl = value => typeof value === 'string' && /^https?:\/\//.test(value);
    const hasText = value => typeof value === 'string' && value.trim();
    const list = [];
    for (const row of data.examples) {
      if (!isUrl(row?.image) || !isUrl(row.sound) || !hasText(row.sentence) || !hasText(row.title)) continue;
      if (list.some(item => item.imageUrl === row.image)) continue;
      const source = row.title.replaceAll('_', ' ');
      list.push({ imageUrl: row.image, audioUrl: row.sound, jp: row.sentence, source });
      if (list.length === 5) break;
    }
    remember(kanji, list);
    return list;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAnimeList(kanji, settings) {
  if (!settings.enableAnimeMedia || !kanji) return [];
  cache ??= readCache();
  if (cache.has(kanji)) return cache.get(kanji);
  if (!pending.has(kanji)) pending.set(kanji, search(kanji).finally(() => pending.delete(kanji)));
  return pending.get(kanji);
}

export async function fetchAnimeMedia(kanji, settings) {
  const list = await fetchAnimeList(kanji, settings);
  return list[0] || null;
}

export function prefetchMedia(words, settings) {
  return Promise.all(words.map(async word => {
    const media = await fetchAnimeMedia(word.kanji, settings);
    const url = word.imageUrl || media?.imageUrl;
    if (url && globalThis.Image) new Image().src = url;
  }));
}
