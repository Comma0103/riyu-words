import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { loadSave, saveKey } from '../src/store.js';

const memory = new Map();
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value)
};
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });

// 先安装浏览器语音接口，再加载模块，模拟 Chrome 第一次查询还没有音色。
let queries = 0;
let voices = [];
const spoken = [];
globalThis.speechSynthesis = Object.assign(new EventTarget(), {
  getVoices() {
    queries++;
    return voices;
  },
  cancel() {},
  speak: line => spoken.push(line)
});
globalThis.SpeechSynthesisUtterance = class {
  constructor(text) { this.text = text; }
};

const {
  humanWordAudioUrl, loadSpeechPrefs, prefetchWordAudio, saveSpeechPrefs, speak, youdaoWordAudioUrl
} = await import('../src/audio.js');
assert.equal(queries, 1);
voices = [{ name: 'Kyoko', lang: 'ja-JP' }, { name: 'Online Natural', lang: 'ja-JP' }];
speechSynthesis.dispatchEvent(new Event('voiceschanged'));
assert.equal(queries, 2);
speak('今日はいい天気です。', { rate: 0.75 });
assert.equal(queries, 2);
assert.equal(spoken.at(-1).voice, voices[1]);
assert.equal(spoken.at(-1).rate, 0.75);

const defaults = { humanWordAudio: true, audioSource: 'auto', voiceName: '' };
const youdao = { ...defaults, audioSource: 'youdao' };
const jpod = { ...defaults, audioSource: 'jpod101' };
const key = 'jp_speech_prefs_v1';
assert.deepEqual(loadSpeechPrefs(), defaults);
for (const source of [undefined, 'unknown', 1, null]) {
  memory.set(key, JSON.stringify({ humanWordAudio: false, voiceName: 'Kyoko', audioSource: source }));
  assert.deepEqual(loadSpeechPrefs(), { ...defaults, humanWordAudio: false, voiceName: 'Kyoko' });
}
speak('例句');
assert.equal(spoken.at(-1).voice, voices[0]);
saveSpeechPrefs({ ...defaults, audioSource: 'unknown' });
assert.deepEqual(JSON.parse(memory.get(key)), defaults);

const valid = [
  ['学生', 'がくせい', 'がくせい'], ['橋', 'はし', 'はし'], ['箸', 'はし', 'はし'],
  ['経験する', 'けいけんする', 'けいけんする'], ['　～本 ', '　〜ほん ', 'ほん'], ['〜 朝 ～', undefined, '朝'],
  ['お先に失礼します', 'おさきにしつれいします', 'おさきにしつれいします'], ['ｴｺ', 'えこ', 'エコ']
];
for (const [kanji, kana, expected] of valid) {
  const url = 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(expected) + '&le=jap';
  assert.equal(youdaoWordAudioUrl({ kanji, kana }), url);
}
const invalid = ['', '〜　～', 'あ', 'イ', 'ｱ', 'あ い', '語　学', '読。', '東/京', '空★港', '語〜学', 'abc'];
for (const kanji of invalid) assert.equal(youdaoWordAudioUrl({ kanji }), '');
console.log('有道地址 ' + valid.length + ' 组通过、拒绝 ' + invalid.length + ' 组非法词形，旧偏好、音色预热与优选通过');

const requests = [];
class Player {
  constructor(src) {
    this.src = src;
    this.plays = 0;
    this.loads = 0;
    this.currentTime = 0;
    requests.push(this);
  }

