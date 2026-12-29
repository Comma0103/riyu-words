import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { connectAutoSync } from '../src/autoSync.js';
import {
  applyDrillAnswer, buildDrillRound, checkDrillAnswer, lessonDrillSummary, pointStatus, summarizeRound
} from '../src/drill.js';
import { segmentFurigana } from '../src/furigana.js';
import { mergeSave } from '../src/gistMerge.js';
import { localDate } from '../src/scheduler.js';
import { exportJson, loadSave, parseImportJson, saveKey, writeSave } from '../src/store.js';
import { rubyText } from '../src/visual.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const [book] = JSON.parse(read('data/drills/manifest.json'));
const bank = JSON.parse(read(book.file));
const { points, questions } = bank;
const ids = rows => rows.map(row => row.id);
assert.equal(book.deckId, 'biaori-1');
assert.equal(bank.deckId, book.deckId);
assert.deepEqual(book.lessons, [1, 2, 3, 4, 5, 6, 7, 8]);
assert.deepEqual([book.pointCount, points.length, book.questionCount, questions.length], [32, 32, 160, 160]);
assert.equal(new Set(ids([...points, ...questions])).size, 192);
assert.deepEqual(new Set(questions.map(q => q.type)), new Set(['choice', 'conjugation', 'order', 'dialogue']));
assert.deepEqual(new Set(questions.map(q => q.source)), new Set(['标日课后型', '日常场景', 'JLPT N5 风']));

const han = /\p{sc=Han}/u;

function aligned(jp, kana) {
  assert.ok(jp && kana);
  const parts = segmentFurigana(jp, kana);
  assert.equal(parts.map(part => part.text).join(''), jp);
  assert.ok(parts.every(part => !han.test(part.text) || part.rt), jp);
}

for (const point of points) {
  assert.ok(point.id && point.title && point.summary && book.lessons.includes(point.lesson));
  assert.equal(point.examples.length, 2);
  assert.equal(questions.filter(q => q.pointId === point.id).length, 5);
  for (const { jp, kana, cn } of point.examples) {
    aligned(jp, kana);
    assert.ok(cn);
  }
}

for (const q of questions) {
  assert.equal(points.find(p => p.id === q.pointId).lesson, q.lesson);
  assert.ok(q.id && q.cn && q.explanation && q.relatedWords.length);
  if (q.prompt) aligned(q.prompt, q.kana);
  else assert.ok(['dialogue', 'order'].includes(q.type) && q.hint);
  aligned(q.fullJp, q.fullKana);
  assert.equal(q.choices.length, 4);
  assert.equal(new Set(q.choices).size, 4);
  assert.equal(Boolean(q.choiceKana), q.choices.some(text => han.test(text)));
  if (q.choiceKana) {
    assert.equal(q.choiceKana.length, q.choices.length);
    q.choices.forEach((text, i) => aligned(text, q.choiceKana[i]));
  }
  if (q.type === 'order') {
    assert.deepEqual([...q.choices].sort(), [...q.answer].sort());
    assert.notDeepEqual(q.choices, q.answer);
    assert.equal(q.answer.join(''), q.fullJp);
  } else assert.ok(q.choices.includes(q.answer));
}
console.log('8 课、32 考点、64 例句、160 题、4 题型、3 来源，ID、注音、选项与答案通过');

const day = '2026-12-14';
const prior = '2026-12-13';
const stat = (right, wrong, streak, lastDate = day) => ({ right, wrong, streak, lastDate });
const miss = (wrongCount, lastDate = day) => ({ wrongCount, lastDate });
const empty = { points: {}, wrong: {} };
const [a, b, c, d] = ids(points);
const [q1, q2] = questions;
const mastered = stat(4, 1, 2);
const practicing = stat(4, 1, 1);
const weak = stat(4, 1, 0);
const statuses = [undefined, stat(0, 0, 0), weak, stat(1, 2, 1), practicing, stat(3, 1, 2), mastered];
assert.deepEqual(statuses.map(pointStatus), ['未练', '未练', '有漏洞', '有漏洞', '练习中', '练习中', '已熟练']);
const progress = {
  points: { [a]: weak, [b]: practicing, [c]: mastered },
  wrong: { [q1.id]: miss(2), [q2.id]: miss(0) }
};
const rows = lessonDrillSummary(bank, progress);
assert.deepEqual(rows.map(row => row.lesson), book.lessons);
const first = { lesson: 1, mastered: 1, weak: 1, practiced: 3, totalPoints: 4, questionCount: 20, wrongCount: 1 };
assert.deepEqual(rows[0], first);
assert.ok(rows.slice(1).every(r => !r.practiced && !r.weak && !r.wrongCount && r.totalPoints === 4));

