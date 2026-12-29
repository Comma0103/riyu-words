import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { speak, spokenWord } from '../src/audio.js';
import { dictionaryHeadword } from '../src/dictionary.js';
import { pitchMorae } from '../src/furigana.js';
import { renderDecksPage } from '../src/pages/decks.js';
import { renderDictPage } from '../src/pages/dict.js';
import { renderStudyPage } from '../src/pages/study.js';
import listen from '../src/questions/listen.js';
import jpToCn from '../src/questions/jp-to-cn.js';
import spell from '../src/questions/spell.js';

const readings = [
  ['経験', 'けいけん', 'けいけん'], ['経験する', 'けいけんする', 'けいけんする'], [' コーヒー ', 'こーひー', 'コーヒー'],
  ['熱い', 'あつい', 'あつい'], ['厚い', 'あつい', 'あつい'], ['かな', 'かな', 'かな'],
  ['〜本', ' 〜ほん ', 'ほん'], ['様～', 'さま～', 'さま'], [' 箸 ', 'はし', 'はし'], ['方', 'かた', 'かた']
];
for (const [kanji, kana, expected] of readings) assert.equal(spokenWord({ kanji, kana }), expected);

let voices = [];
let utterance;
globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
globalThis.speechSynthesis = { cancel() {}, getVoices: () => voices, speak(line) { utterance = line; } };
const voice = (name, lang = 'ja-JP') => ({ name, lang });
const eddy = voice('Eddy（日本語）');
const kyoko = voice('Kyoko');
voices = [voice('Google US', 'en-US'), eddy, voice('標準'), kyoko];
speak('経験', { rate: 0.75 });
assert.equal(utterance.voice, kyoko);
assert.deepEqual([utterance.text, utterance.lang, utterance.rate], ['経験', 'ja-JP', 0.75]);
voices = [eddy];
speak('経験');
assert.equal(utterance.voice, undefined);
delete speechSynthesis.getVoices;
speak('経験');
assert.equal(utterance.lang, 'ja-JP');
console.log(readings.length + ' 组发音文本正确，选中 Kyoko，搞怪音色和无音色接口均回退');

const pitches = [
  ['けいけん', '⓪', 'け い け ん', '低高高高', 0], ['コーヒー', '③', 'コ ー ヒ ー', '低高高低', 3],
  ['きょう', '①', 'きょ う', '高低', 1], ['おとこ', '③', 'お と こ', '低高高', 3],
  [' 〜キュッ ポン～', '②⓪', 'キュ ッ ポ ン', '低高低低', 2], ['ティー', '０+①', 'ティ ー', '低高', 0]
];
for (const [kana, pitch, parts, levels, drop] of pitches) {
  assert.deepEqual(pitchMorae(kana, pitch), parts.split(' ').map((text, i) => ({
    text,
    high: levels[i] === '高',
    drop: i + 1 === drop
  })));
}
for (const unknown of ['', '不详', '⑦']) assert.deepEqual(pitchMorae('きょう', unknown), []);
assert.deepEqual(pitchMorae('そば[名]', '①'), []);
console.log(pitches.length + ' 组拍节、高低与下折位置正确，含尾高、相邻圈号、片假名拗音和促音');

for (const [target, head] of [
  [{ kanji: '経験する', pos: '动3' }, '経験'], [{ kanji: '勉強する', pos: '动3' }, '勉強'],
  [{ kanji: '愛する', pos: '动词' }, '愛'], [{ kanji: '旅する', pos: '自·サ变' }, '旅'],
  [{ kanji: 'ゆする', pos: '动1' }, 'ゆする'], ['する', 'する'], [' 経験する ', '経験'], ['〜本', '本'], ['学～', '学']
]) assert.equal(dictionaryHeadword(target), head);

// 用页面实际创建的按钮和输入框操作，只替代 Node 没有的浏览器接口。
class Control extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.textContent = '';
    this.isConnected = true;
  }

  append(...nodes) { this.children.push(...nodes); }

  replaceChildren(...nodes) { this.children = nodes; }

  setAttribute(key, value) { this[key] = value; }

  focus() {}

  closest() { return null; }

  add() {}

  createTHead() { return this; }

  createTBody() { return this; }

  insertRow() { return this; }

  insertCell() { return this; }
}

const walk = node => [node, ...node.children.filter(n => n instanceof Control).flatMap(walk)];
const find = (node, predicate) => walk(node).find(predicate);

globalThis.document = Object.assign(new EventTarget(), {
  createElement: tag => new Control(tag),
  createDocumentFragment: () => new Control('fragment'),
  activeElement: new Control('body'),
  hasFocus: () => true,
  hidden: false
});
const storage = { getItem: key => key === 'jp_study_save_v1' ? '{"settings":{"enableAnimeMedia":false}}' : null };
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
globalThis.Option = class {};

const grammar = { particles: [], changes: [] };
const deck = { id: 'biaori-1', title: '新标日', wordCount: 2 };
const word = {
  id: 'a',
  deckId: deck.id,
  lesson: 1,
  kanji: '経験する',
  kana: 'けいけんする',
  pos: '动3',
  meaningCn: '经历',
  pitch: '⓪',
  emoji: '📔',
  examples: [{ jp: '経験する。', cn: '经历。', grammarIds: [] }]
};
const eat = { ...word, id: 'b', kanji: '食べる', kana: 'たべる', pos: '动2', meaningCn: '吃' };
const settings = { currentDeckId: deck.id, currentLesson: 0, speechRate: 1, enableAnimeMedia: false };
const signal = new AbortController().signal;
const page = new Control('section');
const sounds = [];
const options = { word, choices: [word, eat], speak: text => sounds.push(text), settings };

