import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEquivalents, wordKey } from '../src/equivalents.js';
import {
  addReview, canAddReview, deckStats, meaningRank, restoreReview, searchWords, slashWord
} from '../src/dictionary.js';
import {
  answerStep, continueStep, createSession, dailyTotals, extraWords, resumeSession, startGroup
} from '../src/session.js';
import { renderDictPage } from '../src/pages/dict.js';
import { loadSave, parseImportJson, writeSave } from '../src/store.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const json = file => JSON.parse(readFileSync(join(root, file)));
const books = json('data/manifest.json');
const words = books.flatMap(book => json(book.file));
const byId = new Map(words.map(w => [w.id, w]));
const deckOf = id => byId.get(id)?.deckId;
const groups = json('data/equivalents.json');
const equivalents = createEquivalents(groups);
const byKey = new Map();
for (const word of words) {
  const key = wordKey(word);
  if (!byKey.has(key)) byKey.set(key, []);
  byKey.get(key).push(word.id);
}
assert.deepEqual(groups, [...byKey.values()].filter(ids => new Set(ids.map(deckOf)).size > 1));
const find = (kanji, deckId) => words.find(w => w.kanji === kanji && (!deckId || w.deckId === deckId));
const studyKey = wordKey(find('勉強', 'jlpt-n5'));
assert.equal(wordKey(find('勉強する', 'biaori-1')), studyKey);
assert.notEqual(wordKey(find('本')), wordKey(find('〜本')));
assert.equal(wordKey({ kanji: ' 勉強する', kana: 'べんきょう する', pos: '动词' }), studyKey);
assert.equal(wordKey({ kanji: 'ﾛｯｸ', kana: ' ろっく ', pos: '名' }), wordKey(find('ロック')));

const temp = mkdtempSync(join(tmpdir(), 'jp-equivalents-'));
try {
  cpSync(join(root, 'data'), join(temp, 'data'), { recursive: true });
  mkdirSync(join(temp, 'scripts'));
  const script = join(temp, 'scripts/build-decks.mjs');
  cpSync(join(root, 'scripts/build-decks.mjs'), script);
  const build = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  assert.equal(build('--check').status, 0);
  const path = join(temp, 'data/equivalents.json');
  const manifest = join(temp, 'data/manifest.json');
  const original = readFileSync(manifest, 'utf8');
  writeFileSync(path, '[]');
  const stale = build('--check');
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /同词索引/);
  assert.equal(readFileSync(path, 'utf8'), '[]');
  assert.equal(readFileSync(manifest, 'utf8'), original);
  assert.equal(build().status, 0);
  assert.deepEqual(JSON.parse(readFileSync(path)), groups);
  assert.equal(build('--check').status, 0);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
console.log(books.length + ' 本、' + words.length + ' 词、' + groups.length + ' 组，独立目录只读校验与重建通过');

const yesterday = '2026-12-01';
const day = '2026-12-02';
const tomorrow = '2026-12-03';
const data = loadSave({ getItem: () => null });
data.settings.currentDeckId = 'jlpt-n5';
const n5 = words.filter(w => w.deckId === 'jlpt-n5');
const book = books.find(b => b.id === 'jlpt-n5');
const pairs = groups.map(ids => ids.map(id => byId.get(id))).filter(entries =>
  entries.some(w => w.deckId === 'biaori-1') && entries.filter(w => w.deckId === 'jlpt-n5').length === 1);
const examples = pairs.slice(0, 16).map(entries => ({
  old: entries.find(w => w.deckId === 'biaori-1').id,
  id: entries.find(w => w.deckId === 'jlpt-n5').id
}));

function learned(wordId, stage, slashed = false) {
  return { wordId, stage, slashed, lastDate: yesterday, nextDate: day, wrongCount: 1, lastStudyKind: 'review' };
}

const { records } = data;
for (const [i, pair] of examples.entries()) records[pair.old] = learned(pair.old, i < 2 ? 3 : 6, i > 7);
const [first, second] = examples;
assert.deepEqual(deckStats(book, records, deckOf, groups), { mastered: 14, learned: 16, total: book.wordCount });
records[first.id] = learned(first.id, 2);
assert.equal(equivalents.effectiveRecord(first.id, records), records[first.old]);
records[first.id].stage = 3;
assert.equal(equivalents.effectiveRecord(first.id, records), records[first.id]);
records[first.old].slashed = true;
assert.equal(equivalents.effectiveRecord(first.id, records), records[first.old]);
records[first.id].lastDate = day;
assert.equal(equivalents.effectiveRecord(first.id, records), records[first.id]);
delete records[first.id];
records[first.old].slashed = false;

