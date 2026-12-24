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
import { cloudSettings, hasProgress, mergeSave } from '../src/gistMerge.js';
import {
  loadDeviceMeta, loadRecoveryPoints, recordRecoveryPoint, saveDeviceName, summarizeSave
} from '../src/recovery.js';
import { shiftDate } from '../src/scheduler.js';
import { createSession, dailyTotals, resumeSession } from '../src/session.js';
import { loadSave, saveKey, saveSave, writeSave } from '../src/store.js';
import { findBackupGist, listCloudRecovery, pullCloudVersion, pushGist, syncWithGist } from '../src/sync.js';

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

const day = '2026-12-01';
const prior = shiftDate(day, -14);
const tomorrow = shiftDate(day, 1);
const words = JSON.parse(read('data/decks/biaori-1.json'));
const owner = () => 'biaori-1';
const groups = createEquivalents();
const fresh = data => createSession(words, data, day, owner, groups);
const resume = data => resumeSession(words, data, day, owner, groups);
const record = id => ({
  wordId: id,
  stage: 3,
  slashed: false,
  wrongCount: 0,
  lastDate: prior,
  nextDate: tomorrow
});
const empty = loadSave(memory());
const mac = structuredClone(empty);
empty.updatedAt = new Date(day + 'T16:00:00').toISOString();
empty.settings.gistToken = 'device-secret';
empty.session = fresh(empty);
mac.updatedAt = new Date(day + 'T14:00:00').toISOString();
Object.assign(mac.settings, { dailyNewLimit: 30, dailyReviewCap: 70, enableListening: true, gistId: 'abc' });
for (const { id } of words.slice(0, 251)) mac.records[id] = record(id);
mac.studyDays = [prior];
mac.session = fresh(mac);
assert.equal(hasProgress(empty), false);
const one = { a: {} };
for (const data of [{ records: one }, { sets: one }, { drill: { points: one } }, { drill: { wrong: one } }]) {
  assert.ok(hasProgress(data));
}
assert.ok(hasProgress({ studyDays: [day] }));

for (const merged of [mergeSave(empty, mac), mergeSave(mac, empty)]) {
  assert.deepEqual(cloudSettings(merged.settings), cloudSettings(mac.settings));
  assert.equal(merged.updatedAt, mac.updatedAt);
  assert.deepEqual(merged.session, mac.session);
}

const phone = structuredClone(mac);
phone.updatedAt = new Date(prior + 'T12:00:00').toISOString();
phone.settings.dailyNewLimit = 20;
phone.settings.dailyReviewCap = 60;
phone.settings.enableListening = false;
const early = words.find(w => w.lesson === 2).id;
phone.session.review = [early];
phone.session.fresh = [];
const synced = mergeSave(phone, mac, { settings: { gistId: 'abc' } });
assert.deepEqual(synced.settings, mac.settings);
assert.equal(resume(synced).fresh.length, 30);
assert.equal(resume(phone).fresh.length, 20);
assert.ok(!resume(phone).review.includes(early));

const broken = structuredClone(mac);
const [due, mature, cut, learned] = words.slice(0, 4).map(w => w.id);
broken.records[due].nextDate = day;
broken.records[mature].stage = 6;
broken.records[cut].slashed = true;
Object.assign(broken.records[learned], { lastDate: day, lastStudyKind: 'new' });
broken.session.review = [early, mature, cut, 'missing'];
broken.session.fresh = [];
const repaired = resume(broken);
assert.deepEqual(repaired.review, [due]);
assert.equal(repaired.done.new, 1);
assert.equal(dailyTotals(repaired, groups).new, 30);

broken.session = repaired;
repaired.review = [];
assert.deepEqual(resume(broken).review, [due]);
repaired.kind = 'review';
repaired.group = [due];
repaired.queue = [{ wordId: due }];
repaired.revealed = false;
Object.assign(broken.records[due], { lastStudyKind: 'review', lastDate: day, nextDate: tomorrow });
assert.equal(resume(broken), repaired);
repaired.fresh = [];
assert.deepEqual(resume(broken).queue, repaired.queue);
assert.equal(resume(broken).done.review, 0);

