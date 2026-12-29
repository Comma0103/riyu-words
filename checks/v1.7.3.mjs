import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { connectAutoSync } from '../src/autoSync.js';
import { createEquivalents } from '../src/equivalents.js';
import { cloudSettings, mergeSave } from '../src/gistMerge.js';
import { loadRecoveryPoints } from '../src/recovery.js';
import { localDate, shiftDate } from '../src/scheduler.js';
import {
  answerStep, continueStep, createSession, dailyTotals, extraWords, resumeSession, startGroup
} from '../src/session.js';
import { loadSave, saveSave, writeSave } from '../src/store.js';

const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const files = readdirSync(root, { recursive: true }).filter(file => !file.startsWith('.git/'));
assert.ok(!files.includes('node_modules'));
assert.deepEqual(JSON.parse(read('package.json')), { private: true, type: 'module' });
let lines = 0;
let width = 0;
for (const file of files.filter(path => /\.(html|css|m?js|py)$/.test(path))) {
  const code = read(file).trimEnd().split(/\r?\n/);
  if (file === 'style.css') continue;
  lines = Math.max(lines, code.length);
  width = Math.max(width, ...code.map(line => [...line].length));
  assert.ok(lines <= 550 && width <= 120, file);
}
const css = read('style.css').trimEnd().split(/\r?\n/);
assert.ok(css.length <= 1200 && css.every(line => [...line].length <= 120 && !/;.*;/.test(line)));
for (const file of ['src/gistMerge.js', 'src/session.js']) {
  assert.doesNotMatch(read(file), /\b(window|document|localStorage|fetch)\b/);
}
console.log('源码最长', lines, '行，行宽', width, '，CSS', css.length, '行，纯规则与零依赖通过');

function memory() {
  const items = new Map();
  return {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key)
  };
}

const words = JSON.parse(read('data/decks/biaori-1.json'));
const groups = createEquivalents(JSON.parse(read('data/equivalents.json')));
const owner = () => 'biaori-1';
const day = localDate(new Date());
const tomorrow = shiftDate(day, 1);
const fresh = data => createSession(words, data, day, owner, groups);
const resume = data => resumeSession(words, data, day, owner, groups);
const clone = structuredClone;
const blank = loadSave(memory());
Object.assign(blank.settings, {
  gistToken: 'local-test',
  gistId: 'abc',
  dailyNewLimit: 30,
  dailyReviewCap: 70,
  enableSound: false,
  enableAnimeMedia: false
});

function record(wordId, lastStudyKind) {
  return { wordId, lastStudyKind, lastDate: day, nextDate: tomorrow, stage: 1, wrongCount: 0, slashed: false };
}

function group(s) {
  startGroup(s, words, () => [{ id: 'jp-to-cn' }, { id: 'cn-to-jp' }]);
}

function step(data, correct = true, slash = false) {
  const s = data.session;
  if (s.revealed === null || slash) {
    const result = answerStep(s, data.records, correct, slash, groups);
    if (result) data.records[result.wordId] = result;
  } else {
    continueStep(s, groups);
  }
  if (!s.queue.length && !s.review.length && !s.spot.length && !s.fresh.length) data.session = null;
  data.updatedAt = new Date(Date.parse(data.updatedAt) + 1).toISOString();
}

function finish(data, stopAtReveal = false) {
  const copy = clone(data);
  for (let i = 0; i < 30 && copy.session; i++) {
    if (stopAtReveal && copy.session.queue.length === 1 && copy.session.revealed) break;
    step(copy);
  }
  return copy;
}

const last = clone(blank);
last.studyDays = [day];
const seen = new Set();
for (const { id } of words) {
  const key = groups.groupOf(id)[0];
  if (seen.has(key)) continue;
  last.records[id] = record(id, seen.size < 70 ? 'review' : 'new');
  seen.add(key);
  if (seen.size === 95) break;
}
last.session = fresh(last);
group(last.session);
assert.deepEqual(last.session.done, { new: 25, review: 70 });
assert.equal(last.session.queue.length, 10);
const seven = clone(last);
for (let i = 0; i < 6; i++) step(seven);
assert.equal(seven.session.queue.length, 7);
assert.equal(new Set(seven.session.queue.map(q => q.wordId)).size, 5);
const reveal = finish(seven, true);
const done = finish(reveal);
assert.equal(done.session, null);
assert.deepEqual(fresh(done).done, { new: 30, review: 70 });