  metadata(duration = 0.85) {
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

  removeAttribute(name) {
    assert.equal(name, 'src');
    this.src = '';
  }

  load() { this.loads++; }
}

const bridge = { kanji: '橋', kana: 'はし' };
const chopsticks = { kanji: '箸', kana: 'はし' };
const flower = { kanji: '花', kana: 'はな' };
const last = () => requests.at(-1);
const readWord = (word, rate = 1) => speak(word.kana, { word, rate });
prefetchWordAudio([bridge]);
globalThis.Audio = Player;
saveSpeechPrefs({ ...defaults, humanWordAudio: false });
prefetchWordAudio([bridge]);
readWord(bridge);
saveSpeechPrefs(youdao);
Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
prefetchWordAudio([bridge]);
readWord(bridge);
delete navigator.onLine;
prefetchWordAudio([{ kanji: 'あ' }, { ...bridge, audioUrl: 'line.mp3' }]);
speak('例句を読みます。');
assert.equal(requests.length, 0);

prefetchWordAudio([bridge, bridge, { kanji: '～橋', kana: '～はし' }, chopsticks]);
assert.equal(requests.length, 1);
assert.equal(requests[0].src, youdaoWordAudioUrl(chopsticks));
prefetchWordAudio([flower]);
assert.equal(requests.length, 2);
const [first, second] = requests;
assert.equal(first.preload, 'auto');
assert.equal(first.src, youdaoWordAudioUrl(bridge));
assert.equal(second.src, youdaoWordAudioUrl(flower));
first.metadata();
assert.equal(first.plays, 0);
first.currentTime = 0.7;
const start = readWord(bridge, 0.75);
assert.deepEqual([first.plays, first.currentTime, first.playbackRate], [1, 0, 0.75]);
await start;
first.onended();
assert.equal(first.src, youdaoWordAudioUrl(bridge));

const loading = readWord(flower);
prefetchWordAudio([flower]);
assert.equal(requests.length, 2);
assert.equal(second.plays, 0);
second.metadata();
await loading;
assert.equal(second.plays, 1);
await readWord(flower, 0.75);
assert.deepEqual([requests.length, second.plays, second.playbackRate], [2, 2, 0.75]);
console.log('关闭开关、无 Audio、离线和整句跳过词典音，重复预取与在途播放共用请求，就绪后同步从 0 播放');

mock.timers.enable({ apis: ['setTimeout'] });
try {
  const slow = { kanji: '雨', kana: 'あめ' };
  const before = spoken.length;
  const pending = readWord(slow);
  const audio = last();
  mock.timers.tick(1499);
  assert.equal(spoken.length, before);
  mock.timers.tick(1);
  await pending;
  assert.equal(spoken.length, before + 1);
  assert.equal(spoken.at(-1).text, slow.kana);
  assert.equal(audio.src, youdaoWordAudioUrl(slow));
  assert.equal(audio.loads, 0);
  audio.metadata();
  assert.equal(audio.plays, 0);
  await readWord(slow);
  assert.equal(last(), audio);
  assert.equal(audio.plays, 1);

  const explicit = speak('台词', { audioUrl: 'line.mp3', word: bridge });
  const line = last();
  mock.timers.tick(2500);
  await explicit;
  assert.equal(spoken.length, before + 1);
  line.onended();
  assert.ok(line.paused && !line.src && line.loads === 1);
  const normalPlay = Player.prototype.play;
  Player.prototype.play = () => Promise.resolve();
  const timeout = speak('另一句', { audioUrl: 'line.mp3' });
  Player.prototype.play = normalPlay;
  const delayed = last();
  assert.notEqual(delayed, line);
  mock.timers.tick(2499);
  assert.equal(spoken.length, before + 1);
  mock.timers.tick(1);
  await timeout;
  assert.equal(spoken.at(-1).text, '另一句');
  assert.ok(delayed.paused && !delayed.src && delayed.loads === 1);
} finally {
  mock.timers.reset();
}

const absent = { kanji: '未收录', kana: 'みしゅうろく' };
const error = readWord(absent);
const failed = last();
failed.onerror();
await error;
const previous = requests.length;
assert.ok(!failed.src && failed.paused);
prefetchWordAudio([absent]);
readWord(absent);
assert.equal(requests.length, previous);
assert.equal(spoken.at(-1).text, absent.kana);

const reject = new Error('浏览器拒绝播放');
for (const play of [() => Promise.reject(reject), () => { throw reject; }]) {
  first.play = play;
  const before = spoken.length;
  await readWord(bridge);
  assert.equal(spoken.length, before + 1);
  delete first.play;
  await readWord(bridge);
  assert.equal(spoken.length, before + 1);
  assert.equal(requests.length, previous);
}
assert.equal(first.plays, 3);

let rejectOld;
first.play = () => new Promise((resolve, reject) => { rejectOld = reject; });
const old = readWord(bridge);
const total = spoken.length;
delete first.play;
await readWord(bridge);
rejectOld(reject);
await old;
assert.equal(spoken.length, total);
assert.equal(first.paused, false);
assert.equal(first.plays, 4);
console.log('有道 1500ms 超时保留下载，显式原声 2500ms 超时释放，模拟 500、拒播重试和旧回调隔离通过');

saveSpeechPrefs(jpod);
prefetchWordAudio([bridge]);
const foreign = last();
assert.equal(foreign.src, humanWordAudioUrl(bridge));
foreign.metadata(5.6947);
const n = requests.length;
readWord(bridge);
assert.equal(requests.length, n);
assert.equal(foreign.plays, 0);
saveSpeechPrefs(youdao);
await readWord(bridge);
assert.equal(first.plays, 5);
first.onended();
assert.equal(requests.length, n);

const sample = Array.from({ length: 53 }, (_, i) => ({ kanji: '練習' + i }));
prefetchWordAudio(sample.slice(0, 50));
const pool = requests.slice(-50);
assert.equal(requests.filter(player => player.src).length, 50);
prefetchWordAudio([sample[0], sample[50]]);
assert.ok(pool[0].src && !pool[1].src && pool[1].loads === 1);
pool[2].metadata();
await readWord(sample[2]);
prefetchWordAudio([...sample.slice(3, 50), sample[0], sample[50], sample[51]]);
assert.ok(pool[2].src && !pool[2].paused && !pool[3].src);
pool[2].onended();
prefetchWordAudio([sample[52]]);
assert.equal(pool[2].src, '');
assert.equal(requests.filter(player => player.src).length, 50);
console.log('两个音源的缺词记录相互独立，50 条上限、最近使用顺序、跳过正在播放的词与释放旧地址通过');

// 从实际设置、背词和测验页面进入，观察读写的键和创建的音频地址。
class Control extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.children = [];
    this.className = '';
    this.dataset = {};
    this.isConnected = true;
  }

  append(...items) { this.children.push(...items); }

  replaceChildren(...items) {
    this.children = items;
    if (this.tag === 'select') this.value = items[0]?.value;
  }

  setAttribute(name, value) { this[name] = String(value); }

  add(option) {
    this.append(option);
    if (option.selected) this.value = option.value;
  }

  focus() { document.activeElement = this; }

  closest() { return null; }
}

