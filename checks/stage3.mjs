import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyReviewResult, buildDailyPlan, shiftDate, streak } from '../src/scheduler.js';
import { buildReminderIcs, pullGist, pushGist } from '../src/sync.js';
import { loadSave } from '../src/store.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(join(root, file), 'utf8');
let codeCount = 0;
let longest = 0;

function inspect(folder) {
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    assert.notEqual(entry.name, 'node_modules');
    const file = join(folder, entry.name);
    if (entry.isDirectory()) inspect(file);
    else if (/\.(m?js|css|html|py)$/.test(file)) {
      const lines = read(file).trimEnd().split(/\r?\n/);
      const limit = lineLimit(file);
      assert.ok(lines.length <= limit, file + ' 超过 ' + limit + ' 行');
      assert.ok(lines.every(line => [...line].length <= MAX_LINE_WIDTH), file + ' 行过长');
      longest = Math.max(longest, lines.length);
      codeCount++;
    }
  }
}

inspect('');
assert.deepEqual(JSON.parse(read('package.json')), { private: true, type: 'module' });
console.log(`代码 ${codeCount} 个文件，最长 ${longest} 行，第三方依赖 0 个`);

const data = loadSave({ getItem: () => null });
const settings = { ...data.settings, dailyNewLimit: 10 };
const words = Array.from({ length: 120 }, (_, i) => ({ id: String(i), lesson: 1, deckId: 'biaori-1' }));
const today = '2026-12-31';
const tomorrow = '2027-01-01';
const records = {};

function plan(day, options = settings) {
  return buildDailyPlan(words, records, options, day);
}

for (const word of plan(today).fresh) records[word.id] = applyReviewResult(null, word.id, true, today);
assert.equal(Object.keys(records).length, 10);
assert.equal(plan(today).fresh.length, 0);
assert.deepEqual(plan(tomorrow).review, words.slice(0, 10));

let record = null;
let day = today;
for (const [i, gap] of [1, 2, 4, 7, 15, 30].entries()) {
  record = applyReviewResult(record, 'a', true, day);
  assert.equal(record.stage, i + 1);
  assert.equal(record.nextDate, shiftDate(day, gap));
  day = record.nextDate;
}
assert.equal(shiftDate('2024-02-28', 1), '2024-02-29');
assert.equal(streak(['2026-12-30', today], tomorrow), 2);
console.log('首日学 10 词，次日优先复习 10 词；连续答对间隔为 1、2、4、7、15、30 天');

for (const word of words.slice(0, 115)) {
  const i = Number(word.id);
  let stage = i < 90 ? 3 : 1;
  if (i >= 100) stage = 6;
  records[word.id] = {
    wordId: word.id,
    stage,
    slashed: i >= 110,
    wrongCount: 0,
    lastDate: today,
    nextDate: tomorrow,
    lastStudyKind: 'review'
  };
}

const daily = plan(tomorrow);
assert.equal(daily.review.length, 60);
assert.deepEqual(daily.review.slice(0, 10), words.slice(90, 100));
assert.equal(new Set(daily.spot).size, 5);

for (const word of daily.review) {
  records[word.id] = applyReviewResult(records[word.id], word.id, true, tomorrow);
}
for (const word of daily.spot) {
  records[word.id] = applyReviewResult(records[word.id], word.id, false, tomorrow, 'spot');
  const failed = records[word.id];
  assert.equal(failed.stage, 2);
  assert.equal(failed.slashed, false);
  assert.equal(failed.wrongCount, 1);
  assert.equal(failed.nextDate, '2027-01-02');
  assert.deepEqual(applyReviewResult(failed, word.id, true, tomorrow, 'spot'), failed);
}

assert.equal(plan(tomorrow).review.length, 0);
assert.equal(plan(tomorrow).spot.length, 0);
assert.ok(daily.spot.every(w => plan('2027-01-02').review.includes(w)));
const slashed = { ...record, slashed: true, lastDate: today };
assert.equal(applyReviewResult(slashed, 'a', false, tomorrow).slashed, false);

const oldSave = { ...records, old: { ...records['0'], lastDate: tomorrow, lastStudyKind: undefined } };
const crossDeck = [{ id: 'next', deckId: 'acg-core', lesson: 2 }];
const other = { ...settings, currentDeckId: 'acg-core', dailyNewLimit: 1 };
assert.equal(buildDailyPlan(crossDeck, oldSave, other, tomorrow).fresh.length, 0);
assert.equal(buildDailyPlan(crossDeck, {}, { ...other, currentLesson: 1 }, tomorrow).fresh.length, 0);
console.log('100 个到期词取 60 个，优先保留 10 个；熟词抽 5 个，错后退到第 2 阶，次日复习');
console.log('刷新后的复习和抽查剩余名额均为 0；切书、课次筛选和旧记录计数通过');

const calendar = buildReminderIcs(7, 5);
assert.ok(calendar.startsWith('BEGIN:VCALENDAR\r\n'));
assert.match(calendar, /DTSTART:\d{8}T070500\r\n/);
assert.ok(calendar.includes('RRULE:FREQ=DAILY\r\n'));
assert.ok(calendar.includes('BEGIN:VALARM\r\n'));
console.log('日历含 07:05 本地时间、每日重复和闹钟');

const manifest = JSON.parse(read('manifest.webmanifest'));
assert.ok(['standalone', 'fullscreen'].includes(manifest.display));
for (const icon of manifest.icons) {
  const bytes = readFileSync(join(root, icon.src));
  assert.equal(icon.sizes, bytes.readUInt32BE(16) + 'x' + bytes.readUInt32BE(20));
}
const calls = [];
const originalFetch = globalThis.fetch;
try {
  data.settings.gistToken = 'test-local-only';
  const content = JSON.stringify(data);
  globalThis.fetch = async (url, options) => {
    calls.push({ url, ...options });
    return Response.json({ id: 'abc', files: { 'jp_study_save.json': { content } } });
  };
  assert.equal(await pushGist('test-only', '', data), 'abc');
  assert.equal(await pushGist('test-only', 'abc', data), 'abc');
  assert.deepEqual(await pullGist('test-only', 'abc'), data);
  assert.deepEqual(calls.map(call => call.method), ['POST', 'PATCH', 'GET']);
  assert.deepEqual(calls.map(call => call.url.split('/').at(-1)), ['gists', 'abc', 'abc']);
  assert.equal(JSON.parse(calls[0].body).public, false);
  assert.ok(!calls[0].body.includes('test-local-only'));
} finally {
  globalThis.fetch = originalFetch;
}
console.log('桌面清单图标尺寸正确；模拟 Gist 新建、更新、拉取通过，上传内容不含 Token');
console.log('阶段 3 自检全部通过');
