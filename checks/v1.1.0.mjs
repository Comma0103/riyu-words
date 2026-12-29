import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { mock } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { connectAutoSync } from '../src/autoSync.js';
import { addReview, canAddReview, searchWords, slashWord } from '../src/dictionary.js';
import { clearWrongAnswer } from '../src/exam.js';
import { localDate, shiftDate } from '../src/scheduler.js';
import { createSession } from '../src/session.js';
import { loadSave, saveSave, writeSave } from '../src/store.js';
import { mergeSave, syncWithGist } from '../src/sync.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const json = path => JSON.parse(read(path));
const files = readdirSync(root, { recursive: true }).filter(path => !path.startsWith('.git/'));
assert.ok(!files.includes('node_modules'));
assert.deepEqual(json('package.json'), { private: true, type: 'module' });
const sizes = files.filter(path => /\.(html|css|m?js|py)$/.test(path)).map(path => {
  const lines = read(path).trimEnd().split(/\r?\n/);
  const limit = lineLimit(path);
  assert.ok(lines.length <= limit && lines.every(line => [...line].length <= MAX_LINE_WIDTH), path);
  return lines.length;
});
console.log(`${sizes.length} 个代码文件，最长 ${Math.max(...sizes)} 行，行宽与零依赖通过`);

const decks = json('data/manifest.json');
const words = decks.flatMap(d => json(d.file));
for (const [query, field] of [['書く', 'kanji'], ['かく', 'kana'], ['毕业典礼', 'meaningCn']]) {
  assert.ok(searchWords(query, words).matches.some(({ word }) => word[field].includes(query)));
}

const [hit] = searchWords('書かれる', words).matches;
assert.ok(hit.word.kanji === '書く' && hit.form.matchedForms.includes('受身形'));
assert.ok(searchWords('い', words).matches.length === 20);
const id = hit.word.id;

const memory = new Map();
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
  removeItem: key => memory.delete(key)
};
globalThis.window = new EventTarget();
window.localStorage = storage;
globalThis.document = new EventTarget();

const now = Date.parse('2026-12-01T10:00:00Z');
mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
const day = localDate(new Date());
const yesterday = shiftDate(day, -1);

const data = loadSave();
const owner = () => hit.word.deckId;
const entries = [hit.word];
const other = {
  wordId: 'x',
  lastDate: day,
  nextDate: day,
  lastStudyKind: 'review',
  stage: 2,
  slashed: false,
  wrongCount: 2
};
data.records.x = other;
data.settings.dailyReviewCap = 1;
data.session = createSession(entries, data, day, owner);
assert.deepEqual(data.session.fresh, [id]);
assert.ok(addReview(data, hit.word, day, entries, owner));
assert.deepEqual(data.session.review, [id]);
assert.deepEqual(data.session.fresh, []);
assert.equal(data.records[id].lastDate, yesterday);
assert.equal(data.records[id].nextDate, day);

data.session.group.push(id);
data.session.review.pop();
assert.equal(canAddReview(data.session, id, day), false);
assert.equal(addReview(data, hit.word, day, entries, owner), false);

slashWord(data, id, day);
assert.equal(data.records[id].slashed, true);
data.session = null;
assert.ok(addReview(data, hit.word, day, entries, owner));
assert.deepEqual(data.session.review, [id]);
assert.equal(data.records[id].slashed, false);

writeSave(data);
clearWrongAnswer('x');
assert.deepEqual(loadSave().records.x, { ...other, wrongCount: 0 });
console.log('跨册汉字、假名、中文和受身形检索，移出新词池、满额加练、组内保护和错题清零通过');

const base = loadSave();
base.settings.gistId = 'abc';
base.records.x = { ...other, stage: 6, slashed: true };

const a = structuredClone(base);
a.settings.gistToken = 'only-on-this-device';
a.records.x = { ...other, stage: 1, wrongCount: 0 };
a.records.y = { ...other, wordId: 'y' };
a.studyDays = [yesterday];

const b = structuredClone(base);
b.updatedAt = new Date(now + 1000).toISOString();
b.records.z = { ...other, wordId: 'z' };
b.studyDays = [day];
b.session.fresh.push('y');

const merged = mergeSave(a, b, base);
assert.deepEqual(merged.records.x, a.records.x);
assert.deepEqual(merged.studyDays, [yesterday, day]);
assert.ok(merged.records.y && merged.records.z && !merged.session.fresh.includes('y'));
assert.equal(merged.settings.gistToken, a.settings.gistToken);
assert.deepEqual(mergeSave(a, b).records.x, b.records.x);

