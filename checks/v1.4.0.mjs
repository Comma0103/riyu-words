import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { setImmediate as flush, setTimeout as wait } from 'node:timers/promises';
import {
  humanWordAudioUrl, listJapaneseVoices, loadSpeechPrefs, pickJapaneseVoice, saveSpeechPrefs, speak
} from '../src/audio.js';
import { parseBracketFurigana, segmentFurigana } from '../src/furigana.js';
import { loadSave, saveKey } from '../src/store.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const memory = new Map();
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value)
};
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
const defaults = { humanWordAudio: true, audioSource: 'auto', voiceName: '' };
const prefsKey = 'jp_speech_prefs_v1';
assert.deepEqual(loadSpeechPrefs(storage), defaults);
memory.set(prefsKey, '{');
assert.deepEqual(loadSpeechPrefs(storage), defaults);
saveSpeechPrefs(defaults, storage);

const bridge = { kanji: '橋', kana: 'はし' };
const fail = { kanji: '失敗する', kana: 'しっぱいする', pos: '动3' };
const eco = { kanji: 'エコ', kana: 'えこ' };
const base = 'https://assets.languagepod101.com/dictionary/japanese/audiomp3.php?';
for (const [word, kanji, kana] of [
  [bridge, '橋', 'はし'], [fail, '失敗', 'しっぱい'], [eco, 'エコ', 'エコ'],
  [{ kanji: '　～本 ', kana: '〜ほん' }, '本', 'ほん'], [{ kanji: 'ｴｺ', kana: 'えこ' }, 'エコ', 'エコ'],
  [{ ...fail, pos: '名' }, '失敗する', 'しっぱいする'], [{ ...fail, kana: 'しっぱい' }, '失敗する', 'しっぱい']
]) {
  const expected = base + 'kanji=' + encodeURIComponent(kanji) + '&kana=' + encodeURIComponent(kana);
  assert.equal(humanWordAudioUrl(word), expected);
}
for (const bad of ['', 'あ', 'イ', '東京。', '語/学', 'あ い', '三　時', 'abc', '～']) {
  assert.equal(humanWordAudioUrl({ kanji: bad, kana: 'あい' }), '');
}
assert.equal(humanWordAudioUrl({ ...bridge, kana: 'は し' }), '');

const voice = (name, lang = 'ja-JP') => ({ name, lang });
const ranked = ['Online Natural', 'Siri Enhanced', 'Google 日本語', 'Kyoko', '標準'].map(name => voice(name));
const ignored = [voice('Eddy'), voice('Flo'), voice('Neural', 'en-US')];
let voices = ignored.concat([...ranked].reverse());
for (const expected of ranked) {
  assert.equal(pickJapaneseVoice(voices, 'Eddy'), expected);
  voices = voices.filter(v => v !== expected);
}
assert.equal(pickJapaneseVoice(ignored), undefined);
assert.equal(pickJapaneseVoice(ranked, '標準'), ranked.at(-1));
assert.deepEqual(listJapaneseVoices({}), []);
voices = ignored.concat(ranked);
const spoken = [];
globalThis.speechSynthesis = Object.assign(new EventTarget(), {
  getVoices: () => voices,
  speak: utterance => spoken.push(utterance),
  cancel() {}
});
globalThis.SpeechSynthesisUtterance = class {
  constructor(text) { this.text = text; }
};
let audio;
let requests = 0;
let plays = 0;
globalThis.Audio = class {
  constructor(url) {
    audio = this;
    this.src = url;
    requests++;
  }

  play() {
    plays++;
    this.onplaying();
    return Promise.resolve();
  }

  pause() {}

  removeAttribute() {}

  load() {}
};

const jpod = { ...defaults, audioSource: 'jpod101' };
saveSpeechPrefs(jpod);
const missing = speak('失敗する', { word: fail });
assert.equal(audio.preload, 'auto');
audio.duration = 5.6947;
audio.onloadedmetadata();
await missing;
assert.equal(audio.onloadedmetadata, null);
speak('失敗する', { word: fail });
assert.deepEqual([requests, plays, spoken.length], [1, 0, 2]);
assert.equal(spoken[0].voice, ranked[0]);