const sample = { questions: [q1, q2, questions[5], questions[10], questions[15]] };
const hits = sample.questions.map(() => 0);
for (let i = 0; i < 20; i++) {
  const [pick] = buildDrillRound(sample, progress, { count: 1, random: () => (i + .5) / 20 });
  hits[ids(sample.questions).indexOf(pick.id)]++;
}
assert.deepEqual(hits, [8, 5, 2, 1, 4]);
const random = () => 0;
const mix = buildDrillRound(bank, progress, { lessons: [1, 8], count: 20, random });
assert.equal(new Set(ids(mix)).size, 20);
assert.ok(mix.every((q, i) => [1, 8].includes(q.lesson) && q.pointId !== mix[i - 1]?.pointId));
const oneLesson = buildDrillRound(bank, empty, { lessons: 1, count: 20, random: () => .2 });
assert.ok(oneLesson.every((q, i) => q.pointId !== oneLesson[i - 1]?.pointId));
assert.equal(buildDrillRound(bank, empty).length, 10);
assert.equal(buildDrillRound(bank, empty, { pointIds: [a], count: 0 }).length, 5);
assert.deepEqual(buildDrillRound(bank, empty, { lessons: 2, pointIds: [a] }), []);

const levels = buildDrillRound(bank, progress, { lessons: 1, mode: 'weak', count: 20 });
assert.deepEqual(levels.map(q => q.pointId), [a, d, b].flatMap(id => Array(5).fill(id)));
const done = { points: Object.fromEntries(points.map(p => [p.id, mastered])), wrong: {} };
assert.deepEqual(buildDrillRound(bank, done, { mode: 'weak' }), []);
const wrong = Object.fromEntries(questions.slice(0, 24).map((q, i) => [q.id, miss(i)]));
for (const count of [-1, 0, 20]) {
  const round = buildDrillRound(bank, { wrong }, { mode: 'wrong', count });
  assert.deepEqual(ids(round), ids(questions.slice(1, 24)).reverse().slice(0, count > 0 ? count : 23));
}

const full = buildDrillRound(bank, empty, { count: 0, random });
assert.equal(new Set(ids(full)).size, 160);
for (const q of full) {
  assert.ok(checkDrillAnswer(q, q.answer));
  assert.ok(!checkDrillAnswer(q, q.choices));
  assert.deepEqual(q.options.map(o => o.text).sort(), [...q.choices].sort());
  for (const { text, kana } of q.options) assert.equal(kana, q.choiceKana?.[q.choices.indexOf(text)] || text);
  if (q.type !== 'order') continue;
  assert.ok(!checkDrillAnswer(q, q.options.map(o => o.text)));
  assert.ok(!checkDrillAnswer(q, [q.fullJp]));
  assert.ok(!checkDrillAnswer(q, q.fullJp));
}
const order = questions.find(q => q.type === 'order');
const sorted = { ...order, choices: order.answer };
const [shuffled] = buildDrillRound({ questions: [sorted] }, empty, { random: () => .9999 });
assert.notDeepEqual(shuffled.options.map(o => o.text), order.answer);
assert.deepEqual(bank, JSON.parse(read(book.file)));

