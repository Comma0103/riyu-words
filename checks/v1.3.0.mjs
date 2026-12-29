import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  acceptsRomaji, buildTileChoices, formatRomaji, inRange, kanaIndex, mastery, pickTarget,
  practiceWords, recordAnswer, splitKana
} from '../src/kanaPractice.js';
import { renderKanaPage } from '../src/pages/kana.js';

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url)));
const kana = read('data/kana.json');
const index = kanaIndex(kana);
const parts = text => splitKana(text, index);
const words = ['biaori-1', 'jlpt-n5'].flatMap(id => read('data/decks/' + id + '.json'));

let accepted = 0;
for (const [text, canonical, others] of [
  ['し', 'shi', ['si']], ['ち', 'chi', ['ti']], ['ツ', 'tsu', ['tu']], ['ふ', 'fu', ['hu']],
  ['ぢ', 'ji', ['zi', 'di', 'dzi']], ['づ', 'zu', ['du', 'dzu']], ['を', 'wo', ['o']],
  ['しゃ', 'sha', ['sya']], ['ちゃ', 'cha', ['tya', 'cya']], ['じゃ', 'ja', ['jya', 'zya', 'dya']],
  ['ん', 'n', ['nn', "n'"]], ['きって', 'kitte', []], ['まっちゃ', 'matcha', ['maccha', 'mattya']],
  ['てんいん', "ten'in", ['tennin']], ['しんよう', "shin'you", ['sinnyou']],
  ['さんぽ', 'sanpo', ['sampo']], ['コーヒー', 'ko-hi-', ['koohii']]
]) {
  assert.equal(formatRomaji(parts(text), index), canonical);
  for (const spelling of [canonical, ...others]) {
    assert.ok(acceptsRomaji(spelling, parts(text), index), spelling);
    accepted++;
  }
}
for (const [text, spelling] of [['さくら', 'sakula'], ['きって', 'kite'], ['てんいん', 'tenin'], ['コーヒー', 'kohi']]) {
  assert.equal(acceptsRomaji(spelling, parts(text), index), false);
}
console.log(accepted + ' 种拼写判对，4 个错拼判错；促音、拨音和长音题面通过');

const pool = practiceWords(words, index);
for (const { word, script, parts: syllables } of pool) {
  assert.ok(syllables.length >= 2 && syllables.length <= (script === 'kata' ? 6 : 5));
  const shown = script === 'kata' ? word.kanji : word.kana;
  assert.deepEqual(parts(shown), syllables);
  assert.equal(syllables.join(''), shown);
  assert.ok(syllables.every(glyph => index.get(glyph)[script] === glyph));
  assert.ok(acceptsRomaji(formatRomaji(syllables, index), syllables, index));
}

for (const [kanji, reading] of [['ソファー', 'そふぁー'], ['〜さん', '〜さん'], ['語', 'ご'], ['火', 'ひっ']]) {
  assert.deepEqual(practiceWords([{ kanji, kana: reading }], index), []);
}

assert.ok(inRange(parts('きって'), '清音', index));
assert.ok(!inRange(parts('かぎ'), '清音', index));
assert.ok(inRange(parts('かぎ'), '含浊·半浊音', index));
assert.ok(!inRange(parts('きゃく'), '含浊·半浊音', index));
assert.ok(inRange(parts('きゃく'), '全部', index));
assert.ok(inRange(parts('ぬ'), '易混特训', index));
assert.ok(inRange(parts('ぱ'), '易混特训', index));
assert.ok(!inRange(parts('ん'), '易混特训', index));

for (const [text, script, related] of [['シ', 'kata', 'ツソンジ'], ['ぬ', 'hira', 'めねれわ'], ['は', 'hira', 'ほまばぱ']]) {
  const tiles = buildTileChoices(parts(text), kana, script);
  assert.equal(new Set(tiles).size, tiles.length);
  assert.ok(tiles.length >= 12 && tiles.length <= 16);
  assert.ok([...text, ...related].every(g => tiles.includes(g)));
  assert.ok(tiles.every(g => index.get(g)[script] === g));
}
const coffee = parts('コーヒー');
assert.ok(coffee.every(g => buildTileChoices(coffee, kana, 'kata').includes(g)));