const hit = speak('はし', { word: bridge, rate: 0.75 });
assert.equal(plays, 0);
audio.duration = 0.85;
audio.onloadedmetadata();
await hit;
assert.deepEqual([plays, audio.playbackRate, spoken.length], [1, 0.75, 2]);
await speak('原声', { word: fail, audioUrl: 'sample.mp3' });
assert.deepEqual([audio.src, plays, spoken.length], ['sample.mp3', 2, 2]);

mock.timers.enable({ apis: ['setTimeout'] });
try {
  const slow = speak('エコ', { word: eco });
  const loading = audio;
  mock.timers.tick(2499);
  assert.equal(spoken.length, 2);
  mock.timers.tick(1);
  await slow;
  assert.equal(audio.src, humanWordAudioUrl(eco));
  assert.equal(typeof audio.onloadedmetadata, 'function');
  const retry = speak('エコ', { word: eco });
  assert.equal(audio, loading);
  audio.onerror();
  await retry;
  assert.deepEqual(spoken.slice(-2).map(u => u.text), ['エコ', 'エコ']);
} finally {
  mock.timers.reset();
}
const before = requests;
saveSpeechPrefs({ ...defaults, humanWordAudio: false });
speak('はし', { word: bridge });
saveSpeechPrefs(jpod);
speak('あ', { word: { kanji: 'あ', kana: 'あ' } });
speak('例句');
Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
speak('はし', { word: bridge });
delete navigator.onLine;
assert.equal(requests, before);

const interrupted = speak('花', { word: { kanji: '花', kana: 'はな' } });
const stale = audio.onloadedmetadata;
speak('下一句');
await interrupted;
audio.duration = 0.85;
stale();
assert.equal(plays, 2);
assert.equal(spoken.at(-1).text, '下一句');
for (const [kanji, kana, duration] of [['駅', 'えき', NaN], ['本', 'ほん', 4.51]]) {
  const invalid = speak(kana, { word: { kanji, kana } });
  audio.duration = duration;
  audio.onloadedmetadata();
  await invalid;
  assert.equal(plays, 2);
  assert.equal(spoken.at(-1).text, kana);
}
console.log('5 档音色和指定音色通过，5.6947 秒缺词请求 1 次、播放 0 次，0.85 秒录音播放 1 次，超时 2500 毫秒回退');

const examples = [
  ['毎朝、六時に起きる。', 'まいあさ、ろくじにおきる。', 'まいあさ ろくじ お'],
  ['部長，気分が悪いので，早く帰らせてください。', 'ぶちょう，きぶんがわるいので，はやくかえらせてください。', 'ぶちょう きぶん わる はや かえ'],
  ['JR以外の民間企業が経営する鉄道会社', 'じぇーあーるいがいのみんかんきぎょうがけいえいするてつどうがいしゃ', 'いがい みんかんきぎょう けいえい てつどうがいしゃ'],
  ['２つ以上を組み合わせてできた言葉を混種語と呼ぶ', 'ふたついじょうをくみあわせてできたことばをこんしゅごとよぶ', 'いじょう く あ ことば こんしゅご よ'],
  ['IT産業', 'あいてぃーさんぎょう', 'さんぎょう'], ['２年先輩', 'にねんせんぱい', 'ねんせんぱい'],
  ['ＪＲ以外', 'JRいがい', 'いがい']
];
for (const [jp, kana, expected] of examples) {
  const parts = segmentFurigana(jp, kana);
  assert.equal(parts.map(p => p.text).join(''), jp);
  assert.deepEqual(parts.filter(p => p.rt).map(p => p.rt), expected.split(' '));
  assert.ok(parts.every(p => Boolean(p.rt) === /\p{sc=Han}/u.test(p.text)));
}
console.log(examples.length + ' 组振假名逐块读音与原文全部吻合');