const answered = applyDrillAnswer(empty, q1, true, prior);
const missed = applyDrillAnswer(answered, q1, false, prior);
const again = applyDrillAnswer(missed, q1, false, prior);
const cleared = applyDrillAnswer(again, q1, true, day);
assert.deepEqual(answered, { points: { [a]: stat(1, 0, 1, prior) }, wrong: {} });
assert.deepEqual(missed.wrong[q1.id], miss(1, prior));
assert.deepEqual(again, { points: { [a]: stat(1, 2, 0, prior) }, wrong: { [q1.id]: miss(2, prior) } });
assert.deepEqual(cleared, { points: { [a]: stat(2, 2, 1) }, wrong: { [q1.id]: miss(0) } });
const attempts = [q1, q2, questions[5], questions[10], questions[20]];
const results = attempts.map((question, i) => ({ question, isCorrect: i > 2 }));
const before = { points: { [c]: stat(0, 3, 0), [questions[20].pointId]: stat(2, 0, 2) }, wrong: {} };
const after = results.reduce((save, r) => applyDrillAnswer(save, r.question, r.isCorrect, day), before);
const report = summarizeRound(results, bank, before, after);
assert.deepEqual([report.total, report.correct, report.wrongCount], [5, 2, 3]);
assert.deepEqual(report.weakPoints.map(p => [p.id, p.wrongCount]), [[a, 2], [b, 1], [c, 0]]);
assert.deepEqual(ids(report.newlyMastered), [questions[20].pointId]);
assert.deepEqual(report.byLesson, [{ lesson: 1, total: 4, correct: 1 }, { lesson: 2, total: 1, correct: 1 }]);
console.log('四态与分课统计、权重 8/5/2/1/4、无放回抽题、漏洞分层、按错次回炉、判分、清零与诊断通过');

const memory = new Map();
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
  removeItem: key => memory.delete(key)
};
const data = loadSave(storage);
assert.equal(data.version, 1);
assert.equal(Object.keys(data.settings).length, 12);
assert.deepEqual(data.drill, empty);
const old = { ...data };
delete old.drill;
writeSave(old, storage);
assert.deepEqual(parseImportJson(exportJson(old)), old);
assert.ok(!Object.hasOwn(old, 'drill'));
assert.deepEqual(loadSave(storage).drill, empty);
const errors = [
  null, [], {}, { points: [], wrong: {} }, { points: {}, wrong: null },
  ...[null, {}, stat(-1, 0, 0), stat(0, .1, 0), stat(0, 0, '0'), stat(0, 0, 0, '12-14')].map(x => ({
    points: { a: x },
    wrong: {}
  })),
  ...[null, {}, miss(-1), miss(1.2), miss(1, [day]), miss(0, '2026-1-2')].map(x => ({ points: {}, wrong: { b: x } }))
];
for (const drill of errors) {
  const invalid = { ...data, drill };
  assert.throws(() => parseImportJson(JSON.stringify(invalid)), /刷题/);
  assert.throws(() => exportJson(invalid), /刷题/);
}

const local = { ...data, drill: cleared, updatedAt: day + 'T09:00:00Z' };
const remote = { ...data, drill: again, updatedAt: day + 'T11:00:00Z' };
assert.deepEqual(parseImportJson(exportJson(local)), local);
for (const [x, y] of [[local, old], [old, local]]) assert.deepEqual(mergeSave(x, y).drill, cleared);
assert.deepEqual(mergeSave(old, old).drill, empty);
const left = {
  points: { a: stat(6, 0, 3, prior), b: stat(1, 2, 0), c: stat(2, 1, 1), d: mastered, e: weak },
  wrong: { a: miss(0), b: miss(2), c: miss(3, prior) }
};
const right = {
  points: { a: weak, b: stat(3, 0, 3, prior), c: stat(1, 2, 1), d: practicing, f: mastered },
  wrong: { a: miss(3, prior), b: miss(0), d: miss(1) }
};
const both = mergeSave({ ...local, drill: left }, { ...remote, drill: right });
assert.deepEqual(both.drill.points, { ...left.points, f: mastered });
assert.deepEqual(both.drill.wrong, { a: miss(0), b: miss(0), c: miss(3, prior), d: miss(1) });
const sameDay = applyDrillAnswer(again, q1, true, prior);
const changed = { ...local, drill: sameDay };
for (const [x, y] of [[changed, remote], [remote, changed]]) {
  assert.deepEqual(mergeSave(x, y).drill.wrong, again.wrong);
  assert.deepEqual(mergeSave(x, y, remote).drill, sameDay);
  assert.deepEqual(mergeSave(x, y, changed).drill, again);
}