let s = createSession(n5, data, day, deckOf, groups);
const all = [...s.fresh, ...s.review, ...s.spot];
assert.equal(new Set(all.map(id => equivalents.groupOf(id)[0])).size, all.length);
assert.deepEqual(s.review, [first.id, second.id]);
assert.equal(s.spot.length, 10);
assert.ok(s.spot.every(id => examples.slice(2).some(p => p.id === id)));
const fresh = [...s.fresh, ...extraWords(n5, records, 0, groups)];
assert.ok(fresh.every(id => !equivalents.effectiveRecord(id, records)));

function answer(correct) {
  const record = answerStep(s, records, correct, false, equivalents);
  records[record.wordId] = record;
  continueStep(s, equivalents);
  return record;
}

const question = () => [{ id: 'jp-to-cn' }];
startGroup(s, n5, question);
assert.equal(s.queue.length, 2);
assert.equal(answer(true).stage, 4);
assert.equal(answer(true).stage, 4);
const spotIds = [...s.spot];
while (s.spot.length) {
  startGroup(s, n5, question);
  assert.equal(s.kind, 'spot');
  assert.equal(s.queue.length, s.group.length);
  const count = s.queue.length;
  for (let i = 0; i < count; i++) answer(s.queue[0].wordId !== spotIds[0]);
  assert.equal(s.queue.length, 0);
}
assert.equal(s.done.review, 12);
assert.equal(dailyTotals(s, equivalents).review, 12);
const missed = records[spotIds[0]];
assert.equal(missed.stage, 2);
assert.equal(missed.nextDate, tomorrow);
assert.equal(missed.wrongCount, 2);
assert.equal(missed.slashed, false);
assert.ok(spotIds.slice(1).every(id => records[id].stage === 6));
let next = createSession(n5, data, tomorrow, deckOf, groups);
assert.ok(next.review.includes(missed.wordId));
assert.equal(next.spot.slice(0, 4).filter(id => !records[id]).length, 4);

records[first.old].lastDate = day;
s = createSession(n5, data, day, deckOf, groups);
assert.equal(s.done.review, 12);
assert.equal(s.spot.length, 0);
assert.ok(!s.review.includes(first.id));
for (const pair of examples.slice(2)) records[pair.id] ??= learned(pair.id, 6);
next = createSession(n5, data, tomorrow, deckOf, groups);
assert.equal(next.spot.length, 5);
const selected = { ...data.settings, currentLesson: byId.get(first.id).lesson + 1 };
const one = { [first.old]: learned(first.old, 3) };
const scoped = createSession(n5, { settings: selected, records: one }, day, deckOf, groups);
assert.ok(!scoped.review.includes(first.id));
assert.ok(scoped.fresh.every(id => byId.get(id).lesson === selected.currentLesson));

const before = createSession(n5, { ...data, records: {} }, day, deckOf);
before.fresh = [first.id];
const legacy = { ...data, session: before, records: one };
const repaired = resumeSession(n5, legacy, day, deckOf, equivalents);
assert.ok(repaired.review.includes(first.id) && !repaired.fresh.includes(first.id));
console.log('N5 互通 14 已掌握 / 16 已学习 / ' + book.wordCount + '，到期词第 3 → 4 阶');
console.log('跨书抽查 10 题、常规 5 题；错词第 2 阶次日复习，换书、加餐、计数与续学同词去重通过');

const manual = { ...data, session: before, records: {} };
assert.ok(addReview(manual, byId.get(first.old), day, n5, deckOf, groups));
assert.ok(!manual.session.fresh.includes(first.id));
assert.deepEqual(manual.session.review, [first.old]);
assert.equal(canAddReview(manual.session, first.id, day, groups), false);
slashWord(manual, first.id, day, groups);
assert.deepEqual(manual.session.review, []);
assert.equal(canAddReview(null, first.old, day, groups, manual.records), false);
assert.equal(canAddReview(null, first.id, day, groups, manual.records), false);
manual.records[first.old] = { ...manual.records[first.id], wordId: first.old };
restoreReview(manual.records, first.id, day, groups);
assert.ok([first.id, first.old].every(id => !manual.records[id].slashed));
assert.equal(equivalents.effectiveRecord(first.id, manual.records).stage, 1);
assert.equal(manual.records[first.id].nextDate, tomorrow);
parseImportJson(JSON.stringify(manual));