const extra = structuredClone(mac);
extra.session.fresh.push(...words.slice(281, 286).map(w => w.id));
assert.equal(resume(extra), extra.session);
assert.equal(dailyTotals(extra.session, groups).new, 35);
const active = structuredClone(mac);
active.updatedAt = empty.updatedAt;
active.session.done.new = 1;
active.records[learned].lastDate = day;
const changed = structuredClone(mac);
changed.settings.enableSpelling = true;
assert.equal(mergeSave(active, changed, mac).settings.enableSpelling, true);
active.settings.speechRate = .75;
const combined = mergeSave(changed, active, mac);
assert.equal(combined.settings.speechRate, .75);
assert.equal(combined.settings.enableSpelling, true);
assert.equal(combined.session.done.new, 1);
changed.settings.dailyNewLimit++;
assert.equal(mergeSave(active, changed, mac).session, null);
active.updatedAt = phone.updatedAt;
assert.equal(mergeSave(active, mac).session.done.new, 1);
console.log('251 词电脑与新旧手机通过，30新/70复、听音、过期复习、未完成错词、加餐 35 词与逐项合并通过');

const storage = memory();
Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
const device = loadDeviceMeta(storage);
assert.match(device.name, /^MacBook-[a-z0-9]{4}$/);
assert.notEqual(device.id, loadDeviceMeta(memory()).id);
assert.equal(saveDeviceName('书房', storage).id, device.id);
assert.equal(loadDeviceMeta(storage).name, '书房');
assert.deepEqual(saveDeviceName('   ', storage), device);
delete navigator.platform;
recordRecoveryPoint(empty, '空设备', storage);
assert.deepEqual(loadRecoveryPoints(storage), []);
const withToken = { ...mac, settings: { ...mac.settings, gistToken: empty.settings.gistToken } };
for (let i = 1; i <= 7; i++) {
  const data = { ...withToken, settings: { ...withToken.settings, dailyNewLimit: i } };
  recordRecoveryPoint(data, String(i), storage);
  recordRecoveryPoint(data, '重复', storage);
}
assert.deepEqual(loadRecoveryPoints(storage).map(p => p.reason), ['7', '6', '5', '4', '3']);
assert.doesNotMatch(storage.getItem('jp_recovery_points_v1'), /gistToken|device-secret/);
const limited = {
  ...storage,
  setItem(key, value) {
    if (JSON.parse(value).length > 2) throw new DOMException('', 'QuotaExceededError');
    storage.setItem(key, value);
  }
};
recordRecoveryPoint(mac, '空间不足', limited);
assert.equal(loadRecoveryPoints(storage).length, 2);
limited.setItem = () => { throw new DOMException('', 'QuotaExceededError'); };
recordRecoveryPoint(active, '已满', limited);
assert.match(summarizeSave(mac), /251 词 · 30新\/70复 · 听音.*打卡 1 天.*刷题 0.*集合 0/);
console.log('设备默认名、改名、保留 5 份、去重、空间不足时减至 2 份及写满保护通过');

const main = 'jp_study_save.json';
const meta = 'jp_restore.json';
const token = empty.settings.gistToken;
const calls = [];
const file = data => ({ content: JSON.stringify(data) });
const primary = () => JSON.parse(cloud[main].content);
const backup = { ...mac, settings: cloudSettings(mac.settings) };
const cloud = { [main]: file(backup) };
const events = [];
let onGet;
let offline = false;
globalThis.fetch = async (url, { method, body }) => {
  const path = url.split('/gists').at(-1);
  calls.push([method, path]);
  if (offline) throw new TypeError('离线');
  if (path === '?per_page=30') return Response.json(Array(30).fill({}));
  if (path === '?per_page=30&page=2') return Response.json([{ id: 'abc', files: cloud }]);
  if (path === '/abc/commits?per_page=10') {
    const item = { version: 'sha', committed_at: mac.updatedAt, change_status: { additions: 4, deletions: 2 } };
    return Response.json(Array(10).fill(item));
  }
  if (url === 'raw') return new Response(JSON.stringify(backup));
  if (url === 'device') return new Response(truncated);
  if (path === '/abc/sha') return Response.json({ files: { [main]: { truncated: true, raw_url: 'raw' } } });
  assert.equal(path, '/abc');
  if (method === 'GET') {
    onGet?.();
    return Response.json({ files: cloud });
  }

  assert.equal(method, 'PATCH');
  assert.doesNotMatch(body, /gistToken|device-secret/);
  events.push('PATCH');
  for (const [key, value] of Object.entries(JSON.parse(body).files)) {
    if (value) cloud[key] = value;
    else delete cloud[key];
  }
  return Response.json({ id: 'abc' });
};

