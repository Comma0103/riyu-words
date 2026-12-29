import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import {
  humanWordAudioUrl, loadSpeechPrefs, prefetchWordAudio, saveSpeechPrefs, speak, spokenWord, youdaoWordAudioUrl
} from '../src/audio.js';
import { renderDictPage } from '../src/pages/dict.js';
import { renderSetsView } from '../src/setsView.js';
import { loadSave, saveKey } from '../src/store.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const json = file => JSON.parse(read(file));
const html = read('index.html');
const hosts = ['assets.languagepod101.com', 'cdn.innovativelanguage.com', 'dict.youdao.com'];
const links = [...html.matchAll(/<link rel="preconnect" href="https:\/\/([^"]+)">/g)];
assert.deepEqual(links.map(match => match[1]), hosts);
assert.ok(links.every(match => match.index < html.indexOf('<link rel="stylesheet" href="./style.css">')));
assert.equal(html.match(/data-page=/g).length, 7);
assert.deepEqual(json('package.json'), { private: true, type: 'module' });
assert.doesNotMatch(read('style.css'), /;[ \t]*[\w-]+[ \t]*:/);
for (const file of readdirSync(root, { recursive: true })) {
  if (file.startsWith('.git/') || !/\.(html|css|m?js|py)$/.test(file)) continue;
  const lines = read(file).trimEnd().split(/\r?\n/);
  assert.ok(lines.length <= lineLimit(file), file);
  assert.ok(lines.every(line => [...line].length <= MAX_LINE_WIDTH), file);
}

const memory = new Map();
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value)
};
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
const data = loadSave();
assert.equal(data.version, 1);
assert.equal(Object.keys(data.settings).length, 12);
data.settings.enableAnimeMedia = false;
const archive = JSON.stringify(data);
storage.setItem(saveKey, archive);
const prefs = { humanWordAudio: true, audioSource: 'auto', voiceName: '' };
assert.deepEqual(loadSpeechPrefs(), prefs);
for (const source of ['youdao', 'jpod101', 'auto', 'invalid', undefined]) {
  storage.setItem('jp_speech_prefs_v1', JSON.stringify({ audioSource: source }));
  const expected = ['youdao', 'jpod101'].includes(source) ? source : 'auto';
  assert.deepEqual(loadSpeechPrefs(), { ...prefs, audioSource: expected });
}

const makeWord = (kanji, kana) => ({ kanji, kana });
const cases = [
  ['道', 'みち'], ['下', 'した'], ['前', 'まえ'], ['家', 'いえ'], ['外', 'そと'], ['間', 'あいだ'],
  ['方', 'かた'], ['何', 'なに'], ['明日', 'あした'], ['一日', 'ついたち'], ['上手', 'じょうず'],
  ['目', 'め'], ['エコ', 'えこ', 'エコ'], ['コーヒー', 'こーひー', 'コーヒー'], ['経験', 'けいけん']
];
for (const [kanji, kana, expected = kana] of cases) {
  const word = makeWord(kanji, kana);
  assert.equal(spokenWord(word), expected);
  assert.equal(youdaoWordAudioUrl(word), 'https://dict.youdao.com/dictvoice?audio='
    + encodeURIComponent(expected) + '&le=jap');
  const url = new URL(humanWordAudioUrl(word));
  assert.deepEqual(Object.fromEntries(url.searchParams), { kanji, kana: expected });
}
const road = makeWord('道', 'みち');
const trimmed = makeWord(' 〜道～　', '　～みち〜 ');
assert.equal(youdaoWordAudioUrl(trimmed), youdaoWordAudioUrl(road));
assert.equal(spokenWord(trimmed), 'みち');
assert.equal(spokenWord({ kanji: ' 〜道 ' }), '道');
assert.equal(new URL(youdaoWordAudioUrl({ kanji: '本' })).searchParams.get('audio'), '本');
const invalid = ['', null, '〜 ', 'a', 'ほ ん', 'ほ　ん', 'ほ☆ん', 'ほ〜ん', 'ほ。ん', 'ほ/ん'];
for (const value of invalid) {
  assert.equal(youdaoWordAudioUrl(makeWord(value, 'ほん')), '');
  assert.equal(youdaoWordAudioUrl(makeWord('本', value)), '');
  assert.equal(youdaoWordAudioUrl(makeWord('エコ', value)), '');
}
assert.equal(youdaoWordAudioUrl(makeWord('あ', 'あ')), '');
assert.equal(youdaoWordAudioUrl(makeWord('本', '本')), '');
console.log('3 条预连接、7 个导航、主存档版本 1 和 12 项设置通过，' + cases.length + ' 组发音与非法输入通过');

