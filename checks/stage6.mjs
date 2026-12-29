import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { connectLocalSave } from '../src/localClient.js';
import { loadSave, parseImportJson, saveKey, saveSave } from '../src/store.js';
import { createSession, startGroup } from '../src/session.js';
import { getActiveQuestions } from '../src/questions/index.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(join(root, file), 'utf8');
const lengths = [];

function inspect(folder) {
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    assert.notEqual(entry.name, 'node_modules');
    const file = join(folder, entry.name);
    if (entry.isDirectory()) inspect(file);
    else if (/\.(html|css|m?js|py)$/.test(file)) {
      const code = read(file).trimEnd().split(/\r?\n/);
      const limit = lineLimit(file);
      assert.ok(code.length <= limit && code.every(line => [...line].length <= MAX_LINE_WIDTH), file);
      lengths.push(code.length);
    }
  }
}

inspect('');
assert.deepEqual(JSON.parse(read('package.json')), { private: true, type: 'module' });
if (process.platform !== 'win32') assert.equal(statSync(join(root, '启动日雨单词.command')).mode & 0o777, 0o755);
console.log(`共 ${lengths.length} 个代码文件，最长 ${Math.max(...lengths)} 行，行宽检查通过`);

const manifest = JSON.parse(read('data/manifest.json'));
for (const id of ['biaori-1', 'biaori-2', 'biaori-3', 'biaori-4', 'biaori-5', 'biaori-6', 'acg-core']) {
  assert.ok(manifest.some(deck => deck.id === id && deck.wordCount > 0), id);
}
console.log(execFileSync(process.execPath, [join(root, 'scripts/build-decks.mjs'), '--check'],
  { encoding: 'utf8' }).trim());

const memory = new Map();
const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
const realFetch = globalThis.fetch;
globalThis.window = new EventTarget();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
window.localStorage = storage;
const calls = [];
globalThis.fetch = async url => {
  calls.push(url);
  return new Response(null, { status: 404 });
};
await connectLocalSave(saveKey, parseImportJson);
const data = loadSave();
saveSave(data);
assert.deepEqual(loadSave(), data);
assert.equal(calls.length, 1);
assert.match(calls[0], /^\/api\/heartbeat\?tab=.+/);
console.log('静态站只探测 1 次，404 后存档可读写，无后续接口请求');

const temp = mkdtempSync(join(tmpdir(), 'riyu-launcher-'));
const occupied = createServer();
let child;
let ended;
try {
  for (const path of ['launcher.py', 'index.html', 'data']) cpSync(join(root, path), join(temp, path),
    { recursive: true });
  occupied.listen(0, '0.0.0.0');
  await once(occupied, 'listening');
  const port = occupied.address().port;
  const python = process.platform === 'win32' ? 'python' : 'python3';
  child = spawn(python, ['launcher.py', '--no-browser', '--port', String(port)], { cwd: temp });
  ended = once(child, 'exit');
  const [line] = await Promise.race([
    once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) }),
    ended.then(() => { throw new Error('启动器提前退出'); })
  ]);
  const url = new URL(line.toString().trim());
  assert.equal(url.hostname, '127.0.0.1');
  assert.ok(Number(url.port) > port);
  const request = (path, options) => realFetch(new URL(path, url), {
    signal: AbortSignal.timeout(4000), ...options
  });
  const post = (path, body) => request('/api/' + path, { method: 'POST', body });
  const getSave = async () => (await request('/api/local-save')).json();
  assert.match(await (await request('/')).text(), /<title>日雨单词<\/title>/);
  const deck = await (await request('/' + manifest[0].file)).json();
  assert.equal(deck.length, manifest[0].wordCount);
  assert.equal(await getSave(), null);
  const disk = { ...data, updatedAt: '2026-01-01T08:00:00.000Z' };
  assert.equal((await post('local-save', JSON.stringify(disk))).status, 204);
  assert.deepEqual(await getSave(), disk);

  const beacons = [];
  let delivered;
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (path, body) => {
    beacons.push({ path, size: Buffer.byteLength(body || '') });
    if (body && Buffer.byteLength(body) > 65536) return false;
    delivered = request(path, { method: 'POST', body });
    return true;
  } });

  let pushed;
  globalThis.fetch = (path, options) => {
    const response = request(path, options);
    if (path === '/api/local-save' && options?.method === 'POST') pushed = response;
    return response;
  };

  memory.clear();
  await connectLocalSave(saveKey, parseImportJson);
  assert.deepEqual(loadSave(), disk);

  const latest = loadSave();
  latest.session = createSession(deck, latest, '2026-01-02', () => manifest[0].id);
  startGroup(latest.session, deck, w => getActiveQuestions(w, latest.settings));
  for (const w of deck.slice(0, 500)) latest.records[w.id] = {
    wordId: w.id,
    stage: 1,
    slashed: false,
    lastDate: '2026-01-01',
    nextDate: '2026-01-02',
    wrongCount: 0,
    lastStudyKind: 'new'
  };
  saveSave(latest);
  assert.equal((await pushed).status, 204);
  assert.deepEqual(await getSave(), latest);

  await post('local-save', JSON.stringify(disk));
  assert.deepEqual(await getSave(), latest);
  assert.equal((await post('bye?tab=bad', '{')).status, 400);
  assert.deepEqual(await getSave(), latest);

  await post('heartbeat?tab=a');
  window.dispatchEvent(new Event('pagehide'));
  assert.equal((await delivered).status, 204);
  assert.equal(beacons.length, 2);
  assert.ok(beacons[0].size > 65536 && beacons[1].size === 0);
  assert.equal(beacons[0].path, beacons[1].path);
  await delay(3300);
  assert.deepEqual(await getSave(), latest);
  console.log('换浏览器恢复磁盘存档，每步写盘，旧请求不会覆盖；大存档改发空 bye，另一页继续使用');

  await post('bye?tab=a');
  await delay(500);
  await post('heartbeat?tab=refreshed');
  await delay(3300);
  assert.deepEqual(await getSave(), latest);
  latest.updatedAt = new Date(Date.parse(latest.updatedAt) + 1).toISOString();
  latest.session.revealed = true;
  const start = performance.now();
  assert.equal((await post('bye?tab=refreshed', JSON.stringify(latest))).status, 204);
  assert.deepEqual(JSON.parse(readFileSync(join(temp, 'user_save.local.json'), 'utf8')), latest);
  const timeout = AbortSignal.timeout(5000);
  const [code] = await once(child, 'exit', { signal: timeout });
  const elapsed = Math.round(performance.now() - start);
  assert.ok(code === 0 && elapsed >= 3000 && elapsed < 5000);
  console.log(`刷新后继续运行，最后一页关闭后 ${elapsed}ms 退出，退出码 ${code}，揭晓现场已落盘`);
} finally {
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: () => true });
  window.dispatchEvent(new Event('pagehide'));
  globalThis.fetch = realFetch;
  if (child && child.exitCode === null && !child.signalCode) child.kill();
  if (ended) await ended.catch(() => {});
  occupied.close();
  rmSync(temp, { recursive: true, force: true });
}
console.log('阶段 6 自检全部通过');