assert.equal(await findBackupGist(token), 'abc');
assert.deepEqual(calls.splice(0), [['GET', '?per_page=30'], ['GET', '?per_page=30&page=2']]);
for (let i = 1; i <= 5; i++) {
  const id = 'old' + i;
  const savedAt = shiftDate(prior, i);
  cloud['jp_device_' + id + '.json'] = file({ version: 1, deviceId: id, deviceName: id, savedAt, save: backup });
}
const before = { ...withToken, updatedAt: empty.updatedAt };
assert.ok((await syncWithGist(before, { device })).pushed);
assert.deepEqual(calls.splice(0), [['GET', '/abc'], ['PATCH', '/abc']]);
assert.ok(!cloud['jp_device_old1.json']);
assert.equal(Object.keys(cloud).length, 6);
const deviceName = 'jp_device_' + device.id + '.json';
assert.deepEqual(JSON.parse(cloud[deviceName].content).save, primary());
assert.equal(await pushGist(token, 'abc', withToken, { device }), 'abc');
assert.deepEqual(calls.splice(0), [['GET', '/abc'], ['PATCH', '/abc']]);
const original = cloud[deviceName].content;
await pushGist(token, 'abc', mac, { device, keepalive: true });
assert.deepEqual(calls.splice(0), [['PATCH', '/abc']]);
assert.equal(cloud[deviceName].content, original);
await assert.rejects(pushGist(token, 'abc', mac, { device: { id: '../x' } }), /编号/);

const truncated = cloud['jp_device_old2.json'].content;
cloud['jp_device_old2.json'] = { truncated: true, raw_url: 'device' };
cloud['jp_device_old3.json'] = { content: 'bad' };
const { devices, commits } = await listCloudRecovery(token, 'abc');
assert.equal(devices.length, 4);
assert.equal(devices[0].deviceName, device.name);
assert.equal(commits.length, 10);
assert.deepEqual(commits[0], { sha: 'sha', committedAt: mac.updatedAt, additions: 4, deletions: 2 });
assert.deepEqual(await pullCloudVersion(token, 'abc', commits[0].sha), backup);
console.log('第 2 页找到备份，自动同步 1 GET + 1 PATCH，保留 5 台，后台只传主文件，10 次历史和截断读取通过');

function connect(store) {
  globalThis.window = Object.assign(new EventTarget(), { localStorage: store });
  globalThis.document = new EventTarget();
  return connectAutoSync({}, () => events.push('updated'));
}

const desktop = memory();
const key = 'jp_gist_base_v1';
const baseline = store => JSON.parse(store.getItem(key));
writeSave(withToken, desktop);
const watched = {
  ...desktop,
  setItem(key, value) {
    events.push(key);
    desktop.setItem(key, value);
  }
};
const sync = connect(watched);
assert.ok(await sync.initial);
assert.equal(Object.keys(baseline(desktop).settings).length, 11);
assert.ok(!('gistToken' in baseline(desktop).settings));
const target = structuredClone(mac);
target.records = Object.fromEntries(Object.entries(mac.records).slice(0, 200));
target.settings.gistId = 'other';
target.session = null;
calls.length = events.length = 0;
assert.ok(await sync.restore(target));
assert.deepEqual(calls, [['GET', '/abc'], ['PATCH', '/abc']]);
const order = events.filter(k => ['jp_recovery_points_v1', saveKey, 'PATCH', key, 'updated'].includes(k));
assert.deepEqual(order, ['jp_recovery_points_v1', saveKey, 'PATCH', key, 'updated']);
assert.equal(loadRecoveryPoints(desktop)[0].reason, '回滚前');
assert.equal(loadSave().settings.gistId, 'abc');
assert.equal(loadSave().settings.gistToken, token);
assert.ok(Date.parse(loadSave().updatedAt) > Date.parse(withToken.updatedAt));
assert.deepEqual(baseline(desktop).records, target.records);
assert.equal(loadDeviceMeta(desktop).restores.abc, JSON.parse(cloud[meta].content).restoreId);
assert.deepEqual(primary().records, target.records);
assert.ok(await sync());
assert.deepEqual(loadSave().records, target.records);