const search = q => searchWords(q, words, 'biaori-1').matches;
const computer = search('电脑').map(m => m.word.kanji);
assert.deepEqual(new Set(computer.slice(0, 2)), new Set(['パソコン', 'コンピュータ']));
assert.ok(!computer.includes('インプット') && !computer.includes('プログラム'));
assert.ok(!search('电话').some(m => m.word.kanji === 'かける'));
assert.ok(search('打电话').some(m => m.word.kanji === 'かける'));
assert.ok(search('个人电脑').some(m => m.entries.some(w => w.meaningCn === '（个人）电脑')));
for (const meaning of ['【电脑】输入', '[电脑]输入', '输入（例如，电脑）', '（工具【电脑】）输入', '程序；（电脑）']) {
  assert.equal(meaningRank(meaning, '电脑'), Infinity);
}
assert.equal(meaningRank('（具有该性质）', '具有该性质'), 3);
const hot = search('热').map(m => m.word.kanji);
for (const kanji of ['熱い', '暑い']) {
  assert.ok(hot.indexOf(kanji) >= 0 && hot.indexOf(kanji) < hot.indexOf('お湯'));
}
for (const [q, base, form] of [
  ['入力して', '入力', 'て形'], ['圧縮された', '圧縮', '受身过去形'], ['高かった', '高い', '过去形'],
  ['高くない', '高い', '否定形'], ['高くなかった', '高い', '过去否定形'], ['高くて', '高い', 'て形'],
  ['高く', '高い', '连用形'], ['よかった', 'いい', '过去形']
]) {
  assert.ok(search(q).find(m => m.word.kanji === base)?.form.matchedForms.includes(form), q);
}
assert.equal(search('タベル')[0].word.kanji, '食べる');
const common = search('い');
assert.equal(new Set(common.map(m => wordKey(m.word))).size, 20);
const lock = search('锁').find(m => m.word.kanji === 'ロック');
assert.equal(lock.word.deckId, 'jlpt-n3');
assert.equal(lock.word.meaningCn, '锁');
assert.equal(lock.entries.length, 3);
assert.equal(search('ロック')[0].word.deckId, 'biaori-1');
console.log('电脑、电话、跨括号短语与热的排序，8 种变形、平片假名和前 20 个不同单词通过');

// 在页面入口输入“锁”，点击书名并读取主卡与折叠内容。
class PageNode extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.attrs = {};
    this.isConnected = true;
    this.textContent = '';
  }

  append(...items) {
    this.children.push(...items);
  }

  replaceChildren(...items) {
    this.children = items;
  }

  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
}

const walk = node => [node, ...node.children.filter(child => child instanceof PageNode).flatMap(walk)];
const label = node => node.textContent + node.children.map(child => typeof child === 'string' ? child : label(child))
  .join('');

const memory = new Map();
globalThis.window = { localStorage: { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) } };
globalThis.document = {
  createElement: tag => new PageNode(tag),
  createDocumentFragment: () => new PageNode('fragment')
};

const storage = loadSave();
storage.settings.enableAnimeMedia = false;
writeSave(storage);

const page = new PageNode('section');
renderDictPage(page, {
  decks: books,
  grammar: { particles: [], changes: [] },
  loadAll: async () => words,
  equivalents,
  deckOf,
  signal: new AbortController().signal
});

const input = walk(page).find(n => n.tag === 'input');
input.value = '锁';
input.oninput();
await new Promise(resolve => setTimeout(resolve, 225));

const tabs = walk(page).find(n => n.className === 'dict-books').children;
assert.deepEqual(tabs.map(label), ['新标日·初上', 'JLPT N3']);
const card = walk(page).find(n => n.tag === 'article');
const mainMeaning = () => walk(card).find(n => n.tag === 'h3').textContent;
assert.equal(tabs[1].attrs['aria-pressed'], 'true');
assert.equal(mainMeaning(), '锁');
const more = walk(card).find(n => n.tag === 'details' && n.children[0].textContent === '本书其他释义');
const rock = lock.entries.find(w => w.deckId === 'jlpt-n3' && w.meaningCn !== '锁');
assert.ok(label(more).includes(rock.meaningCn) && label(more).includes(rock.examples[0].cn));

tabs[0].onclick();
assert.equal(tabs[0].attrs['aria-pressed'], 'true');
assert.equal(mainMeaning(), '摇滚乐');
assert.ok(label(card).includes(find('ロック', 'biaori-1').examples[0].cn));
tabs[1].onclick();
assert.equal(mainMeaning(), '锁');
console.log('搜“锁”默认 JLPT N3；两枚书名按钮可切换释义与例句，同书其他释义折叠正确');
console.log('v1.2.0 自检全部通过');