const mediaKey = 'jp_media_cache_v1';
const seed = {
  jp: '((絆(きずな)→です))',
  furigana: '(( 絆[きずな](きずな)→です))',
  cn: '（（羁绊））',
  source: 'spirited_away',
  imageUrl: 'https://example.test/1',
  audioUrl: 'https://example.test/audio'
};
memory.set(mediaKey, JSON.stringify([['缓存', [seed]]]));

const translated = [];
globalThis.fetch = async url => {
  if (url.pathname.endsWith('/data/kana.json')) return Response.json(JSON.parse(read('data/kana.json')));
  if (url.pathname.endsWith('/data/anime-seeds.json')) return Response.json({ 种子: [seed] });
  if (url.hostname === 'api.mymemory.translated.net') {
    const jp = url.searchParams.get('q');
    translated.push(jp);
    return Response.json({ responseData: { translatedText: '中文' + jp } });
  }

  assert.equal(url.hostname, 'apiv2.immersionkit.com');
  const rows = Array.from({ length: 5 }, (_, i) => ({
    image: 'https://example.test/' + i,
    sound: seed.audioUrl,
    title: 'spirited_away',
    sentence: '((絆(きずな)→' + i + '))',
    sentence_with_furigana: '((絆[きずな](きずな)→' + i + '))'
  }));
  return Response.json({ examples: rows });
};

const { animeTitleCn, cleanAnimeLine, fetchAnimeList } = await import('../src/media.js');
const spec = read('docs/releases/v1.4.0.md').split('## 四、附表')[1].split('## 五、验收')[0];
const titles = [...spec.matchAll(/`([a-z0-9 ]+)`：([^｜\n]+)/g)];
assert.equal(titles.length, 97);
for (const [, title, cn] of titles) {
  const expected = cn.replace(/。$/, '');
  assert.equal(animeTitleCn(title.replaceAll(' ', '_')), expected);
  assert.equal(animeTitleCn(expected), expected);
}
assert.equal(animeTitleCn('Hunter × Hunter'), '全职猎人');
assert.equal(animeTitleCn('new game '), 'NEW GAME!');
assert.equal(animeTitleCn(' 番組 '), '番組');
assert.equal(animeTitleCn('some_new_anime'), 'Some New Anime');

const line = cleanAnimeLine(seed.jp, seed.furigana, seed.cn);
assert.deepEqual(line, { jp: '絆 です', furigana: '絆[きずな] です', cn: '羁绊' });
const parsed = parseBracketFurigana(line.furigana, line.jp);
assert.equal(parsed.map(p => p.text).join(''), line.jp);
assert.equal(parsed[0].rt, 'きずな');
assert.equal(cleanAnimeLine('(学生時代のクロワ ) シャリオ！').jp, '(学生時代のクロワ ) シャリオ！');
assert.equal(cleanAnimeLine('絆(きずな)', '別[べつ]').jp, '絆(きずな)');

for (const key of ['缓存', '种子', '勉強する']) {
  const [media] = await fetchAnimeList(key, { enableAnimeMedia: true });
  assert.equal(media.source, '千与千寻');
  assert.match(media.jp, /^絆 /);
  assert.match(media.furigana, /^絆\[きずな\] /);
}
console.log('97 部片名逐一核对通过，缓存、种子和在线结果均已清理，保留说话人和方括号注音');

// 页面入口用真实的事件处理函数，只补齐 Node 没有的控件。
class Control extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.children = [];
    this.fields = new Map();
    this.textContent = '';
    this.dataset = {};
    this.style = {};
    this.classList = { toggle() {} };
    this.isConnected = true;
    this.value = '0';
  }

  append(...items) {
    for (const item of items) {
      if (item instanceof Control) item.parentNode = this;
      this.children.push(item);
    }
  }

  replaceChildren(...items) {
    this.children = [];
    this.append(...items);
    if (this.tag === 'select') this.value = items[0]?.value;
  }

  after(item) {
    const siblings = this.parentNode.children;
    siblings.splice(siblings.indexOf(this) + 1, 0, item);
    item.parentNode = this.parentNode;
  }

  setAttribute(name, value) { this[name] = value; }

  add(option) {
    this.append(option);
    if (option.selected) this.value = option.value;
  }

  querySelector(key) {
    if (!this.fields.has(key)) this.fields.set(key, new Control(key));
    return this.fields.get(key);
  }

  querySelectorAll(key) {
    if (key !== 'select') return [];
    return [...this.fields].filter(([name]) => name.startsWith('select[')).map(([, field]) => field);
  }

  contains() { return false; }
}

