import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { addReview, deckStats } from '../src/dictionary.js';
import { createEquivalents } from '../src/equivalents.js';
import { mergeSave } from '../src/gistMerge.js';
import { renderDecksPage } from '../src/pages/decks.js';
import { renderStudyPage } from '../src/pages/study.js';
import {
  buildDailyPlan, formatLessonScope, inLessonScope, lessonGroups, lessonProgress,
  normalizeLessons, packLessonScope, sameLessonScope
} from '../src/scheduler.js';
import { createSession, extraWords, resumeSession } from '../src/session.js';
import { exportJson, loadSave, parseImportJson, writeSave } from '../src/store.js';
import { shortDeckTitle } from '../src/visual.js';

const read = file => JSON.parse(readFileSync(new URL('../' + file, import.meta.url)));
const decks = read('data/manifest.json');
const deck = decks[0];
const words = read(deck.file);
const equivalents = createEquivalents(read('data/equivalents.json'));
const owners = new Map(decks.map(d => [d.id.replaceAll('-', ''), d.id]));
const deckOf = id => owners.get(id.split('_')[0]);
const range = (start, end) => Array.from({ length: end - start + 1 }, (_, i) => start + i);
const book = range(1, 24);
const firstTwo = range(1, 8);

for (const [scope, list, stored, label] of [
  [0, [], 0, '全部课次'], [[], [], 0, '全部课次'], [5, [5], 5, '第 5 课'],
  [[8, 1, 2, 1], [1, 2, 8], [1, 2, 8], '第 1–2、8 课'],
  [firstTwo, firstTwo, firstTwo, '第 1–8 课'], [book, [], 0, '全部课次'],
  [[1, 2, 3, 4, 7, 8], [1, 2, 3, 4, 7, 8], [1, 2, 3, 4, 7, 8], '第 1–4、7–8 课']
]) {
  assert.deepEqual(normalizeLessons(scope, book), list);
  assert.deepEqual(packLessonScope(scope, book), stored);
  assert.equal(formatLessonScope(stored), label);
  assert.ok(sameLessonScope(list, stored));
}
assert.deepEqual(normalizeLessons([0, -2, 7.2, '1', 2, 49], book), [2]);
assert.deepEqual(normalizeLessons(25, book), []);
assert.equal(formatLessonScope([1, 3, 5, 7]), '已选 4 课');
assert.ok(sameLessonScope(5, [5]) && sameLessonScope([2, 1, 2], [1, 2]));
assert.ok(!sameLessonScope([1, 3], [1, 2]));
assert.ok(inLessonScope(9, 0) && inLessonScope(9, [1, 9]) && !inLessonScope(9, 1));

const units = [[1, 6, 4], [7, 12, 4], [1, 4, 4], [5, 8, 4], [1, 4, 3], [5, 8, 3]];
for (const [i, [first, last, size]] of units.entries()) {
  const numbers = read(decks[i].file).map(w => w.lesson);
  const expected = range(first, last).map(n => ({
    label: '第 ' + n + ' 单元',
    lessons: range((n - 1) * size + 1, n * size)
  }));
  assert.deepEqual(lessonGroups(decks[i].id, numbers), expected);
}
const n5 = decks.find(d => d.id === 'jlpt-n5');
const n5Words = read(n5.file);
const groups = lessonGroups(n5.id, n5Words.map(w => w.lesson));
assert.deepEqual(groups.map(g => g.label), ['1–5 课', '6–10 课', '11–15 课', '16–17 课']);
assert.deepEqual(groups.flatMap(g => g.lessons), range(1, 17));
assert.deepEqual(lessonGroups('acg-core', range(1, 8)), []);
assert.equal(shortDeckTitle(deck.title), '新标日·初上');
assert.equal(shortDeckTitle(n5.title), 'JLPT N5');
assert.equal(shortDeckTitle('ACG 二次元高频词'), 'ACG');

const today = '2026-12-14';

function record(wordId, stage = 1, slashed = false) {
  return { wordId, stage, slashed, lastDate: '2026-12-12', nextDate: today, wrongCount: 0 };
}

const otherId = equivalents.groupOf(words[0].id).find(id => deckOf(id) === n5.id);
assert.ok(otherId);
const records = {
  [otherId]: record(otherId, 6),
  [words[1].id]: record(words[1].id, 1, true),
  [words[2].id]: record(words[2].id)
};
const progress = lessonProgress([...words].reverse(), records, equivalents);
assert.deepEqual(progress.map(row => row.lesson), book);
assert.deepEqual(progress[0], { lesson: 1, learned: 3, mastered: 2, total: 37 });
const stats = deckStats(deck, records, deckOf, equivalents);
for (const key of ['learned', 'mastered', 'total']) {
  assert.equal(progress.reduce((sum, row) => sum + row[key], 0), stats[key]);
}
console.log('6 册教材单元、N5 的 4 组与 8 课以内不分组通过；第 1 课学过 3/37，掌握 2 词，含跨书同词');