// 两次模拟 Gist 同步。另一端仅改了设置，整份存档更新，但旧错题不能覆盖本机的清零。
globalThis.localStorage = storage;
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
globalThis.document = new EventTarget();
const settings = { ...data.settings, gistToken: 'test', gistId: 'test' };
writeSave({ ...remote, settings }, storage);
let cloud = { ...remote, settings: { ...settings } };
delete cloud.settings.gistToken;
globalThis.fetch = async (url, { method, body }) => {
  if (method === 'PATCH') cloud = JSON.parse(JSON.parse(body).files['jp_study_save.json'].content);
  const files = { 'jp_study_save.json': { content: JSON.stringify(cloud) } };
  return { ok: true, json: () => ({ id: 'test', files }) };
};
const sync = connectAutoSync({}, () => {});
assert.ok(await sync());
const baseline = () => JSON.parse(storage.getItem('jp_gist_base_v1'));
assert.deepEqual(baseline(), { settings: cloud.settings, records: {}, drill: again, sets: {} });
writeSave({ ...changed, settings }, storage);
cloud.settings.speechRate = .9;
assert.ok(await sync());
assert.deepEqual(baseline().drill, sameDay);
assert.deepEqual(cloud.drill, sameDay);
assert.equal(loadSave().settings.speechRate, .9);
console.log('版本 1、12 项设置、旧备份与新备份通过，拒绝 ' + errors.length + ' 种坏记录，三路合并和两次模拟同步清零通过');

// 从实际导航进入刷题页，用内存代替浏览器存储与网络。
class Control extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.className = '';
    this.isConnected = true;
  }

  append(...items) { this.children.push(...items); }

  replaceChildren(...items) { this.children = items; }

  get firstElementChild() { return this.children[0]; }

  hasChildNodes() { return this.children.length > 0; }

  setAttribute(name, value) { this[name] = String(value); }

  hasAttribute(name) { return Object.hasOwn(this, name); }

  removeAttribute(name) { delete this[name]; }

  click() { if (!this.disabled) this.onclick(); }

  focus() { document.activeElement = this; }

  closest(tag) { return this.tag === tag ? this : null; }

  querySelector(selector) {
    if (selector === '[aria-current]') return this.children.find(n => n.hasAttribute('aria-current'));
    if (selector === '[data-page="study"]') return this.children[0];
    return all(this, selector.slice(1))[0];
  }
}

const walk = node => [node, ...node.children.filter(n => n instanceof Control).flatMap(walk)];
const all = (node, name) => walk(node).filter(n => n.className.split(' ').includes(name));
const main = new Control('main');
const nav = new Control('nav');
const status = new Control('small');
const names = [...read('index.html').matchAll(/data-page="(\w+)"/g)].map(m => m[1]);
assert.deepEqual(names, ['study', 'decks', 'dict', 'drill', 'grammar', 'kana', 'settings']);
for (const page of names) nav.append(Object.assign(new Control('button'), { dataset: { page } }));
Object.assign(document, {
  createElement: tag => new Control(tag),
  createDocumentFragment: () => new Control('fragment'),
  activeElement: new Control('body'),
  querySelector: selector => ({ nav, '#app-main': main, '#cloud-status': status })[selector]
});
const modes = [['always', true, 1], ['hover', true, 1], ['quiz-hidden', true, 0], ['quiz-hidden', false, 1]];
for (const [mode, answering, count] of modes) {
  const span = rubyText('日本', 'にほん', mode, answering);
  assert.equal(span.lang, 'ja');
  assert.equal(walk(span).filter(n => n.tag === 'rt').length, count);
  if (mode === 'hover') assert.equal(all(span, 'on-hover').length, 1);
}

const requests = [];
globalThis.fetch = async url => {
  if (!(url instanceof URL)) return { status: 404 };
  const file = url.pathname.split('/data/')[1];
  if (file.startsWith('drills/')) requests.push(file);
  return { ok: true, json: () => JSON.parse(readFileSync(url)) };
};

const spoken = [];
globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
globalThis.speechSynthesis = { speak: u => spoken.push(u.text) };
Object.assign(data.settings, { enableAnimeMedia: false, enableSound: false });
writeSave(data);
await import('../src/app.js');
await flush();

