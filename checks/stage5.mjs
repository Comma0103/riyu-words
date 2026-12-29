import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSessionBatch } from '../src/quiz.js';
import { getActiveQuestions } from '../src/questions/index.js';
import { fetchAnimeList, fetchAnimeMedia, prefetchMedia } from '../src/media.js';
import { loadSave, parseImportJson, saveSave } from '../src/store.js';
import {
  answerStep, continueStep, createSession, dailyTotals, extraWords, pendingPool, startGroup
} from '../src/session.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(join(root, file), 'utf8');
const json = file => JSON.parse(read(file));
const manifest = json('data/manifest.json');
const upper = json(manifest.find(d => d.id === 'biaori-1').file);
const lower = json(manifest.find(d => d.id === 'biaori-2').file);
const acg = json(manifest.find(d => d.id === 'acg-core').file);
const owner = id => manifest.find(d => id.startsWith(d.id.replaceAll('-', '') + '_'))?.id;
const lines = [];

function visit(dir) {
  for (const item of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (item.name === '.git') continue;
    assert.notEqual(item.name, 'node_modules');
    const file = join(dir, item.name);
    if (item.isDirectory()) visit(file);
    else if (/\.(?:html|css|m?js|py)$/.test(file)) {
      const code = read(file).trimEnd().split(/\r?\n/);
      const limit = lineLimit(file);
      assert.ok(code.length <= limit && code.every(line => [...line].length <= MAX_LINE_WIDTH), file);
      lines.push(code.length);
    }
  }
}

visit('');
assert.deepEqual(json('package.json'), { private: true, type: 'module' });
assert.equal(json('manifest.webmanifest').short_name, '日雨单词');
console.log(`代码 ${lines.length} 个文件，最长 ${Math.max(...lines)} 行，单行不超 ${MAX_LINE_WIDTH} 字符，第三方依赖 0 个`);

const memory = new Map();
const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
let data = loadSave(storage);
assert.equal(data.session, null);
assert.equal(data.settings.enableSound, true);

const legacy = { ...data };
delete legacy.session;
assert.deepEqual(parseImportJson(JSON.stringify(legacy)), legacy);
assert.throws(() => parseImportJson(JSON.stringify({ ...legacy, session: {} })));

data.settings.dailyNewLimit = 5;
const today = '2026-12-01';
let s = createSession(upper, data, today, owner);
const active = word => getActiveQuestions(word, data.settings);
startGroup(s, upper, active);
assert.deepEqual(s.queue.slice(0, 5).map(q => q.wordId), s.group);
assert.ok(s.queue.slice(0, 5).every(q => q.firstMeet && q.questionId === 'jp-to-cn'));
assert.deepEqual(s.queue.slice(5).map(q => q.wordId), s.group);
assert.ok(s.queue.slice(5).every(q => !q.firstMeet && q.questionId !== 'jp-to-cn'));
const only = buildSessionBatch(upper, w => active(w).filter(q => q.id === 'jp-to-cn'));
assert.ok(only.every(step => step.question.id === 'jp-to-cn'));

function reload() {
  data.session = s;
  saveSave(data, storage);
  data = loadSave(storage);
  const backup = parseImportJson(JSON.stringify(data));
  assert.deepEqual(backup.session, s);
  s = backup.session;
}

function answer(correct) {
  const record = answerStep(s, data.records, correct);
  if (record) data.records[record.wordId] = record;
  assert.equal(s.revealed, correct);
}

const first = s.queue[0];
answer(false);
continueStep(s);
assert.deepEqual(s.queue.at(-1), first);
assert.equal(s.queue[0].wordId, s.group[1]);

reload();
answer(true);
reload();
continueStep(s);
for (let i = 0; i < 3; i++) {
  answer(true);
  continueStep(s);
}

const practice = s.queue[0];
answer(false);
continueStep(s);
assert.deepEqual(s.queue.at(-1), practice);
while (s.queue.length) {
  answer(true);
  continueStep(s);
}

