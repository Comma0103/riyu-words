import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { segmentFurigana, parseBracketFurigana, sentenceParts } from '../src/furigana.js';
import { conjugateVerb, derivedFrom, formNames, lookupVerbByForm } from '../src/conjugator.js';
import { verbGrid } from '../src/pages/grammar.js';
import { speak } from '../src/audio.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const json = file => JSON.parse(readFileSync(join(root, file)));
const files = readdirSync(root, { recursive: true }).filter(file =>
  !file.startsWith('.git/') && /\.(html|css|m?js|py)$/.test(file));
let longest = 0;
for (const file of files) {
  const lines = readFileSync(join(root, file), 'utf8').trimEnd().split(/\r?\n/);
  const limit = lineLimit(file);
  assert.ok(lines.length <= limit && lines.every(line => [...line].length <= MAX_LINE_WIDTH), file);
  longest = Math.max(longest, lines.length);
}
assert.deepEqual(json('package.json'), { private: true, type: 'module' });
console.log(files.length + ' 个代码文件，最长 ' + longest + ' 行，行宽与零依赖检查通过');

let total = 0;
let examples = 0;
for (const deck of json('data/manifest.json')) {
  for (const word of json(deck.file)) {
    total++;
    for (const ex of word.examples) {
      const parts = segmentFurigana(ex.jp, ex.kana);
      assert.equal(parts.map(p => p.text).join(''), ex.jp);
      assert.ok(parts.every(p => /^[ぁ-ゖー]*$/u.test(p.rt)));
      assert.ok(segmentFurigana(ex.jp, ex.kana, [word]).every(p => /^[ぁ-ゖー]*$/u.test(p.rt)));
      examples++;
    }
  }
}

const annotated = parts => parts.filter(p => p.rt).map(p => [p.text, p.rt]);

function check(jp, kana, pairs, hints) {
  assert.deepEqual(annotated(segmentFurigana(jp, kana, hints)), pairs);
}

check('隣の部屋に留学生が住んでいます。', 'となりのへやにりゅうがくせいがすんでいます', [
  ['隣', 'となり'], ['部屋', 'へや'], ['留学生', 'りゅうがくせい'], ['住', 'す']
]);
check('この店は学生に人気です。', 'このみせはがくせいににんきです。', [
  ['店', 'みせ'], ['学生', 'がくせい'], ['人気', 'にんき']
]);
check('兄に会う', 'あに に あう', [['兄', 'あに'], ['会', 'あ']]);
check('兄に会う日', 'あににあうひ', [['日', 'ひ']]);
check('兄に会う日', 'あににあうひ', [['兄', 'あに'], ['会', 'あ'], ['日', 'ひ']], [{ kanji: '会う', kana: 'あう' }]);
check('東京でバスに乗る。', 'とうきょうで ばすに のる', [['東京', 'とうきょう'], ['乗', 'の']]);

const word = { kanji: '学生', kana: 'がくせい' };
const ex = { jp: '昨日、学生が来た。', kana: 'きのうがくせいがきた' };
const cloze = sentenceParts(ex, word, true);
assert.equal(cloze.flatMap(p => p.spans).map(p => p.text).join(''), '昨日、［　？　］が来た。');
assert.deepEqual(cloze.map(p => p.rt).filter(Boolean), ['きのう', 'き']);

const compound = sentenceParts({ jp: '留学生です', kana: 'りゅうがくせいです' }, word, true);
assert.equal(compound[0].rt, 'りゅう');

const bracket = parseBracketFurigana('研究熱心[けんきゅうねっしん]な 留学生[りゅうがくせい]', '研究熱心な留学生');
assert.deepEqual(annotated(bracket), [['研究熱心', 'けんきゅうねっしん'], ['留学生', 'りゅうがくせい']]);
assert.equal(bracket.map(p => p.text).join(''), '研究熱心な留学生');
console.log(total + ' 词、' + examples + ' 条例句全部还原原文，空格、局部平局、读音提示、填空与方括号均通过');

const known = json('data/grammar.json').sandbox.presets;
const verbs = [['泳ぐ', 'およぐ'], ['遊ぶ', 'あそぶ'], ['読む', 'よむ'], ['死ぬ', 'しぬ'],
  ['立つ', 'たつ'], ['話す', 'はなす']].map(([kanji, kana]) => ({ kanji, kana, pos: '动1' }));
let lookups = 0;
for (const v of [...verbs, ...known]) {
  for (const spelling of [v.kanji, v.kana]) {
    const forms = conjugateVerb(spelling, v.kana, v.pos);
    for (const [key, query] of Object.entries(forms)) {
      const hit = lookupVerbByForm(query, [v]).find(w => w.kanji === v.kanji);
      assert.ok(hit?.matchedForms.includes(formNames[key]), query);
      assert.equal(hit.kana, v.kana);
      lookups++;
    }
  }
}