const memory = new Map();
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value)
};
const data = loadSave(storage);
assert.equal(Object.keys(data.settings).length, 12);
assert.equal(data.settings.currentLesson, 0);
Object.assign(data.settings, { currentLesson: firstTwo, enableAnimeMedia: false, enableSound: false });
data.updatedAt = new Date(today + 'T12:00:00').toISOString();
data.session = createSession(words, data, today, deckOf, equivalents);
writeSave(data, storage);
const restored = loadSave(storage);
assert.notEqual(restored.session.lesson, restored.settings.currentLesson);
assert.equal(resumeSession(words, restored, today, deckOf, equivalents), restored.session);
assert.deepEqual(parseImportJson(exportJson(restored)), data);

for (const value of [0, 3, [3], [1, 2, 3, 4]]) {
  const saved = structuredClone(data);
  saved.settings.currentLesson = value;
  saved.session.lesson = value;
  assert.deepEqual(parseImportJson(JSON.stringify(saved)), saved);
}
const invalid = [[], [0], [2, 1], [1, 1], [-1], [1.5], ['2'], -3, 1.25, '3', null];
for (const value of invalid) {
  for (const [area, field] of [['settings', 'currentLesson'], ['session', 'lesson']]) {
    const saved = structuredClone(data);
    saved[area][field] = value;
    assert.throws(() => parseImportJson(JSON.stringify(saved)), /范围|学习进度/);
  }
}
const older = structuredClone(data);
older.updatedAt = new Date(today + 'T10:00:00').toISOString();
older.settings.currentLesson = 3;
older.session.lesson = 3;
for (const merged of [mergeSave(older, data), mergeSave(data, older)]) {
  assert.deepEqual(merged.settings.currentLesson, firstTwo);
  assert.deepEqual(merged.session.lesson, firstTwo);
}
console.log('默认设置 12 项，全册、单课、多课备份与 Gist 双向合并通过；拒绝 ' + invalid.length * 2 + ' 种非法范围');

const outside = words.find(w => w.lesson === 9);
const due = { [outside.id]: record(outside.id) };
const settings = { ...data.settings, dailyNewLimit: words.length };
const plan = buildDailyPlan(words, due, settings, today, equivalents);
assert.deepEqual(plan.review, [outside]);
assert.deepEqual([...new Set(plan.fresh.map(w => w.lesson))], firstTwo);
assert.ok(plan.fresh.every(w => w.lesson <= 8));
const reversed = [...words].reverse();
const extra = extraWords(reversed, due, firstTwo, equivalents);
assert.equal(extra.length, 5);
assert.ok(extra.every(id => words.find(w => w.id === id).lesson === 8));
const manual = loadSave(storage);
const original = manual.session;
assert.ok(addReview(manual, outside, today, words, deckOf, equivalents));
assert.equal(manual.session, original);
assert.ok(original.review.includes(outside.id));
restored.settings.currentLesson = [9, 12];
const changed = resumeSession(words, restored, today, deckOf, equivalents);
assert.notEqual(changed, restored.session);
assert.deepEqual(changed.lesson, [9, 12]);
const selectedWords = words.filter(w => [9, 12].includes(w.lesson));
assert.deepEqual(changed.fresh, selectedWords.slice(0, data.settings.dailyNewLimit).map(w => w.id));
console.log('前 8 课排入 ' + plan.fresh.length + ' 个新词，倒序加餐 5 个均在第 8 课，保留第 9 课到期词和手动复习');

// 从两个页面的入口操作按钮，沿用实际的出题、揭晓和抽测逻辑。
class NodeStub extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.children = [];
    this.textContent = '';
    this.dataset = {};
    this.isConnected = true;
  }

  append(...items) { this.children.push(...items); }

  replaceChildren(...items) { this.children = items; }

  setAttribute(name, value) { this[name] = String(value); }

  focus() {}

  closest() { return null; }

  createTHead() { return new NodeStub('thead'); }

  createTBody() { return new NodeStub('tbody'); }

  insertRow() { return new NodeStub('tr'); }

  insertCell() { return new NodeStub('td'); }
}