assert.equal(s.done.new, 5);
assert.deepEqual(dailyTotals(s), { new: 5, review: 0 });
assert.equal(data.records[first.wordId].wrongCount, 2);
assert.deepEqual(extraWords(upper, data.records, 0), upper.slice(5, 10).map(w => w.id));
console.log('5 道初见 + 5 道巩固，两轮错题均留到组尾；第 2 词题面、选项和揭晓均可恢复；加餐取随后 5 词');

const record = (w, stage) => ({
  wordId: w.id,
  stage,
  lastDate: '2026-11-29',
  nextDate: today,
  wrongCount: 0,
  slashed: false
});

data.records = Object.fromEntries([record(upper[0], 1), record(lower[0], 3), record(acg[0], 6)]
  .map(r => [r.wordId, r]));
s = createSession(upper, data, today, owner);
const books = new Map([['biaori-1', upper], ['biaori-2', lower], ['acg-core', acg]]);
const needed = [];
for (const expected of ['review', 'review', 'spot']) {
  const id = owner(s[pendingPool(s)][0]);
  needed.push(id);
  startGroup(s, books.get(id), active);
  assert.equal(s.kind, expected);
  assert.equal(s.queue.length, 1);
  answer(true);
  continueStep(s);
}
assert.deepEqual(needed, [...books.keys()]);
console.log('当前册、跨册到期词、跨册熟词抽查按顺序取词，各组只需一本词书');

const api = globalThis.fetch;
const timer = globalThis.setTimeout;
const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const key = 'jp_media_cache_v1';
try {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  storage.setItem(key, JSON.stringify(Array.from({ length: 300 }, (_, i) => [String(i), []])));
  let requests = 0;
  let timeout;
  globalThis.setTimeout = (fn, ms, ...args) => {
    timeout = ms;
    return timer(fn, ms, ...args);
  };

  const word = { kanji: '预取测试词' };
  globalThis.fetch = async url => {
    if (url.hostname !== 'apiv2.immersionkit.com') return { ok: false };
    requests++;
    const examples = Array.from({ length: 6 }, (_, i) => ({
      image: 'https://example.test/' + i,
      sound: 'https://example.test/audio',
      sentence: '例文',
      title: '番組'
    }));
    return { ok: true, json: async () => ({ examples: [null, {}, ...examples] }) };
  };

  await prefetchMedia([word, word], data.settings);
  const list = await fetchAnimeList(word.kanji, data.settings);
  assert.equal(list.length, 5);
  assert.deepEqual(await fetchAnimeMedia(word.kanji, data.settings), list[0]);
  assert.equal(timeout, 8000);

  const rows = JSON.parse(storage.getItem(key));
  assert.equal(rows.length, 300);
  assert.equal(rows[0][0], '1');
  const reloaded = await import('../src/media.js?reopen');
  assert.deepEqual(await reloaded.fetchAnimeList(word.kanji, data.settings), list);
  assert.deepEqual(await fetchAnimeList('关闭', { enableAnimeMedia: false }), []);
  assert.equal(requests, 1);

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
  const offlineCache = await import('../src/media.js?memory');
  await offlineCache.fetchAnimeList('内存', data.settings);
  assert.deepEqual(await offlineCache.fetchAnimeList('内存', data.settings), list);
  assert.equal(requests, 2);

  globalThis.fetch = async () => { throw new Error('离线'); };
  assert.deepEqual(await fetchAnimeList('离线', data.settings), []);
  globalThis.setTimeout = fn => timer(fn, 0);
  globalThis.fetch = (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  });
  assert.deepEqual(await fetchAnimeList('超时', data.settings), []);
  console.log('动漫图例：超时 8000ms，每词最多 5 条，重复预取只请求 1 次；重开命中缓存，超过 300 词淘汰最早项');
} finally {
  globalThis.fetch = api;
  globalThis.setTimeout = timer;
  if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
  else delete globalThis.localStorage;
}
console.log('阶段 5 自检全部通过');