const walk = node => [node, ...node.children.filter(n => n instanceof Control).flatMap(walk)];
const byClass = (node, name) => walk(node).find(n => n.className === name);
const byText = (node, text) => walk(node).find(n => n.textContent === text);
globalThis.document = {
  createElement: tag => new Control(tag),
  createDocumentFragment: () => new Control('fragment')
};
globalThis.Option = class {
  constructor(label, value, initial, selected) { Object.assign(this, { label, value, selected }); }
};
globalThis.Image = class {
  set src(url) { this.onload(); }
};

const { renderSettingsPage } = await import('../src/pages/settings.js');
const data = loadSave();
data.settings.speechRate = 0.75;
data.settings.enableAnimeMedia = false;
memory.set(saveKey, JSON.stringify(data));
const page = new Control('section');
const controller = new AbortController();
const { signal } = controller;
const deck = { id: data.settings.currentDeckId, title: '课本' };
renderSettingsPage(page, { ...data, decks: [deck], signal });
const card = byText(page, '朗读与音色（仅当前设备）').parentNode;
const select = byText(card, '例句与兜底朗读音色').children[0];
const human = walk(card).find(n => n.type === 'checkbox');
assert.ok(human.checked && !human.name && !select.name);
assert.deepEqual(select.children.map(o => o.value), ['', ...ranked.map(v => v.name)]);
human.checked = false;
card.onchange({ target: human });
select.value = 'Kyoko';
card.onchange({ target: select });
assert.deepEqual(JSON.parse(memory.get(prefsKey)), { ...jpod, humanWordAudio: false, voiceName: 'Kyoko' });
assert.equal(memory.get(saveKey), JSON.stringify(data));
voices = [...voices, voice('新音色')];
speechSynthesis.dispatchEvent(new Event('voiceschanged'));
assert.equal(select.value, 'Kyoko');
assert.equal(select.children.at(-1).value, '新音色');
byText(card, '试听').onclick();
const preview = spoken.at(-1);
assert.deepEqual([preview.text, preview.rate, preview.voice.name], ['卒業式の時間が決まりましたか。', 0.75, 'Kyoko']);
console.log('本机开关和音色独立保存，音色列表更新保留选择，试听语速 0.75，学习存档未变');

const { renderWordCard, ojadLink } = await import('../src/visual.js');
const word = {
  id: 'a',
  deckId: deck.id,
  kanji: '勉強する',
  kana: 'べんきょうする',
  meaningCn: '学习',
  pos: '动3',
  pitch: '⓪',
  originHint: '词源',
  examples: [{ jp: '勉強する。', cn: '学习。', grammarIds: [] }]
};
const sounds = [];
const record = (text, options) => { sounds.push({ text, ...options }); };
const ojad = 'https://www.gavo.t.u-tokyo.ac.jp/ojad/chi/search/index/word:';
const root = new Control('article');
renderWordCard(root, word, { enableAnimeMedia: true }, record);
const [head, meta, origin, visual] = root.children;
assert.equal(head.className, 'word-head');
assert.deepEqual(head.children.map(n => n.tag), ['h2', 'h3']);
assert.equal(byClass(head, 'word-meaning').textContent, '学习');
byText(head, '🔊').onclick();
assert.equal(sounds.at(-1).word, word);
assert.equal(origin.textContent, '词源');
const link = meta.children.at(-1);
assert.equal(link.href, ojad + encodeURIComponent('勉強する'));
assert.equal(ojadLink({ kanji: ' 〜本 ' }, 'OJAD 声调').href, ojad + encodeURIComponent('本'));
assert.equal(link.target, '_blank');
const bottom = byClass(root, 'dict-links').children.filter(n => n.tag === 'a');
assert.equal(bottom.length, 3);
assert.ok([link, ...bottom].every(n => n.rel === 'noopener noreferrer'));