const records = { あ: { right: 0, wrong: 2 }, う: { right: 5, wrong: 0 } };
const candidates = [...'あいう'].map(g => ({ parts: [g] }));
const counts = { あ: 0, い: 0, う: 0 };
for (let i = 0; i < 1400; i++) counts[pickTarget(candidates, records, () => (i + 0.5) / 1400).parts[0]]++;
assert.ok(counts.あ > counts.う * 2 && counts.い > counts.う * 2);
const changed = recordAnswer(records, parts('アイイ'), false, parts('アウイ'));
assert.deepEqual(changed.ア, { right: 1, wrong: 0 });
assert.deepEqual(changed.イ, { right: 0, wrong: 1 });
assert.equal(changed.あ, records.あ);
assert.equal(mastery(records.う), '熟练');

const hiraCount = pool.filter(t => t.script === 'hira').length;
console.log(`平假名真词 ${hiraCount} 条、片假名真词 ${pool.length - hiraCount} 条，100% 可切分`);
console.log(`精选盘 12 格；1400 次抽题中薄弱 / 未练 / 熟练各 ${counts.あ} / ${counts.い} / ${counts.う} 次`);

// 只替代页面用到的控件。出题、事件处理、判分、存取和重置都走实际页面入口。
class Control {
  constructor() {
    this.children = [];
    this.fields = new Map();
    this.dataset = {};
    this.style = {};
    this.classList = { toggle() {} };
    this.textContent = '';
  }

  querySelector(selector) {
    if (!this.fields.has(selector)) this.fields.set(selector, new Control());
    return this.fields.get(selector);
  }

  querySelectorAll(selector) {
    if (selector !== 'select') return [];
    return [...this.fields].filter(([key]) => key.startsWith('select[')).map(([, field]) => field);
  }

  append(...nodes) { this.children.push(...nodes); }

  replaceChildren(...nodes) { this.children = nodes; }

  closest() { return this; }

  contains() { return false; }

  setAttribute(key, value) { this[key] = value; }

  addEventListener() {}

  focus() {}
}

const walk = node => [node, ...node.children.flatMap(walk)];
const textOf = node => walk(node).map(n => n.textContent).join(' ');
const storage = new Map([['jp_study_save_v1', '原存档']]);
const sounds = [];
let failWords = false;
let loadCount = 0;
globalThis.document = { createElement: () => new Control() };
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value)
};

const fetchBefore = globalThis.fetch;
const randomBefore = Math.random;
globalThis.fetch = async url => {
  assert.ok(url.pathname.endsWith('/data/kana.json'));
  return Response.json(kana);
};
const statsKey = 'jp_kana_stats_v1';
const stored = () => JSON.parse(storage.get(statsKey));

async function open() {
  const page = new Control();
  const panel = page.querySelector('.kana-practice');
  const filter = name => panel.querySelector('select[name="' + name + '"]');
  const defaults = { 题型: '混合', 字形: '平片混合', 范围: '清音', 粒度: '单假名+真词' };
  for (const [name, value] of Object.entries(defaults)) filter(name).value = value;
  await renderKanaPage(page, {
    settings: { speechRate: 1 },
    speak: text => sounds.push(text),
    loadWords: async () => {
      loadCount++;
      if (failWords) throw new Error('词书离线');
      return [{ kanji: 'コーヒー', kana: 'こーひー', pos: '名', pitch: '③', meaningCn: '咖啡' }];
    }
  });
  const select = async (name, value) => {
    filter(name).value = value;
    await filter(name).onchange();
  };
  const get = selector => panel.querySelector(selector);
  const submit = () => get('form').onsubmit({ preventDefault() {} });
  const tiles = () => walk(get('.practice-answer')).filter(n => n.className === 'tile');
  const key = glyph => tiles().find(b => b.textContent === glyph);
  return { page, select, get, submit, tiles, key };
}