b.records.x = { ...a.records.x, wrongCount: 2 };
assert.deepEqual(mergeSave(a, b, base).records.x, b.records.x);
a.updatedAt = new Date(now + 2000).toISOString();
assert.equal(mergeSave(a, b, base).records.x.wrongCount, 0);
b.records.x.stage++;
assert.equal(mergeSave(a, b, base).records.x.stage, b.records.x.stage);
b.records.x.lastDate = yesterday;
assert.deepEqual(mergeSave(a, b, base).records.x, a.records.x);
console.log('两端独有记录与日期保留，单端恢复、同词日期、斩词、阶梯和清零冲突通过');

const calls = [];
const filename = 'jp_study_save.json';
let remote;
let offline = false;
let duringGet;

globalThis.fetch = async (url, opts) => {
  calls.push([opts.method, opts.keepalive]);
  if (offline) throw new TypeError('离线');
  if (url.endsWith('?per_page=30')) {
    const gists = [{ id: 'other', files: {} }, { id: 'abc', files: { [filename]: {} } }];
    return Response.json(remote ? gists : []);
  }
  if (opts.method === 'GET') {
    assert.ok(url.endsWith('/abc'));
    duringGet?.();
    return Response.json({ files: { [filename]: { content: JSON.stringify(remote) } } });
  }
  const body = JSON.parse(opts.body);
  if (opts.method === 'POST') assert.equal(body.public, false);
  assert.ok(!opts.body.includes(a.settings.gistToken) && !opts.body.includes('gistToken'));
  remote = JSON.parse(body.files[filename].content);
  return Response.json({ id: 'abc' });
};

a.settings.gistId = '';
assert.ok((await syncWithGist(a)).pushed);
assert.deepEqual(calls.splice(0).map(c => c[0]), ['GET', 'POST']);

writeSave(a);
const status = {};
const connect = () => connectAutoSync(status, () => {});
connect();
await settle();
assert.deepEqual(calls.splice(0).map(c => c[0]), ['GET', 'GET']);
assert.equal(loadSave().settings.gistId, 'abc');

const focus = () => window.dispatchEvent(new Event('focus'));
mock.timers.tick(29999);
focus();
assert.equal(calls.length, 0);
mock.timers.tick(1);
focus();
await settle();
assert.deepEqual(calls.splice(0).map(c => c[0]), ['GET']);

const edit = n => {
  const local = loadSave();
  local.settings.dailyNewLimit = n;
  saveSave(local);
};

edit(7);
mock.timers.tick(4999);
edit(8);
mock.timers.tick(4999);
assert.equal(calls.length, 0);
mock.timers.tick(1);
await settle();
assert.deepEqual(calls.splice(0).map(c => c[0]), ['GET', 'PATCH']);
assert.equal(remote.settings.dailyNewLimit, 8);

edit(9);
remote.records.z = b.records.z;
const hide = () => window.dispatchEvent(new Event('pagehide'));
hide();
await settle();
assert.deepEqual(calls.splice(0), [['GET', true], ['PATCH', true]]);
assert.deepEqual(loadSave().records.z, remote.records.z);

edit(10);
offline = true;
hide();
await settle();
assert.ok(storage.getItem('jp_gist_pending'));
calls.length = 0;

offline = false;
window = new EventTarget();
window.localStorage = storage;
connect();
await settle();
assert.deepEqual(calls.splice(0).map(c => c[0]), ['GET', 'PATCH']);
assert.equal(storage.getItem('jp_gist_pending'), null);

edit(11);
duringGet = () => edit(12);
hide();
await settle();
assert.equal(loadSave().settings.dailyNewLimit, 12);
assert.ok(storage.getItem('jp_gist_pending'));
duringGet = null;
mock.timers.tick(5000);
await settle();
assert.equal(remote.settings.dailyNewLimit, 12);

const large = loadSave();
for (let i = 0; i < 450; i++) large.records[i] = { ...other, wordId: String(i) };
saveSave(large);
calls.length = 0;
hide();
await settle();
assert.deepEqual(calls.splice(0), [['GET', true]]);
assert.ok(storage.getItem('jp_gist_pending'));

mock.timers.reset();
console.log('Gist 私有新建、自动识别、30 秒节流、5 秒防抖、关页先拉后传、重开补传及请求期间答题通过');
console.log('v1.1.0 自检全部通过');