const baselineKey = 'jp_gist_session_base_v1';
const main = 'jp_study_save.json';
const tokenFree = data => ({ ...clone(data), settings: cloudSettings(data.settings) });
const calls = [];
let cloud;
let duringGet;
globalThis.fetch = async (url, { method, body }) => {
  calls.push(method);
  if (method === 'GET') duringGet?.();
  if (method === 'PATCH') cloud = JSON.parse(JSON.parse(body).files[main].content);
  return Response.json({ id: url.split('/').at(-1), files: { [main]: { content: JSON.stringify(cloud) } } });
};

async function connect(local, remote = local, store = memory()) {
  globalThis.window = Object.assign(new EventTarget(), { localStorage: store });
  globalThis.document = new EventTarget();
  cloud = tokenFree(remote);
  calls.length = 0;
  writeSave(local);
  const status = {};
  const sync = connectAutoSync(status, () => {}, async () => groups);
  assert.ok(await sync.initial, status.textContent);
  return { sync, status, store };
}

const baseline = store => JSON.parse(store.getItem(baselineKey));
const pending = store => store.getItem('jp_gist_pending');

const desktop = await connect(seven);
saveSave(clone(done));
for (let i = 0; i < 2; i++) {
  assert.ok(await desktop.sync());
  assert.equal(loadSave().session, null, '背完后同步不能恢复旧的 7 题');
  assert.equal(cloud.session, null);
  assert.equal(desktop.status.textContent, '已同步');
}
assert.deepEqual(calls, ['GET', 'GET', 'PATCH', 'GET']);
assert.deepEqual(loadRecoveryPoints(desktop.store), []);
assert.deepEqual(baseline(desktop.store), { gistId: 'abc', session: null });
assert.ok(!('session' in JSON.parse(desktop.store.getItem('jp_gist_base_v1'))));

const phone = clone(seven);
phone.settings.speechRate = .75;
phone.updatedAt = new Date(Date.parse(done.updatedAt) + 1000).toISOString();
for (const old of [seven, phone, reveal]) {
  for (const [local, remote] of [[done, old], [old, done]]) {
    assert.equal(mergeSave(local, remote).session, null);
  }
}
const quiet = clone(blank);
quiet.settings.speechRate = .75;
quiet.updatedAt = phone.updatedAt;
quiet.studyDays = [shiftDate(day, -1)];
assert.deepEqual(mergeSave(quiet, seven).session, seven.session);
assert.equal(mergeSave(phone, done).settings.speechRate, .75);
console.log('70 复习 + 25 新词剩 7 题 → 30/30，连续同步 2 次只上传 1 次，多余还原点 0，旧手机改语速通过');

const paused = await connect(reveal);
assert.equal(loadSave().session.revealed, true);
assert.equal(resume(reveal), reveal.session);
saveSave(clone(done));
assert.ok(await paused.sync());
assert.equal(cloud.session, null);

duringGet = () => saveSave(clone(done));
const closing = await connect(reveal);
duringGet = null;
assert.equal(loadSave().session, null);
assert.ok(pending(closing.store));
assert.deepEqual(baseline(closing.store).session, reveal.session);
assert.ok(await closing.sync());
assert.equal(cloud.session, null);
assert.equal(pending(closing.store), null);
assert.deepEqual(loadRecoveryPoints(closing.store), []);