const walk = node => [node, ...node.children.filter(child => child instanceof NodeStub).flatMap(walk)];
const byClass = (node, name) => walk(node).find(n => n.className?.split(' ').includes(name));
const byText = (node, label) => walk(node).find(n => n.textContent === label);
globalThis.document = {
  createElement: tag => new NodeStub(tag),
  createDocumentFragment: () => new NodeStub('fragment'),
  activeElement: new NodeStub('body')
};
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
const page = new NodeStub('section');
const grammar = { particles: [], changes: [] };
const applied = [];
let refreshes = 0;
const options = {
  deck,
  decks,
  words,
  equivalents,
  grammar,
  today,
  deckOf,
  data: loadSave(storage),
  signal: new AbortController().signal,
  update: (name, value) => applied.push([name, value]),
  refresh: () => refreshes++,
  loadDeck: async () => n5Words,
  persist: () => true,
  speak() {}
};

function checkPicker() {
  const picker = byClass(page, 'lesson-picker');
  assert.ok(!picker.open);
  picker.open = true;
  picker.ontoggle?.();
  const press = label => byText(picker, label).onclick();
  const marked = label => byText(picker, label)['aria-pressed'];
  const count = applied.length;
  press('全部课次');
  press('第 1 单元');
  press('第 2 单元');
  assert.ok(byText(picker, '第 1–8 课 · 366 词'));
  press('第 2 单元');
  assert.equal(marked('第 8 课'), 'false');
  assert.equal(marked('第 1 单元'), 'true');
  press('第 5 课');
  assert.equal(marked('第 2 单元'), 'false');
  press('第 2 单元');
  assert.equal(marked('第 8 课'), 'true');
  assert.equal(refreshes, count);
  assert.equal(applied.length, count);
  press('应用范围');
  assert.deepEqual(applied.at(-1), ['currentLesson', firstTwo]);
  assert.equal(refreshes, count + 1);
}

renderStudyPage(page, options);
assert.ok(!byClass(page, 'lesson-grid'));
assert.ok(byText(page, deck.title + ' · 第 1–8 课'));
assert.match(byClass(page, 'controls').children[0].textContent, /^第 1 课 · 新词/);
assert.ok(byText(page, '第 1 课 · 名 · 声调 ' + words[0].pitch));
checkPicker();
byClass(page, 'option').onclick();
const meta = byClass(page, 'study').children[2].children.find(n => n.tag === 'small');
assert.match(meta.textContent, /^第 1 课 · /);
assert.equal(meta.children.at(-1).textContent, 'OJAD 声调');

const foreign = n5Words.find(w => equivalents.groupOf(w.id).length === 1);
const review = loadSave(storage);
review.records[foreign.id] = record(foreign.id);
review.session = null;
renderStudyPage(page, { ...options, data: review });
await flush();
const bar = byClass(page, 'controls').children[0].textContent;
assert.ok(bar.startsWith('JLPT N5 第 ' + foreign.lesson + ' 课 · 复习'));
const complete = loadSave(storage);
complete.session = null;
complete.records = Object.fromEntries(words.filter(w => w.lesson <= 8).map(w => [w.id, record(w.id, 6)]));
for (const value of Object.values(complete.records)) value.lastDate = today;
renderStudyPage(page, { ...options, data: complete });
assert.ok(byText(page, '所选范围（第 1–8 课）的词已全部学过。'));
const completedPicker = byClass(page, 'lesson-picker');
completedPicker.open = true;
completedPicker.ontoggle();
const finished = byText(completedPicker, '第 1 课');
assert.ok(finished.className.includes('complete') && byText(finished, '37/37'));

renderDecksPage(page, options);
checkPicker();
assert.equal(applied.length, 2);
const pool = [9, 12].flatMap(n => words.filter(w => w.lesson === n).slice(0, 5));
const examData = loadSave(storage);
examData.settings.currentLesson = [9, 12];
renderDecksPage(page, { ...options, data: examData, words: [...pool, ...words.slice(0, 10)] });
byText(page, '阶段抽测（10 题）').onclick();
assert.ok(byText(page, '阶段抽测 · 第 9、12 课'));
const answers = [];
for (let i = 0; i < 10; i++) {
  byClass(page, 'option').onclick();
  answers.push(byClass(page, 'exam-card').children[1].textContent);
  byClass(page, 'next').onclick();
}
const expected = pool.map(w => w.kanji + '（' + w.kana + '） · ' + w.meaningCn);
assert.deepEqual(answers.sort(), expected.sort());
renderDecksPage(page, options);
byText(page, '全部课次').onclick();
byText(page, '应用范围').onclick();
assert.deepEqual(applied.at(-1), ['currentLesson', 0]);
console.log('两页先勾选再应用，题面与揭晓课次、跨书短书名、学完提示正确，抽测 10/10 题均来自第 9、12 课');
console.log('v1.5.0 自检全部通过');