globalThis.document = Object.assign(new EventTarget(), {
  createElement: tag => new Control(tag),
  createDocumentFragment: () => new Control('fragment'),
  activeElement: new Control('body')
});
globalThis.Option = class {
  constructor(label, value, initial, selected) {
    Object.assign(this, { label, value, selected });
  }
};

const [{ renderSettingsPage }, { renderStudyPage }, { renderExam }] = await Promise.all([
  import('../src/pages/settings.js'), import('../src/pages/study.js'), import('../src/exam.js')
]);
const read = file => JSON.parse(readFileSync(new URL('../' + file, import.meta.url)));
const [deck] = read('data/manifest.json');
const words = read(deck.file).slice(0, 30);
const page = new Control('main');
const walk = node => [node, ...node.children.filter(n => n instanceof Control).flatMap(walk)];
const find = name => walk(page).find(n => n.className.split(' ').includes(name));
const field = label => walk(page).find(n => n.textContent === label).children[0];
const data = loadSave();
const { settings } = data;
assert.equal(data.version, 1);
assert.equal(Object.keys(settings).length, 12);
Object.assign(settings, { enableAnimeMedia: false, enableSound: false, dailyNewLimit: 5 });
const saved = JSON.stringify(data);
memory.set(saveKey, saved);
const controller = new AbortController();
const { signal } = controller;
saveSpeechPrefs(defaults);
renderSettingsPage(page, { ...data, decks: [deck], signal });
const card = walk(page).find(n => n.className === 'card settings deck');
const human = field('单词优先在线词典音（未收录自动回退）');
const source = field('单词音源');
const voice = field('例句与兜底朗读音色');
assert.deepEqual(source.children.map(n => n.value), ['auto', 'jpod101', 'youdao']);
assert.ok(human.checked && !source.disabled && source.value === 'auto');
assert.ok(!source.name && !voice.name && !human.name);