const extra = clone(done);
extra.session = fresh(extra);
extra.session.fresh = extraWords(words, extra.records, 0, groups);
group(extra.session);
step(extra);
step(extra);
assert.deepEqual(extra.records, done.records);
const meal = await connect(done);
saveSave(clone(extra));
assert.ok(await meal.sync());
assert.deepEqual(cloud.session, extra.session);
assert.deepEqual(loadSave().session, extra.session);
const more = clone(extra);
for (let i = 0; i < 10; i++) step(more);
saveSave(more);
assert.ok(await meal.sync());
assert.equal(cloud.session.done.new, 31);
saveSave(finish(more));
assert.ok(await meal.sync());
assert.equal(cloud.session, null);
assert.equal(fresh(loadSave()).done.new, 35);
assert.equal(dailyTotals(resume(loadSave()), groups).new, 35);
console.log('末题揭晓后同步、在途点继续并补推、刚点加餐无新增记录和加餐结束 35/35 通过');

const stale = clone(done);
stale.session = clone(seven.session);
stale.session.mistakes = { [stale.session.queue[0].wordId]: 1 };
const repaired = resume(stale);
assert.deepEqual(repaired.queue, []);
assert.deepEqual(repaired.mistakes, {});
assert.deepEqual(dailyTotals(repaired, groups), { new: 30, review: 70 });
const slashed = clone(reveal);
slashed.session.revealed = null;
step(slashed, true, true);
assert.equal(mergeSave(slashed, seven).session, null);

const wrongNew = clone(extra);
while (wrongNew.session.queue.length > 1) step(wrongNew);
step(wrongNew, false);
assert.equal(wrongNew.session.revealed, false);
assert.deepEqual(mergeSave(wrongNew, done).session, wrongNew.session);
assert.equal(resume(wrongNew), wrongNew.session);
const late = await connect(wrongNew, done);
assert.equal(cloud.session.revealed, false);
step(wrongNew);
step(wrongNew);
assert.equal(wrongNew.session.revealed, true);
saveSave(wrongNew);
assert.ok(await late.sync());
assert.equal(cloud.session.done.new, 35);
step(wrongNew);
saveSave(wrongNew);
assert.ok(await late.sync());
assert.equal(cloud.session, null);

function finalReview(kind) {
  const data = clone(done);
  const id = words[200].id;
  data.records[id] = { ...record(id, kind), lastDate: shiftDate(day, -2), nextDate: day, stage: 3 };
  if (kind === 'spot') data.records[id].stage = 6;
  data.settings.dailyReviewCap = 71;
  data.session = fresh(data);
  group(data.session);
  assert.equal(data.session.kind, kind);
  return data;
}

const review = finalReview('review');
const retryId = review.session.queue[0].wordId;
const reviewSync = await connect(review);
step(review, false);
assert.equal(review.records[retryId].nextDate, tomorrow);
assert.equal(resume(review), review.session);
saveSave(review);
assert.ok(await reviewSync.sync());
assert.equal(cloud.session.revealed, false);
step(review);
assert.equal(resume(review), review.session);
saveSave(review);
assert.ok(await reviewSync.sync());
assert.equal(cloud.session.queue.length, 1);
const wrong = clone(review);
step(review);
assert.deepEqual(review.records, wrong.records);
assert.equal(resume(review), review.session);
saveSave(review);
assert.ok(await reviewSync.sync());
assert.equal(cloud.session.revealed, true);
step(review);
saveSave(review);
assert.ok(await reviewSync.sync());
assert.equal(cloud.session, null);
assert.equal(mergeSave(review, wrong, wrong).session, null);
assert.deepEqual(mergeSave(wrong, { ...wrong, session: null }).session, wrong.session);
wrong.records[retryId].nextDate = shiftDate(day, 2);
assert.equal(mergeSave(wrong, { ...wrong, session: null }).session, null);
assert.deepEqual(resume(wrong).queue, []);

const spot = finalReview('spot');
step(spot, false);
assert.equal(resume(spot), spot.session);
const finishedSpot = clone(spot);
step(finishedSpot);
assert.equal(mergeSave(spot, finishedSpot).session, null);
console.log('7 题旧队列清空、错次清理、斩词、新词末题答错、复习错题重做和抽查揭晓通过');