const spoken = [];
const players = [];
globalThis.speechSynthesis = { cancel() {}, speak: line => spoken.push(line) };
globalThis.SpeechSynthesisUtterance = class {
  constructor(text) { this.text = text; }
};
globalThis.Audio = class {
  constructor(src) {
    this.src = src;
    this.plays = 0;
    this.paused = true;
    players.push(this);
  }

  metadata(duration = .8) {
    this.duration = duration;
    this.onloadedmetadata();
  }

  play() {
    this.plays++;
    this.paused = false;
    this.onplaying();
    return Promise.resolve();
  }

  pause() { this.paused = true; }

  removeAttribute(name) { this[name] = ''; }

  load() { this.released = true; }
};

const last = () => players.at(-1);
const say = word => speak(spokenWord(word), { word, rate: .75 });
const jpod = word => assert.equal(last().src, humanWordAudioUrl(word));
const youdao = word => assert.equal(last().src, youdaoWordAudioUrl(word));
const playCount = () => players.reduce((sum, player) => sum + player.plays, 0);
const tick = ms => mock.timers.tick(ms);
mock.timers.enable({ apis: ['setTimeout'] });

try {
  const home = makeWord('家', 'いえ');
  prefetchWordAudio([home, home]);
  assert.equal(players.length, 1);
  jpod(home);
  const hit = last();
  hit.metadata();
  hit.currentTime = .5;
  const now = say(home);
  assert.deepEqual([players.length, hit.plays, hit.currentTime, hit.playbackRate], [1, 1, 0, .75]);
  await now;
  tick(3000);
  assert.equal(spoken.length, 0);

  // 连续两个缺词不能让下一词跳过真人音。
  for (const word of [makeWord('前', 'まえ'), makeWord('間', 'あいだ')]) {
    const pending = say(word);
    jpod(word);
    const missing = last();
    missing.metadata(5.6947);
    assert.ok(missing.released && !missing.plays);
    youdao(word);
    last().metadata();
    await pending;
    const count = players.length;
    await say(word);
    assert.deepEqual([players.length, last().plays], [count, 2]);
  }

  const slow = makeWord('外', 'そと');
  const first = say(slow);
  jpod(slow);
  const background = last();
  tick(1799);
  assert.equal(last(), background);
  tick(1);
  youdao(slow);
  const second = last();
  assert.ok(background.src && !background.released);
  second.metadata();
  await first;
  assert.equal(second.plays, 1);
  background.metadata();
  assert.equal(background.plays, 0);
  await say(slow);
  assert.ok(second.paused && !background.paused && background.plays === 1);
  assert.equal(spoken.length, 0);
  console.log('真人音就绪后立即播放，连续两次 5.6947 秒缺词未熔断，1800ms 超时保留下载，复听切回真人音');

  // 后台就绪已把上一次超时清零，接下来第二次网络失败后才跳过真人音。
  for (const word of [makeWord('下', 'した'), makeWord('方', 'かた')]) {
    const pending = say(word);
    jpod(word);
    last().onerror();
    youdao(word);
    last().metadata();
    await pending;
  }
  const bypass = makeWord('何', 'なに');
  const start = players.length;
  const fast = say(bypass);
  youdao(bypass);
  last().metadata();
  await fast;
  const warm = makeWord('目', 'め');
  prefetchWordAudio([warm]);
  youdao(warm);
  assert.equal(players.length, start + 2);
  saveSpeechPrefs(prefs);
  prefetchWordAudio([warm]);
  jpod(warm);
  last().metadata();

  const stalled = [];
  for (const word of [makeWord('上手', 'じょうず'), makeWord('明日', 'あした')]) {
    const pending = say(word);
    jpod(word);
    stalled.push(last());
    tick(1800);
    youdao(word);
    tick(1499);
    assert.equal(spoken.length, stalled.length - 1);
    tick(1);
    await pending;
    assert.deepEqual([spoken.at(-1).text, spoken.at(-1).lang, spoken.at(-1).rate], [word.kana, 'ja-JP', .75]);
    assert.ok(last().src && !last().released);
  }
  const resumed = makeWord('雨', 'あめ');
  prefetchWordAudio([resumed]);
  youdao(resumed);
  stalled[0].metadata();
  prefetchWordAudio([resumed]);
  jpod(resumed);
  last().metadata();
  console.log('连续 2 次网络报错、连续 2 次超时均跳过真人音，保存偏好或后台就绪均恢复，有道 1500ms 边界通过');

  const offline = makeWord('駅', 'えき');
  const amount = players.length;
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  prefetchWordAudio([offline]);
  await say(offline);
  assert.equal(spoken.at(-1).text, offline.kana);
  assert.equal(players.length, amount);
  delete navigator.onLine;

  const failed = say(offline);
  jpod(offline);
  last().onerror();
  youdao(offline);
  last().onerror();
  await failed;
  assert.equal(spoken.at(-1).text, 'えき');
  assert.equal(spoken.length, 4);
  saveSpeechPrefs(prefs);

  // 在两层等待期间分别切词。旧词即使晚到、出错或超时也不能再播。
  const count = playCount();
  const late = say(makeWord('猫', 'ねこ'));
  const old = last();
  await speak('次の文です。');
  await late;
  const afterSwitch = players.length;
  old.metadata(5.6947);
  tick(4000);
  assert.equal(players.length, afterSwitch);
  assert.equal(spoken.length, 5);

  const pending = say(makeWord('犬', 'いぬ'));
  const dog = last();
  tick(1800);
  const delayed = last();
  await say(home);
  await pending;
  dog.metadata();
  delayed.onerror();
  tick(4000);
  assert.equal(playCount(), count + 1);
  assert.equal(spoken.length, 5);
  assert.ok(!hit.paused);

  // 同一缓存条目重播，旧播放请求晚到的拒绝也不能触发下一层。
  let reject;
  hit.play = () => new Promise((resolve, fail) => { reject = fail; });
  const prior = say(home);
  delete hit.play;
  await say(home);
  const earlier = players.length;
  reject(new Error('上次播放已取消'));
  await prior;
  assert.equal(players.length, earlier);
  assert.ok(!hit.paused);
  assert.equal(spoken.length, 5);
  console.log('离线、双失败按假名朗读，第一层和第二层切词、同词重播均无串播');

  const empty = makeWord('おととい', 'おととい');
  const error = makeWord('土', 'つち');
  for (const word of [empty, error]) {
    const before = players.length;
    prefetchWordAudio([word]);
    jpod(word);
    if (word === empty) last().metadata(5.6947);
    else last().onerror();
    youdao(word);
    const backup = last();
    backup.metadata();
    assert.equal(backup.plays, 0);
    prefetchWordAudio([word]);
    await say(word);
    assert.equal(backup.plays, 1);
    assert.equal(players.length, before + 2);
  }
  const bare = { kanji: '名' };
  prefetchWordAudio([bare]);
  youdao(bare);

  const noun = makeWord('製造', 'せいぞう');
  const verb = { kanji: '製造する', kana: 'せいぞうする', pos: '动3' };
  const shared = players.length;
  prefetchWordAudio([noun, verb, noun]);
  assert.equal(players.length, shared + 1);
  jpod(verb);
  last().metadata(5.6947);
  const backups = players.slice(shared + 1);
  assert.deepEqual(backups.map(player => player.src), [noun, verb].map(youdaoWordAudioUrl));
  assert.ok(backups.every(player => !player.plays));

  const decline = makeWord('空', 'そら');
  prefetchWordAudio([decline]);
  jpod(decline);
  const blocked = last();
  blocked.metadata();
  blocked.play = () => Promise.reject(new Error('拒播'));
  const fallback = say(decline);
  await flush();
  youdao(decline);
  last().metadata();
  await fallback;
  delete blocked.play;
  await say(decline);
  assert.equal(blocked.plays, 1);
  console.log('预热未收录和网络报错均自动补有道，缺少真人音地址直连有道，拒播后可复听真人音');
} finally {
  mock.timers.reset();
}