for (const firstMeet of [true, false, undefined]) {
  sounds.length = 0;
  page.replaceChildren();
  jpToCn.render(page, { ...options, firstMeet });
  assert.deepEqual(sounds, firstMeet ? ['けいけんする'] : []);
  find(page, n => n['aria-label'] === '朗读单词').onclick();
  find(page, n => n['aria-label'] === '朗读整句').onclick();
  assert.deepEqual(sounds.slice(-2), ['けいけんする', '経験する。']);
}
sounds.length = 0;
listen.render(page, options);
assert.deepEqual(sounds, ['けいけんする']);

const coffee = { ...word, kanji: 'コーヒー', kana: 'こーひー' };
const scores = [];
page.replaceChildren();
spell.render(page, { word: coffee, onAnswer: correct => scores.push(correct) });
const input = find(page, n => n.tag === 'input');
assert.equal(input.placeholder, '输入假名');
for (const value of ['コーヒー', 'こーひー', ' ｺｰﾋｰ ', 'こひ']) {
  input.value = value;
  find(page, n => n.tag === 'form').onsubmit({ preventDefault() {} });
}
assert.deepEqual(scores, [true, true, true, false]);

renderDecksPage(page, { decks: [deck], words: [word, eat], data: { settings }, deckOf: () => deck.id });
const bookSearch = find(page, n => n.type === 'search');
bookSearch.value = 'タベル';
bookSearch.oninput();
const rows = walk(page).filter(n => n.className === 'word-row');
assert.equal(rows.length, 1);
assert.equal(rows[0].children[0].textContent, '食べる');

const today = '2026-12-08';
const step = { wordId: word.id, questionId: 'jp-to-cn', firstMeet: true, choices: ['a', 'b'] };
const session = {
  day: today,
  deckId: deck.id,
  lesson: 0,
  kind: 'new',
  fresh: [],
  review: [],
  spot: [],
  group: ['a'],
  queue: [step],
  revealed: null,
  mistakes: {},
  done: { new: 0, review: 0 }
};

sounds.length = 0;
renderStudyPage(page, {
  deck,
  today,
  words: [word, eat],
  data: { session, settings, studyDays: [], records: {} },
  speak: options.speak,
  deckOf: () => deck.id,
  persist: () => true,
  grammar,
  signal
});
assert.deepEqual(sounds, ['けいけんする']);
walk(page).filter(n => n.className === 'option')[1].onclick();

function linksOnCard() {
  const rows = walk(page).filter(n => n.className === 'dict-links');
  assert.equal(rows.length, 1);
  const links = rows[0].children.filter(n => n.tag === 'a');
  assert.deepEqual(links.map(n => n.textContent), ['在欧路词典打开', 'Weblio 辞典', 'Jisho']);
  return links.map(n => n.href);
}

const links = linksOnCard();
assert.deepEqual(links, [
  'eudic://dict/%E7%B5%8C%E9%A8%93', 'https://www.weblio.jp/content/%E7%B5%8C%E9%A8%93',
  'https://jisho.org/search/%E7%B5%8C%E9%A8%93'
]);
find(page, n => n.textContent === '继续').onclick();
assert.deepEqual(sounds, ['けいけんする']);
console.log('初见自动读 1 次，巩固、未传参数和初见答错重做均为 0 次；拼写 3 对 1 错，本册搜タベル命中食べる');

renderDictPage(page, { decks: [deck], grammar, loadAll: async () => [word, eat], signal });
const search = find(page, n => n.type === 'search');

async function query(term) {
  search.value = term;
  search.oninput();
  await new Promise(resolve => setTimeout(resolve, 180));
}

await query('経験する');
assert.deepEqual(linksOnCard(), links);
await query('～未知する');
assert.equal(linksOnCard()[0], 'eudic://dict/' + encodeURIComponent('未知'));
const open = find(page, n => n.textContent === '在欧路词典打开');
const status = find(page, n => n.role === 'status');
const copied = [];
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
  writeText: async term => { copied.push(term); }
} });
mock.timers.enable({ apis: ['setTimeout'] });
try {
  await open.onclick();
  mock.timers.tick(899);
  assert.equal(status.textContent, '');
  mock.timers.tick(1);
  assert.match(status.textContent, /未检测到欧路词典客户端.*已复制词头『未知』.*Weblio.*Jisho/);
  assert.deepEqual(copied, ['未知']);

  navigator.clipboard.writeText = async () => { throw Error('拒绝'); };
  await open.onclick();
  mock.timers.tick(900);
  assert.match(status.textContent, /可手动复制词头『未知』/);
  assert.doesNotMatch(status.textContent, /已复制/);

  let finish;
  navigator.clipboard.writeText = () => new Promise(resolve => { finish = resolve; });
  const pending = open.onclick();
  mock.timers.tick(900);
  assert.match(status.textContent, /手动复制/);
  window.dispatchEvent(new Event('blur'));
  finish();
  await pending;
  assert.equal(status.textContent, '');

  delete navigator.clipboard;
  for (const event of ['blur', 'visibilitychange']) {
    await open.onclick();
    if (event === 'blur') window.dispatchEvent(new Event(event));
    else {
      document.hidden = true;
      document.dispatchEvent(new Event(event));
      document.hidden = false;
    }
    mock.timers.tick(900);
    assert.equal(status.textContent, '');
  }
} finally {
  mock.timers.reset();
}
console.log('学习揭晓、查词命中与未命中各 1 排辞书链接；900 毫秒提示区分复制结果，失焦或切后台均无误报');
console.log('v1.3.1 自检全部通过');