const cross = clone(done);
const twinId = seven.session.group.find(id => groups.groupOf(id).length > 1);
const alias = groups.groupOf(twinId).find(id => id !== twinId);
cross.records[alias] = record(alias, cross.records[twinId].lastStudyKind);
assert.equal(Object.keys(cross.records).length, 101);
assert.deepEqual(fresh(cross).done, { new: 30, review: 70 });
assert.deepEqual(mergeSave(cross, extra).session, extra.session);

const anotherBook = clone(cross);
delete anotherBook.records[twinId];
await connect(anotherBook, seven);
assert.equal(loadSave().session, null, '另一册的同词已经学完');
assert.equal(cloud.session, null);

const mixed = clone(extra);
const removed = mixed.session.queue[0].wordId;
const kept = mixed.session.queue.at(-1).wordId;
const otherBooks = createEquivalents([[removed, 'otherBook']]);
mixed.records.otherBook = record('otherBook', 'new');
mixed.session.mistakes = { [removed]: 2, [kept]: 1 };
const cleaned = resumeSession(words, mixed, day, owner, otherBooks);
assert.ok(!cleaned.queue.some(step => step.wordId === removed));
assert.deepEqual(cleaned.mistakes, { [kept]: 1 });
assert.equal(dailyTotals(cleaned, groups).new, 35);

const cold = clone(blank);
cold.session = fresh(cold);
group(cold.session);
const justOpened = clone(cold);
step(cold);
step(cold);
assert.deepEqual(cold.session.done, { new: 0, review: 0 });
assert.equal(cold.session.revealed, null);
const fasterClock = clone(justOpened);
fasterClock.updatedAt = phone.updatedAt;
fasterClock.settings.speechRate = .75;
assert.deepEqual(mergeSave(cold, fasterClock, justOpened).session, cold.session);
duringGet = () => saveSave(cold);
const loading = await connect(blank);
duringGet = null;
assert.deepEqual(loadSave().session, cold.session);
assert.ok(pending(loading.store));
assert.ok(await loading.sync());
assert.deepEqual(cloud.session, cold.session);

const switched = clone(extra);
switched.settings.gistId = 'xyz';
const emptyOther = clone(done);
emptyOther.settings.gistId = 'xyz';
const oldStore = (await connect(extra)).store;
assert.equal(baseline(oldStore).gistId, 'abc');
await connect(switched, emptyOther, oldStore);
assert.deepEqual(cloud.session, switched.session);
assert.deepEqual(baseline(oldStore), { gistId: 'xyz', session: switched.session });
console.log('同词 101 条记录计 100 词、跨书清理、冷启动同步期间初见后继续、切换 Gist 隔离通过');

// 使用真实学习页和 5 秒同步定时器，Gist 只在本测试标签页内读写。
function preparePage(data) {
  localStorage.clear();
  localStorage.jp_study_save_v1 = JSON.stringify(data);
  localStorage.jp_speech_prefs_v1 = JSON.stringify({ humanWordAudio: false });
  delete data.settings.gistToken;
  window.cloud = data;
  window.saved = () => JSON.parse(localStorage.jp_study_save_v1);
  window.answer = () => {
    const step = saved().session.queue[0];
    document.querySelectorAll('.answers button')[step.choices.indexOf(step.wordId)].click();
  };
  window.next = () => document.querySelector('.next').click();
  window.synced = () => document.querySelector('#cloud-status').textContent === '已同步';
  const request = window.fetch;
  window.uploads = [];
  window.fetch = async (url, options) => {
    if (String(url).startsWith('/api/')) return new Response();
    if (!String(url).startsWith('https://api.github.com/gists')) return request(url, options);
    if (options.method === 'GET' && window.hold) {
      window.hold = false;
      await new Promise(resolve => { window.release = resolve; });
    }
    const file = 'jp_study_save.json';
    if (options.method === 'PATCH') {
      window.cloud = JSON.parse(JSON.parse(options.body).files[file].content);
      uploads.push(cloud.session?.queue.length ?? null);
    }
    return Response.json({ id: 'abc', files: { [file]: { content: JSON.stringify(cloud) } } });
  };
}

