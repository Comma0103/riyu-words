const titles = {
  '1 litre of tears': '一公升的眼泪',
  'alya sometimes hides her feelings in russian': '不时轻声地以俄语遮羞的邻座艾莉同学',
  'angel beats': '天使的心跳',
  'anohana the flower we saw that day': '未闻花名',
  'assassination classroom season 1': '暗杀教室 第一季',
  'bakemonogatari': '化物语',
  'boku no hero academia season 1': '我的英雄学院 第一季',
  'border': 'BORDER 灵异界限',
  'bunny drop': '白兔糖',
  'cardcaptor sakura': '魔卡少女樱',
  'castle in the sky': '天空之城',
  'chobits': '人形电脑天使心',
  'clannad': 'CLANNAD',
  'clannad after story': 'CLANNAD ～AFTER STORY～',
  'code geass season 1': '反叛的鲁路修 第一季',
  'cyberpunk 2077': '赛博朋克 2077',
  'daily lives of high school boys': '男子高中生的日常',
  'death note': '死亡笔记',
  'demon slayer kimetsu no yaiba': '鬼灭之刃',
  'durarara': '无头骑士异闻录',
  'erased': '只有我不存在的城市',
  'fairy tail': '妖精的尾巴',
  'fate stay night unlimited blade works': 'Fate/stay night [UBW]',
  'fate zero': 'Fate/Zero',
  'fermat kitchen': '费马的料理',
  'frieren beyond journey s end': '葬送的芙莉莲',
  'from the new world': '来自新世界',
  'from up on poppy hill': '虞美人盛开的山坡',
  'fruits basket season 1': '水果篮子 第一季',
  'fullmetal alchemist brotherhood': '钢之炼金术师 FA',
  'girls band cry': '哭泣少女乐队',
  'god s blessing on this wonderful world': '为美好的世界献上祝福！',
  'good morning call': '爱情起床号',
  'grave of the fireflies': '萤火虫之墓',
  'haruhi suzumiya': '凉宫春日的忧郁',
  'howl s moving castle': '哈尔的移动城堡',
  'hunter x hunter': '全职猎人',
  'hyouka': '冰菓',
  'i am mita your housekeeper': '家政妇三田',
  'i m taking the day off': '今天不上班',
  'is the order a rabbit': '请问您今天要来点兔子吗？',
  'k on': '轻音少女',
  'kakegurui': '狂赌之渊',
  'kanon 2006': '雪之少女（2006）',
  'kiki s delivery service': '魔女宅急便',
  'kill la kill': '斩服少女',
  'kino s journey': '奇诺之旅',
  'kokoro connect': '恋爱随意链',
  'legal high season 1': '胜者即是正义 第一季',
  'little witch academia': '小魔女学园',
  'lucky star': '幸运星',
  'mahou shoujo madoka magica': '魔法少女小圆',
  'million yen woman': '百万日元的女人们',
  'mob psycho 100': '灵能百分百',
  'mononoke': '怪化猫',
  'my little sister can t be this cute': '我的妹妹哪有这么可爱！',
  'my neighbor totoro': '龙猫',
  'new game': 'NEW GAME!',
  'nisekoi': '伪恋',
  'no game no life': '游戏人生',
  'noragami': '野良神',
  'one week friends': '一周的朋友',
  'only yesterday': '岁月的童话',
  'overprotected kahoko': '过保护的加穗子',
  'princess mononoke': '幽灵公主',
  'psycho pass': '心理测量者',
  'quartet': '四重奏',
  're zero starting life in another world': 'Re：从零开始的异世界生活',
  'relife': '重返17岁',
  'sailor suit and machine gun 2006': '水手服与机关枪（2006）',
  'shirokuma cafe': '白熊咖啡厅',
  'skyrim': '上古卷轴5：天际',
  'smoking': '剥皮师',
  'sound euphonium': '吹响！上低音号',
  'spirited away': '千与千寻',
  'steins gate': '命运石之门',
  'sword art online': '刀剑神域',
  'the cat returns': '猫的报恩',
  'the garden of words': '言叶之庭',
  'the girl who leapt through time': '穿越时空的少女',
  'the irregular at magic high school': '魔法科高中的劣等生',
  'the journalist': '新闻记者',
  'the pet girl of sakurasou': '樱花庄的宠物女孩',
  'the secret world of arrietty': '借东西的小人阿莉埃蒂',
  'the tunnel to summer the exit of goodbyes': '通往夏天的隧道，再见的出口',
  'the wind rises': '起风了',
  'the world god only knows': '只有神知道的世界',
  'toradora': '龙与虎',
  'wandering witch the journey of elaina': '魔女之旅',
  'weakest beast': '无法成为野兽的我们',
  'weathering with you': '天气之子',
  'when marnie was there': '回忆中的玛妮',
  'whisper of the heart': '侧耳倾听',
  'witcher 3': '巫师3：狂猎',
  'wolf children': '狼的孩子雨和雪',
  'your lie in april': '四月是你的谎言',
  'your name': '你的名字'
};

const translatedTitles = new Set(Object.values(titles));

export function animeTitleCn(rawTitle) {
  const raw = rawTitle.trim();
  if (!/[a-z]/i.test(raw) || translatedTitles.has(raw)) return raw;
  const key = raw.toLowerCase().replaceAll('×', 'x').replace(/[^a-z0-9]+/g, ' ').trim();
  if (Object.hasOwn(titles, key)) return titles[key];
  return raw.replace(/_+/g, ' ').replace(/\b[a-z]/g, ch => ch.toUpperCase()).trim();
}

export function cleanAnimeLine(jp, furigana = '', cn = '') {
  function clean(text) {
    return text.trim().replace(/^\(\(([\s\S]*)\)\)$/u, '$1').replace(/^（（([\s\S]*)））$/u, '$1')
      .replace(/→/g, ' ').replace(/\s{2,}/gu, ' ').trim();
  }

  jp = clean(jp);
  furigana = clean(furigana);
  cn = clean(cn);
  const inline = /(\p{sc=Han}(?:\[[^\]]+\])?)[(（][ぁ-ゖァ-ヶー]+[)）]/gu;
  const line = jp.replace(inline, '$1');
  const annotated = furigana.replace(inline, '$1');
  const base = annotated.replace(/\[[^\]]*\]|\s/gu, '');
  if (annotated && base !== line.replace(/\s/gu, '')) return { jp, furigana, cn };
  return { jp: line, furigana: annotated, cn };
}

function cleanMedia(media) {
  const { jp, furigana, cn, source } = media;
  const line = cleanAnimeLine(jp || '', furigana || '', cn || '');
  return { ...media, ...line, source: animeTitleCn(source || '') };
}

const cacheKey = 'jp_media_cache_v1';
const pending = new Map();
const queue = [];
let active = 0;
const seeds = fetch(new URL('../data/anime-seeds.json', import.meta.url))
  .then(reply => reply.ok ? reply.json() : {})
  .then(data => Object.fromEntries(Object.entries(data).map(([key, list]) => [key, list.map(cleanMedia)])))
  .catch(() => ({}));

function readCache() {
  try {
    const rows = JSON.parse(globalThis.localStorage.getItem(cacheKey)) || [];
    return new Map(rows.slice(-300).map(([key, list]) => [key, list.map(cleanMedia)]));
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
      const en = typeof row.translation === 'string' ? row.translation.trim() : '';
      const furigana = row.sentence_with_furigana || '';
      list.push(cleanMedia({
        imageUrl: row.image,
        audioUrl: row.sound,
        jp: row.sentence,
        furigana,
        source: row.title,
        en
      }));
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