const find = name => main.querySelector('.' + name);
const button = label => walk(main).find(n => n.tag === 'button' && n.textContent === label);
const press = key => window.dispatchEvent(Object.assign(new Event('keydown'), { key }));
const refresh = () => window.dispatchEvent(Object.assign(new Event('storage'), { key: saveKey }));
assert.ok(find('study'));
assert.deepEqual(requests, []);

const click = new Event('click');
Object.defineProperty(click, 'target', { value: nav.children[3] });
nav.dispatchEvent(click);
await flush();
assert.deepEqual(requests, ['drills/manifest.json', 'drills/biaori-1.json']);
assert.equal(all(main, 'drill-point').length, 32);
assert.equal(find('drill-map').tag, 'details');

button('第 1 单元').click();
assert.match(find('drill-stats').firstElementChild.textContent, /80 题/);
all(main, 'lesson-chip')[7].click();
assert.match(find('drill-stats').firstElementChild.textContent, /100 题/);
button('🔊').click();
assert.equal(spoken.at(-1), points[0].examples[0].jp);
button('狂练 20 题').click();
assert.match(find('controls').firstElementChild.textContent, /1 \/ 20/);
button('退出本轮').click();

const original = Math.random;
Math.random = random;
button('只刷本考点').click();
const card = find('drill-card');
assert.match(find('controls').firstElementChild.textContent, /1 \/ 5/);
assert.ok(!find('drill-feedback'));
const latest = loadSave();
latest.settings.speechRate = .8;
writeSave(latest);
refresh();
assert.equal(find('drill-card'), card);
press('1');
assert.ok(find('drill-miss'));
assert.equal(loadSave().settings.speechRate, .8);
assert.deepEqual(loadSave().studyDays, [localDate(new Date())]);
assert.equal(loadSave().drill.wrong[q1.id].wrongCount, 1);
press(' ');
assert.equal(spoken.at(-1), q1.fullJp);
press('Enter');
assert.match(find('controls').firstElementChild.textContent, /句型变形/);
press('4');
press('Enter');
press('2');
press('Enter');

const tiles = find('order-tiles').children;
const slots = find('order-slots');
assert.ok(button('检查答案').disabled);
tiles[0].click();
assert.ok(tiles[0].disabled);
slots.firstElementChild.click();
assert.ok(!tiles[0].disabled);
tiles[1].ondragstart({ dataTransfer: { setData() {} } });
slots.ondrop({ preventDefault() {} });
assert.ok(tiles[1].disabled);
button('退格').click();
assert.ok(!tiles[1].disabled);
tiles[2].click();
button('清空').click();
assert.ok(tiles.every(tile => !tile.disabled));
tiles.forEach(tile => tile.click());
button('检查答案').click();
assert.ok(find('drill-feedback'));
press('Enter');
press('3');
button('查看本轮诊断').click();
assert.ok(find('drill-summary'));
button('专刷这些漏洞考点').click();
assert.match(find('controls').firstElementChild.textContent, /1 \/ 5/);
button('退出本轮').click();
assert.ok(find('weak'));
assert.ok(!find('drill-modes').children[3].disabled);
button('全部课次').click();
writeSave({ ...data, drill: { points: {}, wrong } });
refresh();
button('错题回炉（23 题）').click();
assert.match(find('controls').firstElementChild.textContent, /1 \/ 20/);
button('退出本轮').click();

for (const prompt of [true, false]) {
  const q = questions.find(item => item.type === 'dialogue' && Boolean(item.prompt) === prompt);
  writeSave({ ...data, drill: { points: {}, wrong: { [q.id]: miss(1) } } });
  refresh();
  button('错题回炉（1 题）').click();
  assert.equal(find('drill-scene').textContent, q.hint);
  assert.equal(Boolean(button('🔊')), prompt);
  const number = (q.choices.indexOf(q.answer) + 3) % 4 + 1;
  press(String(number));
  assert.ok(find('feedback'));
  assert.equal(loadSave().drill.wrong[q.id].wrongCount, 0);
  press('Enter');
  button('返回刷题首页').click();
  assert.ok(button('错题回炉（0 题）').disabled);
}
Math.random = original;
console.log('首次学习题库请求 0，进入刷题后 2，选课、单点 5 题、回炉 23 取 20、四题型、逐题保存与后台刷新通过');
console.log('v1.6.0 自检全部通过');
