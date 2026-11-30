const cache = new Map();

async function search(kanji) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const url = new URL('https://apiv2.immersionkit.com/search');
    url.search = new URLSearchParams({ q: kanji, category: 'anime', showUrlInMedia: 'true', limit: '5' });
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const data = await response.json();
    const isUrl = value => /^https?:\/\//.test(value);
    const item = data.examples.find(row => row && isUrl(row.image) && isUrl(row.sound) &&
      typeof row.sentence === 'string' && row.sentence.trim() &&
      typeof row.title === 'string' && row.title.trim());
    if (!item) return null;
    return {
      imageUrl: item.image,
      audioUrl: item.sound,
      jp: item.sentence,
      source: item.title.replaceAll('_', ' ')
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAnimeMedia(kanji, settings) {
  if (!settings.enableAnimeMedia || !kanji) return null;
  if (!cache.has(kanji)) cache.set(kanji, search(kanji));
  return cache.get(kanji);
}
