import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportJson, loadSave, parseImportJson, saveSave } from '../src/store.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = [];

function visit(folder) {
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const path = join(folder, entry.name);
    assert.notEqual(entry.name, 'node_modules', `发现依赖目录：${path}`);
    if (entry.isDirectory()) visit(path);
    else files.push(path);
  }
}

visit('');
const required = [
  'package.json', 'README.md', 'index.html', 'style.css', 'src/store.js', 'src/audio.js',
  'data/kana.json', 'src/pages/kana.js', 'src/app.js', 'checks/stage1.mjs', 'docs/progress.md'
];
for (const path of required) assert.ok(files.includes(path), `缺少文件：${path}`);
console.log(`关键文件：${required.length} 个齐全`);

const read = path => readFileSync(join(root, path), 'utf8');
assert.deepEqual(JSON.parse(read('package.json')), { private: true, type: 'module' });
console.log('依赖：0 个依赖字段，无 node_modules');

const scripts = files.filter(path => /\.(html|css|m?js|py)$/.test(path));
const lengths = scripts.map(path => {
  const lines = read(path).trimEnd().split(/\r?\n/);
  const limit = lineLimit(path);
  assert.ok(lines.length <= limit, path + ' 超过 ' + limit + ' 行');
  assert.ok(lines.every(line => [...line].length <= MAX_LINE_WIDTH), path + ' 行过长');
  return lines.length;
});
console.log('代码：' + scripts.length + ' 个文件，最长 ' + Math.max(...lengths) + ' 行');

const kana = JSON.parse(read('data/kana.json'));
const clear = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん';
const voiced = 'がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ';
const contracted = [...'きしちにひみりぎじびぴ'].flatMap(first => [...'ゃゅょ'].map(last => first + last));
const expected = { '清音': [...clear], '浊音·半浊音': [...voiced], '拗音': contracted };
assert.equal(kana.length, 104);
for (const [type, syllables] of Object.entries(expected)) {
  const items = kana.filter(item => item.type === type);
  assert.deepEqual(items.map(item => item.hira).sort(), syllables.sort(), `${type} 假名不全或重复`);
}
const positions = new Set();
for (const item of kana) {
  for (const key of ['romaji', 'hira', 'kata', 'row', 'type', 'origin']) {
    assert.ok(typeof item[key] === 'string' && item[key].trim(), `假名缺少内容：${key}`);
  }
  const kata = [...item.hira].map(char => String.fromCharCode(char.charCodeAt(0) + 0x60)).join('');
  assert.equal(item.kata, kata, `${item.hira} 的片假名不对应`);
  assert.ok(Number.isInteger(item.col) && item.col >= 0 && item.col <= 4, `${item.hira} 列号有误`);
  const position = [item.type, item.row, item.col].join('/');
  assert.ok(!positions.has(position), `${item.hira} 与其他假名重叠`);
  positions.add(position);
}
console.log('假名：清音 46，浊音与半浊音 25，拗音 33；共 104 项，读音和字源齐全');

const memory = new Map();
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value)
};
const key = 'jp_study_save_v1';
const data = loadSave(storage);

assert.deepEqual(data.settings, {
  currentDeckId: 'biaori-1',
  currentLesson: 0,
  dailyNewLimit: 15,
  dailyReviewCap: 60,
  furiganaMode: 'always',
  speechRate: 1,
  enableListening: false,
  enableSpelling: false,
  enableAnimeMedia: true,
  enableSound: true,
  gistToken: '',
  gistId: ''
});
assert.deepEqual(data.records, {});
assert.deepEqual(data.studyDays, []);
assert.equal(data.version, 1);

storage.setItem(key, '{"settings":{"dailyNewLimit":3}}');
assert.deepEqual(loadSave(storage).settings, { ...data.settings, dailyNewLimit: 3 });

data.settings.speechRate = 0.75;
data.studyDays.push('2026-11-30');
data.updatedAt = '2000-01-01T00:00:00Z';
saveSave(data, storage);
assert.notEqual(data.updatedAt, '2000-01-01T00:00:00Z');
assert.deepEqual(JSON.parse(storage.getItem(key)), data);
assert.deepEqual(loadSave(storage), data);

assert.equal(exportJson(data), JSON.stringify(data, null, 2));
assert.deepEqual(parseImportJson(exportJson(data)), data);
for (const invalid of ['{', 'null', '{}', JSON.stringify({ ...data, records: [] })]) {
  assert.throws(() => parseImportJson(invalid), { name: 'Error', message: /[\u4e00-\u9fff]/ });
}
console.log('存档：12 项默认设置、缺项补全、保存再读、导出再导入、非法导入均通过');
console.log('阶段 1 自检全部通过');