for (const [query, verb, form] of [
  ['書きました', '書く', 'ました'], ['食べませんでした', '食べる', 'ませんでした'], ['食べません', '食べる', 'ません'],
  ['行かなかった', '行く', 'なかった'], ['買いたい', '買う', 'たい']
]) {
  const [hit] = lookupVerbByForm(query, known);
  assert.equal(hit.kanji, verb);
  assert.deepEqual(hit.matchedForms, [form]);
  const grid = verbGrid(hit, hit.matchedForms);
  const title = formNames[derivedFrom[form]];
  assert.ok(grid.primary.includes('<dt>' + title + '</dt><dd lang="ja" class="matched-form">'));
}

for (const [query, name, form] of [['戦わせる', '戦う', '使役形'], ['守られる', '守る', '受身形'],
  ['諦めない', '諦める', 'ない形']]) {
  const [hit] = lookupVerbByForm(query);
  assert.equal(hit.kanji, name);
  assert.equal(hit.kana, '');
  assert.ok(hit.matchedForms.includes(form));
}

const [kuru] = lookupVerbByForm('こられる');
assert.deepEqual(new Set(kuru.matchedForms), new Set(['可能形', '受身形']));
assert.equal(verbGrid(kuru, kuru.matchedForms).expand, true);
console.log(lookups + ' 次已知词活用反查、5 种延伸形高亮及 3 个课外动词反查通过');

let audio;
const spoken = [];
globalThis.Audio = class {
  constructor(url) {
    this.src = url;
    audio = this;
  }

  play() { return Promise.resolve(); }
  pause() { this.paused = true; }
  removeAttribute() { this.src = ''; }
  load() {}
};

globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
globalThis.speechSynthesis = { cancel() {}, speak(utterance) { spoken.push(utterance); } };

const start = performance.now();
await speak('台詞', { audioUrl: 'sample.mp3', rate: 0.9 });
const elapsed = Math.round(performance.now() - start);
assert.ok(elapsed >= 2450 && elapsed < 4000 && audio.paused && !audio.src);
assert.deepEqual(spoken.map(v => [v.text, v.lang, v.rate]), [['台詞', 'ja-JP', 0.9]]);

const ready = speak('再生', { audioUrl: 'next.mp3' });
audio.onplaying();
await ready;
assert.equal(spoken.length, 1);

const failed = speak('原声出错', { audioUrl: 'error.mp3' });
audio.onerror();
await failed;
globalThis.Audio.prototype.play = () => Promise.reject(new Error('音频加载失败'));
await speak('播放被拒', { audioUrl: 'reject.mp3' });
assert.deepEqual(spoken.slice(1).map(v => v.text), ['原声出错', '播放被拒']);
console.log('原声挂起 ' + elapsed + 'ms 后断开，系统日语朗读 1 次，正常播放时不重复朗读');

const seeds = json('data/anime-seeds.json');
const first = { ...seeds.学生[0], cn: '', furigana: '' };
const storage = new Map([['jp_media_cache_v1', JSON.stringify([['学生', [first]]])]]);
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: key => storage.get(key),
    setItem: (key, data) => storage.set(key, data)
  }
});

const order = [];
const gates = [];
let active = 0;
let peak = 0;
let seedReads = 0;

globalThis.fetch = async url => {
  if (url.pathname.endsWith('/data/anime-seeds.json')) {
    seedReads++;
    return { ok: true, json: () => seeds };
  }
  assert.equal(url.hostname, 'apiv2.immersionkit.com');
  order.push(url.searchParams.get('q'));
  active++;
  peak = Math.max(peak, active);
  await new Promise(resolve => gates.push(resolve));
  active--;
  const row = {
    image: 'https://example.test/i',
    sound: 'https://example.test/a',
    sentence: '学生だ',
    sentence_with_furigana: '学生[がくせい]だ',
    title: '番組'
  };
  return { ok: true, json: () => ({ examples: [row] }) };
};

// 语法页也引用了配图模块，装好模拟接口后重新载入，才能验证首次读取种子。
const { fetchAnimeList, prefetchMedia } = await import('../src/media.js?reopen');
const settings = { enableAnimeMedia: true };
for (const name of Object.keys(seeds)) {
  const [media] = await fetchAnimeList(name, settings);
  assert.ok(media.imageUrl && media.furigana && media.cn, name);
}

const persisted = new Map(JSON.parse(storage.get('jp_media_cache_v1')));
assert.equal(persisted.get('学生')[0].furigana, seeds.学生[0].furigana);
assert.equal(persisted.get('学生')[0].cn, seeds.学生[0].cn);
assert.equal(seedReads, 1);
assert.equal(order.length, 0);

const jobs = Array.from({ length: 10 }, (_, i) => ({ kanji: '预取' + i }));
const batch = prefetchMedia(jobs, settings);
await wait(0);
assert.deepEqual(order, jobs.slice(0, 3).map(w => w.kanji));

const priority = fetchAnimeList('预取8', settings);
gates.shift()();
await wait(0);
assert.equal(order[3], '预取8');
while (gates.length) {
  gates.splice(0).forEach(resolve => resolve());
  await wait(0);
}
await batch;
assert.equal((await priority)[0].furigana, '学生[がくせい]だ');
assert.equal(order.length, 10);
assert.equal(peak, 3);
console.log(Object.keys(seeds).length + ' 个种子词零外网请求，旧缓存已补齐；10 词峰值 3 路，当前词优先');
console.log('阶段 7 自检全部通过');