// 通过页面入口检查实际发给词典的参数，避免只验证工具函数。
class Control extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.isConnected = true;
  }

  append(...children) { this.children.push(...children); }

  replaceChildren(...children) { this.children = children; }

  setAttribute(key, value) { this[key] = value; }

  removeAttribute(key) { delete this[key]; }
}

const walk = node => [node, ...node.children.filter(child => child instanceof Control).flatMap(walk)];
const page = new Control('section');
const find = name => walk(page).find(node => node.className === name);
globalThis.document = Object.assign(new EventTarget(), {
  createElement: tag => new Control(tag),
  createDocumentFragment: () => new Control('fragment')
});

const [deck] = json('data/manifest.json');
const words = json(deck.file);
const signal = new AbortController().signal;
const before = players.length;
renderDictPage(page, {
  decks: [deck],
  grammar: json('data/grammar.json'),
  loadAll: async () => words,
  speak,
  signal
});

const input = find('dict-search');
input.value = '道';
mock.timers.enable({ apis: ['setTimeout'] });
try {
  input.oninput();
  tick(150);
  await flush();
} finally {
  mock.timers.reset();
}

assert.ok(find('word-head'));
jpod(road);
assert.equal(players.length, before + 1);
last().metadata();
assert.equal(last().plays, 0);
walk(page).find(node => node['aria-label'] === '朗读单词').onclick();
assert.equal(last().plays, 1);
assert.equal(players.length, before + 1);