const mobile = memory();
const later = new Date(Date.parse(loadSave().updatedAt) + 1000).toISOString();
writeSave({ ...withToken, updatedAt: later }, mobile);
calls.length = 0;
const second = connect(mobile);
assert.ok(await second.initial);
assert.deepEqual(calls, [['GET', '/abc']]);
assert.equal(loadRecoveryPoints(mobile)[0].reason, '云端合并前');
assert.deepEqual(loadSave().records, target.records);
assert.deepEqual(baseline(mobile).records, target.records);
assert.ok(Date.parse(loadSave().updatedAt) > Date.parse(later));
const edited = loadSave();
edited.settings.enableSpelling = true;
writeSave(edited);
assert.ok(await second());
assert.ok(primary().settings.enableSpelling);
assert.equal(Object.keys(primary().records).length, 200);
offline = true;
assert.equal(await second.restore(mac), false);
offline = false;
assert.ok(await second());
assert.equal(Object.keys(primary().records).length, 251);
assert.ok(await second('pull'));
assert.equal(loadRecoveryPoints(mobile)[0].reason, '拉取覆盖前');

const blank = memory();
writeSave({ ...empty, session: null }, blank);
onGet = () => saveSave(empty);
calls.length = 0;
assert.ok(await connect(blank).initial);
onGet = null;
assert.equal(loadSave().settings.dailyNewLimit, 30);
assert.equal(blank.getItem('jp_gist_pending'), null);
assert.ok(calls.every(([method]) => method === 'GET'));
console.log('回滚先留保底再写本机、推云端和更新基线，251 → 200 词跨端只覆盖一次，离线重试与启动空排期通过');