try {
  Math.random = () => 0;
  const { page, select, get, submit, tiles, key } = await open();
  assert.equal(loadCount, 0);
  await select('粒度', '单假名');
  await select('题型', '假名写罗马音');
  const input = () => get('.practice-answer').children[0];
  const feedback = () => textOf(get('.practice-feedback'));
  assert.equal(get('.practice-prompt').textContent, 'あ');
  input().value = 'a';
  await submit();
  assert.match(feedback(), /答对/);
  assert.deepEqual(stored().あ, { right: 1, wrong: 0 });
  await submit();
  input().value = 'xxx';
  await submit();
  assert.match(feedback(), /答错/);
  assert.ok(feedback().includes(index.get('あ').origin));

  await select('字形', '片假名');
  await select('粒度', '真词');
  assert.ok(get('.word-clue').textContent.includes('咖啡'));
  input().value = 'koohii';
  await submit();
  assert.match(feedback(), /コーヒー こーひー · 名 · 声调 ③ 咖啡/);
  await select('题型', '罗马音拼假名');
  assert.equal(get('.practice-prompt').textContent, 'ko-hi-');
  assert.equal(tiles().length, 12);
  const button = label => walk(get('.practice-answer')).find(n => n.textContent === label);
  key('コ').onclick();
  button('切换到完整五十音小盘').onclick();
  assert.equal(tiles().length, 106);
  assert.ok(key('ッ') && key('キャ'));
  const slots = walk(get('.practice-answer')).find(n => n.className === 'kana-slots');
  slots.children[0].onclick();
  assert.equal(slots.children[0].textContent, '＿');
  let dragged;
  const dataTransfer = { setData: (_, val) => { dragged = val; }, getData: () => dragged };
  key('コ').ondragstart({ dataTransfer });
  slots.ondragover({ preventDefault() {} });
  slots.ondrop({ dataTransfer, target: slots.children[0], preventDefault() {} });
  assert.equal(slots.children[0].textContent, 'コ');
  key('ー').onclick();
  button('退格').onclick();
  assert.equal(slots.children[1].textContent, '＿');
  button('清空').onclick();
  assert.ok(slots.children.every(n => n.textContent === '＿'));
  for (const g of coffee) key(g).onclick();
  await submit();
  assert.match(feedback(), /答对/);
  assert.match(feedback(), /咖啡/);
  assert.equal(loadCount, 1);

  await select('粒度', '单假名');
  await select('题型', '平片互认与听音');
  assert.equal(get('.practice-prompt').textContent, 'あ');
  key('ア').onclick();
  await submit();
  assert.match(feedback(), /答对/);
  await select('字形', '平假名');
  assert.equal(get('.practice-prompt').textContent, 'ア');
  key('あ').onclick();
  await submit();
  assert.match(feedback(), /答对/);
  Math.random = () => 0.9;
  await select('题型', '平片互认与听音');
  assert.equal(get('.practice-prompt').textContent, '');
  const heard = sounds.at(-1);
  const wrong = tiles().find(n => n.textContent !== heard);
  wrong.onclick();
  await submit();
  assert.ok(feedback().includes(index.get(heard).origin));
  assert.ok(feedback().includes('误选　' + wrong.textContent));
  assert.ok(feedback().includes(index.get(wrong.textContent).origin));
  assert.deepEqual(stored().ア, { right: 1, wrong: 0 });
  assert.deepEqual(stored().あ, { right: 2, wrong: 1 });

  await submit();
  key(sounds.at(-1)).onclick();
  await submit();
  assert.match(feedback(), /答对/);

  page.querySelector('.reset-kana').onclick();
  assert.deepEqual(stored(), {});
  await select('范围', '含浊·半浊音');
  const syllables = kana.filter(k => k.type !== '拗音');
  for (const glyph of ['ぢ', 'づ', 'を']) {
    Math.random = () => (syllables.findIndex(k => k.hira === glyph) + 0.5) / syllables.length;
    await select('题型', '罗马音拼假名');
    assert.ok(get('.kind').textContent.includes(index.get(glyph).row + '行'));
  }
  assert.equal(storage.get('jp_study_save_v1'), '原存档');
  failWords = true;
  Math.random = () => 0;
  const offline = await open();
  await offline.select('粒度', '真词');
  assert.equal(offline.get('.practice-prompt').textContent, 'あ');
  assert.match(offline.get('.kind').textContent, /先练单假名/);
  globalThis.localStorage.setItem = () => { throw new Error('禁止写入'); };
  for (let i = 0; i < 3; i++) {
    offline.get('.practice-answer').children[0].value = 'a';
    await offline.submit();
    await offline.submit();
  }
  assert.match(offline.get('.practice-count').textContent, /已练熟 1 个/);
  assert.match((await open()).get('.practice-count').textContent, /已练熟 1 个/);
} finally {
  Math.random = randomBefore;
  globalThis.fetch = fetchBefore;
}
console.log('3 类题型、两种键盘、拖放、点按撤回、真词卡、错题字源、熟练度存取与重置通过');
console.log('首次进入读取词书 0 次，真词池按需读取 1 次；离线回退单假名，禁写可在内存续练');
console.log('v1.3.0 自检全部通过');