const sets = json('data/sets.json');
const readings = [
  ['一日', 'ついたち'], ['二十日', 'はつか'], ['四日', 'よっか'],
  ['三百', 'さんびゃく'], ['一分', 'いっぷん'], ['十', 'とお']
];
for (const [kanji, kana] of readings) {
  const matches = item => item.jp === kanji && item.kana === kana;
  const group = sets.find(set => set.items.some(matches));
  const item = group.items.find(matches);
  const heard = [];
  renderSetsView(page, {
    tabs: new Control('div'),
    categories: [group],
    kana: json('data/kana.json'),
    settings: data.settings,
    setsSave: {},
    speak: (text, options) => { heard.push([text, options.word]); },
    signal
  });
  find('magnet').onclick();
  const word = makeWord(kanji, kana);
  if (group.items.indexOf(item) < 12) assert.ok(players.some(player => player.src === humanWordAudioUrl(word)));
  walk(page).find(node => node['aria-label'] === '朗读' + kanji).onclick();
  assert.deepEqual(heard, [[kana, word]]);
}
assert.equal(storage.getItem(saveKey), archive);
console.log('查词「道」点击前预热 1 次，点击复用，6 个集合词条的原词形和假名均正确，主存档未改动');
console.log('v1.7.1 自检全部通过');