const chrome = process.env.CHROME_PATH || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'
].find(path => existsSync(path));
assert.ok(chrome, '请用 CHROME_PATH 指定 Chrome 的位置。');
const profile = mkdtempSync(join(tmpdir(), 'riyu-check-'));
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json' };
  const mime = types[path.split('.').at(-1)] || 'application/octet-stream';
  if (!files.includes(path) || path.endsWith('.local.json')) return res.writeHead(404).end();
  res.setHeader('Content-Type', mime);
  res.end(readFileSync(new URL(path, root)));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const browser = spawn(chrome, [
  '--headless', '--mute-audio', '--no-first-run', '--disable-background-networking',
  '--user-data-dir=' + profile, '--remote-debugging-pipe', 'about:blank'
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const ended = once(browser, 'exit');
let serial = 0;
let buffer = '';
const errors = [];
const jobs = new Map();
browser.stdio[4].setEncoding('utf8').on('data', chunk => {
  const messages = (buffer + chunk).split('\0');
  buffer = messages.pop();
  for (const text of messages) {
    const { id, method, params, result, error } = JSON.parse(text);
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args);
    if (method === 'Log.entryAdded' && params.entry.level === 'error') errors.push(params.entry.text);
    jobs.get(id)?.(result, error);
    jobs.delete(id);
  }
});

function send(method, params = {}, sessionId) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(method)), 10000);
    jobs.set(id, (result, error) => {
      clearTimeout(timer);
      if (error) reject(new Error(error.message));
      else resolve(result);
    });
    browser.stdio[3].write(JSON.stringify({ method, params, sessionId, id }) + '\0');
  });
}

async function checkPage(width) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const command = (method, params) => send(method, params, sessionId);

  async function run(expression) {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
    return result.result.value;
  }

  async function wait(condition) {
    for (let i = 0; i < 350; i++) {
      if (await run(condition)) return;
      await delay(30);
    }
    assert.fail(condition + ' ' + await run('document.body.innerText.slice(0, 200)'));
  }

  for (const name of ['Runtime', 'Log', 'Page']) await command(name + '.enable');
  await command('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: false });
  const source = '(' + preparePage + ')(' + JSON.stringify(last) + ')';
  await command('Page.addScriptToEvaluateOnNewDocument', { source });
  await command('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
  await wait("document.querySelector('.answers button') && synced()");
  await run('for (let i = 0; i < 3; i++) { answer(); next(); }');
  await wait('synced() && cloud.session?.queue.length === 7');
  assert.ok(await run("document.body.innerText.includes('剩余 7 题')"));
  await run('for (let i = 0; i < 6; i++) { answer(); next(); } answer()');
  assert.equal(await run('saved().session.done.new'), 30);

  if (width === 375) {
    await run('window.hold = true');
    await wait('typeof window.release === "function"');
    await run('next(); release()');
  } else {
    await run('next()');
  }
  const completed = "document.body.innerText.includes('今天的计划已完成')";
  await wait(completed);
  const overview = "document.body.innerText.includes('今日复习 70/70 · 今日新词 30/30')";
  assert.ok(await run(overview));
  await wait('synced() && cloud.session === null');
  await delay(200);
  assert.ok(await run(completed + ' && ' + overview));
  assert.equal(await run('saved().session'), null);
  assert.deepEqual(await run('uploads'), width === 375 ? [7, 1, null] : [7, null]);
  assert.equal(await run('localStorage.getItem("jp_recovery_points_v1")'), null);
  assert.equal(await run('innerWidth'), width);
  assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'));
  assert.deepEqual(errors, []);
  console.log('Chrome', width, 'px，5 秒自动同步后 70/70、30/30，完成页稳定，无横向溢出，控制台错误 0');
  await send('Target.closeTarget', { targetId });
}

try {
  for (const width of [1152, 375]) await checkPage(width);
} finally {
  browser.kill();
  await ended;
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
console.log('v1.7.3 自检全部通过');
