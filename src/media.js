const cacheKey = 'jp_media_cache_v1';
const pending = new Map();
const queue = [];
let active = 0;
const seeds = fetch(new URL('../data/anime-seeds.json', import.meta.url))
  .then(reply => reply.ok ? reply.json() : {}).catch(() => ({}));

function readCache() {
  try {
    const rows = JSON.parse(globalThis.localStorage.getItem(cacheKey)) || [];
    return new Map(rows.slice(-300));
  } catch {
    return new Map();
  }
}
let cache;

function mergeSeed(old, supplied) {
  const list = supplied.map(seed => {
    const saved = old.find(item => item.imageUrl === seed.imageUrl || item.jp === seed.jp);
    return { ...seed, ...saved, cn: saved?.cn || seed.cn, furigana: saved?.furigana || seed.furigana };
  });
  return list.concat(old.filter(item => !list.some(seed => seed.imageUrl === item.imageUrl))).slice(0, 5);
}

function saveCache() {
  try {
    globalThis.localStorage?.setItem(cacheKey, JSON.stringify([...cache]));
  } catch {
    // 存储空间不足时继续使用本页缓存。
  }
}

function remember(kanji, list) {
  cache.set(kanji, list);
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  saveCache();
}

function loadCache(supplied) {
  cache = readCache();
  let changed = false;
  for (const [kanji, old] of cache) {
    if (!Array.isArray(supplied[kanji])) continue;
    const merged = mergeSeed(old, supplied[kanji]);
    if (JSON.stringify(old) === JSON.stringify(merged)) continue;
    cache.set(kanji, merged);
    changed = true;
  }
  if (changed) saveCache();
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
      if (!isUrl(row?.image) || !isUrl(row.sound)) continue;
      if (!hasText(row.sentence) || !hasText(row.title)) continue;
      if (list.some(item => item.imageUrl === row.image)) continue;
      const source = row.title.replaceAll('_', ' ');
      const en = typeof row.translation === 'string' ? row.translation.trim() : '';
      const furigana = row.sentence_with_furigana || '';
      list.push({ imageUrl: row.image, audioUrl: row.sound, jp: row.sentence, furigana, source, en, cn: '' });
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

function runQueue() {
  while (active < 3 && queue.length) {
    const first = Math.max(0, queue.findIndex(job => job.visible));
    const [job] = queue.splice(first, 1);
    active++;
    search(job.kanji).then(job.resolve).finally(() => {
      active--;
      pending.delete(job.kanji);
      runQueue();
    });
  }
}

async function requestList(kanji, settings, visible) {
  if (!settings.enableAnimeMedia || !kanji) return [];
  const supplied = await seeds || {};
  if (!cache) loadCache(supplied);
  const list = cache.get(kanji) || supplied[kanji];
  if (Array.isArray(list)) return list;
  const existing = pending.get(kanji);
  if (existing) {
    if (visible) existing.visible = true;
    return existing.promise;
  }
  const job = { kanji, visible };
  job.promise = new Promise(resolve => { job.resolve = resolve; });
  pending.set(kanji, job);
  queue.push(job);
  runQueue();
  return job.promise;
}

export function fetchAnimeList(kanji, settings) {
  return requestList(kanji, settings, true);
}

export async function fetchAnimeMedia(kanji, settings) {
  const list = await requestList(kanji, settings, false);
  return list[0] || null;
}

export function prefetchMedia(words, settings) {
  return Promise.all(words.map(async word => {
    const media = await fetchAnimeMedia(word.kanji, settings);
    const url = word.imageUrl || media?.imageUrl;
    if (url && globalThis.Image) new Image().src = url;
  }));
}

const translating = new Map();
export async function translateAnime(kanji, media) {
  if (media.cn) return media.cn;
  if (!media.jp) return media.en || '';
  if (translating.has(media.jp)) return translating.get(media.jp);
  const job = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const url = new URL('https://api.mymemory.translated.net/get');
      url.search = new URLSearchParams({ q: media.jp.slice(0, 200), langpair: 'ja|zh-CN' });
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return media.en || '';
      const data = await res.json();
      const cn = data?.responseData?.translatedText?.trim() || '';
      if (cn && cache) {
        media.cn = cn;
        const list = cache.get(kanji) || (await seeds)?.[kanji];
        if (list) remember(kanji, list.map(item => item.imageUrl === media.imageUrl ? media : item));
      }
      return cn || media.en || '';
    } catch {
      return media.en || '';
    } finally {
      clearTimeout(timer);
      translating.delete(media.jp);
    }
  })();
  translating.set(media.jp, job);
  return job;
}