await flush();
assert.ok(byText(visual, '千与千寻'));
const more = byText(root, '更多例句与出处').parentNode;
const subtitles = () => walk(more).filter(n => n.className === 'translation').map(n => n.textContent);
assert.equal(subtitles()[0], '中文絆 0');
assert.equal(translated.length, 1);
byText(root, '换张动漫图').onclick();
await flush();
assert.equal(byClass(root, 'translation').textContent, '中文絆 1');
assert.equal(subtitles()[1], '中文絆 1');
assert.equal(translated.length, 2);
more.open = true;
more.ontoggle();
await flush();
assert.deepEqual(subtitles(), Array.from({ length: 5 }, (_, i) => '中文絆 ' + i));
assert.equal(translated.length, 5);
console.log('卡头、词源、配图与 OJAD 位置正确，原 3 枚辞书链接保留；首图、换图、展开后累计翻译 1 / 2 / 5 条');

const grammar = JSON.parse(read('data/grammar.json'));
const { renderGrammarPage } = await import('../src/pages/grammar.js');
renderGrammarPage(page, { grammar, decks: [deck], loadSandbox: async () => [word] });
byText(page, '动词活用沙盘').onclick();
await flush();
const lookup = walk(page).find(n => n.type === 'search');
lookup.value = '勉強しました';
lookup.oninput();
assert.equal(byText(page, '在 OJAD 查变形声调').href, link.href);

const { renderKanaPage } = await import('../src/pages/kana.js');
const practice = page.querySelector('.kana-practice');
const size = practice.querySelector('select[name="粒度"]');
size.value = '单假名';
practice.querySelector('select[name="范围"]').value = '全部';
practice.querySelector('select[name="题型"]').value = '假名写罗马音';
practice.querySelector('select[name="字形"]').value = '平假名';
const school = { ...word, id: 'b', kanji: '学校', kana: 'がっこう', meaningCn: '学校', pos: '名' };
await renderKanaPage(page, { ...data, speak: record, loadWords: async () => [school], signal });
practice.querySelector('.sound').onclick();
assert.equal(sounds.at(-1).word, undefined);
size.value = '真词';
await size.onchange();
practice.querySelector('.sound').onclick();
assert.equal(sounds.at(-1).text, 'がっこう');
assert.equal(sounds.at(-1).word, school);

const { renderDictPage } = await import('../src/pages/dict.js');
const eat = { ...word, id: 'c', kanji: '食べる', kana: 'たべる', meaningCn: '吃', pos: '动2' };
const pc = { ...school, id: 'd', kanji: 'パソコン', kana: 'ぱそこん', meaningCn: '电脑' };
renderDictPage(page, { grammar, decks: [deck], loadAll: async () => [school, eat, pc], signal, speak: record });
const input = byClass(page, 'dict-search');
for (const [query, expected, direct] of [
  ['电脑', pc, false], ['学校', school, false], ['食べて', eat, true], ['がっこう', school, true]
]) {
  input.value = query;
  input.oninput();
  await wait(180);
  assert.equal(byClass(page, 'word-meaning').textContent, expected.meaningCn);
  const buttons = walk(page).filter(n => n.tag === 'button' && n.textContent.includes('动漫原声'));
  assert.deepEqual(buttons.map(b => b.textContent), direct ? ['按原输入『' + query + '』另搜动漫原声'] : []);
}
controller.abort();
console.log('沙盘反查保留する，五十音真词传入学校和原词对象，4 组查词按钮显示正确');
console.log('v1.4.0 自检全部通过');
