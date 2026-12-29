import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { deckStats } from '../src/dictionary.js';
import { renderDecksPage } from '../src/pages/decks.js';
import { loadSave, writeSave } from '../src/store.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const files = readdirSync(root, { recursive: true }).filter(path => !path.startsWith('.git/'));
assert.ok(!files.includes('node_modules'));
const sizes = files.filter(path => /\.(html|css|m?js|py)$/.test(path)).map(path => {
  const lines = read(path).trimEnd().split(/\r?\n/);
  const limit = lineLimit(path);
  assert.ok(lines.length <= limit && lines.every(line => [...line].length <= MAX_LINE_WIDTH), path);
  return lines.length;
});
console.log(`${sizes.length} 个代码文件，最长 ${Math.max(...sizes)} 行，行宽与零依赖通过`);

const decks = JSON.parse(read('data/manifest.json'));
const owners = new Map(decks.map(d => [d.id.replaceAll('-', ''), d.id]));
const deckOf = id => owners.get(id.split('_')[0]);
const first = decks[0];
const words = JSON.parse(read(first.file));
const records = {};
for (const w of words.slice(0, 15)) {
  records[w.id] = {
    wordId: w.id,
    stage: 1,
    slashed: false,
    lastDate: '2026-12-01',
    nextDate: '2026-12-02',
    wrongCount: 0,
    lastStudyKind: 'new'
  };
}
assert.deepEqual(deckStats(first, records, deckOf), { mastered: 0, learned: 15, total: first.wordCount });
records[words[0].id].slashed = true;
records[words[1].id].stage = 6;
assert.deepEqual(deckStats(first, records, deckOf), { mastered: 2, learned: 15, total: first.wordCount });
const second = decks[1];
assert.deepEqual(deckStats(second, records, deckOf), { mastered: 0, learned: 0, total: second.wordCount });
console.log('统计：首日 15 词为 0/15/总数，斩词与第 6 阶计入已掌握，跨词书互不串数');

class NodeStub {
  constructor(tag) {
    this.tag = tag.toLowerCase();
    this.children = [];
    this.attrs = {};
    this.textContent = '';
  }

  append(...items) {
    for (const item of items) {
      this.children.push(typeof item === 'string' ? { tag: '#text', textContent: item } : item);
    }
  }

  replaceChildren(...items) {
    this.children = [];
    this.append(...items);
  }

  setAttribute(k, v) { this.attrs[k] = String(v); }

  add(opt) { this.append(opt); }

  createTHead() {
    const head = new NodeStub('thead');
    this.append(head);
    return head;
  }

  createTBody() {
    const body = new NodeStub('tbody');
    this.append(body);
    return body;
  }

  insertRow() {
    const row = new NodeStub('tr');
    this.append(row);
    return row;
  }

  insertCell() {
    const cell = new NodeStub('td');
    this.append(cell);
    return cell;
  }
}

const textOf = n => n.textContent + (n.children || []).map(textOf).join('');
const findAll = (n, tag) => [
  ...(n.tag === tag ? [n] : []),
  ...(n.children || []).flatMap(child => findAll(child, tag))
];

const memory = new Map();
const storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
globalThis.window = { localStorage: storage };
globalThis.Option = class extends NodeStub {
  constructor(label, value) {
    super('option');
    this.textContent = label;
    this.value = String(value);
  }
};
globalThis.document = { createElement: tag => new NodeStub(tag) };

const data = loadSave();
data.records = records;
writeSave(data);
const rootEl = new NodeStub('section');
renderDecksPage(rootEl, { decks, words, data, speak() {}, update() {}, restoreWord() {},
  refresh() {}, deckOf, loadDecks: async () => words });

const progress = findAll(rootEl, 'progress')[0];
assert.equal(progress.value, 15);
assert.equal(progress.max, first.wordCount);
assert.ok(textOf(rootEl).includes(`已掌握 · 已学习 · 总共：2 / 15 / ${first.wordCount}`));
const [table] = findAll(rootEl, 'table');
const headers = findAll(table, 'th').map(textOf);
assert.deepEqual(headers, ['词书', '已掌握', '已学习', '总共', '切换']);
const rows = findAll(findAll(table, 'tbody')[0], 'tr');
assert.equal(rows.length, decks.length);
assert.deepEqual(findAll(rows[0], 'td').slice(1, 4).map(textOf), ['2', '15', String(first.wordCount)]);
assert.ok(rows.every(r => !textOf(r).includes('已掌握') && !textOf(r).includes('已学习')));
console.log('渲染：顶部进度条为 15，切换表格表头唯一，12 本词书行仅展示数字且无重复标签');
console.log('v1.1.1 自检全部通过');