function change(target, value) {
  if (target.type === 'checkbox') target.checked = value;
  else target.value = value;
  card.onchange({ target });
  assert.equal(memory.get(saveKey), saved);
}

change(source, 'jpod101');
assert.deepEqual(loadSpeechPrefs(), jpod);
change(human, false);
assert.ok(source.disabled);
change(voice, 'Kyoko');
assert.deepEqual(loadSpeechPrefs(), { ...jpod, humanWordAudio: false, voiceName: 'Kyoko' });
change(human, true);
assert.ok(!source.disabled && source.value === 'jpod101');
const setItem = storage.setItem;
storage.setItem = () => { throw new Error('存储空间不足'); };
change(source, 'youdao');
assert.equal(source.value, 'jpod101');
change(human, false);
assert.ok(human.checked && !source.disabled);
storage.setItem = setItem;
change(source, 'youdao');
change(voice, '');
assert.deepEqual(loadSpeechPrefs(), youdao);
assert.deepEqual([...memory.keys()].sort(), [key, saveKey].sort());
console.log('两种音源可切换，开关联动与写入失败恢复通过，主存档版本 1、设置 12 项，内容未改动');

const original = Math.random;
const urlsSince = start => requests.slice(start).map(player => player.src);
try {
  // 让本组之外的词出现在选项里，才能检出误预取干扰词的情况。
  Math.random = () => 0.1;
  const start = requests.length;
  let session;
  renderStudyPage(page, {
    deck,
    words,
    data,
    signal,
    today: '2026-12-15',
    deckOf: () => deck.id,
    grammar: { particles: [], changes: [] },
    speak() {},
    persist(next) {
      session = next;
      return true;
    }
  });
  const others = session.queue.flatMap(step => step.choices).filter(id => !session.group.includes(id));
  assert.ok(others.length > 0);
  assert.equal(session.group.length, 5);
  assert.deepEqual(urlsSince(start), words.slice(0, 5).map(youdaoWordAudioUrl));

  Math.random = () => 0.999;
  const examStart = requests.length;
  const pool = words.slice(5, 11);
  renderExam(page, {
    title: '阶段抽测',
    pool,
    count: pool.length,
    allWords: words,
    settings,
    signal,
    speak() {}
  });
  assert.equal(new Set(pool.map(youdaoWordAudioUrl)).size, 6);
  assert.deepEqual(urlsSince(examStart), pool.slice(0, 4).map(youdaoWordAudioUrl));
  for (let i = 0; i < pool.length; i++) {
    find('option').onclick();
    find('next').onclick();
    assert.deepEqual(urlsSince(examStart), pool.slice(0, i + 5).map(youdaoWordAudioUrl));
  }
  assert.equal(memory.get(saveKey), saved);
  console.log('学习页仅预取 5 个目标词，跳过 ' + new Set(others).size + ' 个干扰词，测验 4 词窗口滑动至 6 词共请求 6 次');
} finally {
  Math.random = original;
  controller.abort();
}
console.log('v1.6.2 自检全部通过');