// 在独立的 Chrome 用户目录里打开真实应用，所有 Gist 请求只返回测试数据。
function preparePage(data) {
  localStorage.clear();
  localStorage.jp_study_save_v1 = JSON.stringify(data);
  localStorage.jp_speech_prefs_v1 = JSON.stringify({ humanWordAudio: false });
  window.saved = () => JSON.parse(localStorage.jp_study_save_v1);
  window.dirty = 0;
  window.addEventListener('study-save', () => window.dirty++);
  window.ask = [];
  window.confirm = message => { ask.push(message); return false; };
  window.clickText = text => [...document.querySelectorAll('button')].find(b => b.textContent === text).click();
  window.input = (name, value) => {
    const box = document.querySelector('[name="' + name + '"]');
    box.value = value;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  };

  delete data.settings.gistToken;
  const entry = value => ({ content: JSON.stringify(value) });
  const files = { 'jp_study_save.json': entry(data) };
  for (let i = 1; i <= 5; i++) {
    const id = 'mac' + i;
    files['jp_device_' + id + '.json'] = entry({
      version: 1,
      deviceId: id,
      deviceName: 'MacBook-' + id,
      savedAt: data.updatedAt,
      save: data
    });
  }

  const ready = new Promise(resolve => { window.release = resolve; });
  const request = window.fetch;
  window.requests = [];
  window.fetch = async (url, options) => {
    if (String(url).startsWith('/api/')) return new Response();
    if (!String(url).startsWith('https://api.github.com/gists')) return request(url, options);
    requests.push(options.method);
    await ready;
    if (url.includes('/commits?')) {
      return Response.json(Array(10).fill({ version: 'sha', committed_at: data.updatedAt }));
    }
    return Response.json({ id: 'abc', files });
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
    for (let i = 0; i < 200; i++) {
      if (await run(condition)) return;
      await delay(30);
    }
    assert.fail(condition + ' ' + await run('document.body.innerText.slice(0, 200)'));
  }

  for (const name of ['Runtime', 'Log', 'Page']) await command(name + '.enable');
  await command('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: false });
  const settings = { ...empty.settings, gistId: 'abc', enableAnimeMedia: false, enableSound: false };
  const fixture = JSON.stringify({ ...empty, settings, session: null });
  await command('Page.addScriptToEvaluateOnNewDocument', { source: '(' + preparePage + ')(' + fixture + ')' });
  await command('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
  await wait("document.body?.innerText.includes('正在同步云端进度')");
  assert.equal(await run('saved().session'), null);
  if (width === 375) {
    await wait("document.querySelector('.study') !== null");
    const elapsed = await run('performance.now()');
    assert.ok(elapsed >= 2500 && elapsed < 5000, String(elapsed));
    console.log('首轮同步未返回，Chrome 在', Math.round(elapsed), 'ms 时已显示学习页');
  }
  await run('release()');
  await wait("document.querySelector('#cloud-status').textContent === '已同步' && saved().session");
  await run("document.querySelector('[data-page=settings]').click()");
  await wait("document.querySelector('[name=gistToken]') !== null");
  assert.equal(await run("document.querySelectorAll('details[open]').length"), 0);
  await run("document.querySelectorAll('details').forEach(d => { d.open = true; })");
  await wait("document.querySelector('details input').value.length > 0");
  assert.deepEqual(await run('requests'), ['GET']);
  await run("clickText('上传到云端')");
  assert.deepEqual(await run('ask'), ['当前设备还没有学习记录，上传会覆盖云端备份。确认继续吗？']);
  assert.deepEqual(await run('requests'), ['GET']);
  await run("clickText('刷新云端历史')");
  await wait("document.body.innerText.includes('查看摘要')");
  assert.deepEqual(await run('requests'), ['GET', 'GET', 'GET']);
  await run("clickText('查看摘要')");
  await wait("document.body.innerText.includes('恢复到此版本')");
  const rows = await run("document.querySelectorAll('.recovery-row').length");
  assert.equal(rows, width === 375 ? 16 : 15);
  if (width === 375) assert.ok(await run("document.body.innerText.includes('云端合并前')"));
  assert.ok(await run("document.body.innerText.includes('15新/60复')"));
  assert.equal(await run('innerWidth'), width);
  const overflow = await run('document.documentElement.scrollWidth - innerWidth');
  assert.equal(overflow, 0);

  const before = await run('saved().updatedAt');
  await run("var device = document.querySelector('details input'); device.value = '书房'; device.onchange()");
  assert.equal(await run("JSON.parse(localStorage.jp_device_meta_v1).name"), '书房');
  await run("input('gistToken', ''); input('gistId', 'xyz')");
  assert.equal(await run('saved().updatedAt'), before);
  assert.equal(await run('dirty'), 0);
  assert.ok(await run('saved().session'));
  await run("input('dailyNewLimit', 30)");
  assert.equal(await run('saved().session'), null);
  await run("document.querySelector('[data-page=study]').click()");
  await wait('saved().session !== null');
  await run("document.querySelector('[data-page=settings]').click()");
  await wait("document.querySelector('[name=dailyReviewCap]') !== null");
  await run("input('dailyReviewCap', 70)");
  assert.equal(await run('saved().session'), null);
  await run(`(async () => {
    const file = document.querySelector('input[type=file]');
    const data = saved();
    data.settings.dailyNewLimit = 8;
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify(data)], 'backup.json'));
    file.files = transfer.files;
    await file.onchange();
  })()`);
  await wait("document.body.textContent.includes('导入备份前')");
  assert.equal(await run("saved().settings.dailyNewLimit"), 8);
  await run("window.confirm = () => true; clickText('恢复此版本')");
  await wait("document.body.textContent.includes('已恢复到本机。')");
  assert.equal(await run("saved().settings.dailyNewLimit"), 30);
  assert.equal(await run("JSON.parse(localStorage.jp_recovery_points_v1)[0].reason"), '回滚前');
  assert.deepEqual(await run('requests'), ['GET', 'GET', 'GET', 'GET']);
  assert.deepEqual(errors, []);
  console.log('Chrome', width, 'px，展开同步和回滚，5 台设备、10 份历史，横向溢出', overflow, 'px，控制台错误', errors.length);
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
console.log('v1.7.2 自检全部通过');
