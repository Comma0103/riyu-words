import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { setImmediate as flush, setTimeout as wait } from 'node:timers/promises';
import { connectAutoSync } from '../src/autoSync.js';
import { segmentFurigana } from '../src/furigana.js';
import { mergeSave } from '../src/gistMerge.js';
import { acceptsRomaji, formatRomaji, kanaIndex, splitKana } from '../src/kanaPractice.js';
import { renderDrillPage } from '../src/pages/drill.js';
import { localDate } from '../src/scheduler.js';
import {
  applySetAnswer, buildSetRound, checkSetAnswer, setItemStatus, setSummary, summarizeSetRound
} from '../src/sets.js';
import { exportJson, loadSave, parseImportJson, saveKey, writeSave } from '../src/store.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
assert.doesNotMatch(read('src/sets.js'), /\b(window|document|localStorage|fetch)\b/);
assert.deepEqual(JSON.parse(read('package.json')), { private: true, type: 'module' });
assert.doesNotMatch(read('style.css'), /;[ \t]*[\w-]+[ \t]*:/);
const sources = readdirSync(root, { recursive: true }).filter(file =>
  !file.startsWith('.git/') && /\.(html|css|m?js|py)$/.test(file));
for (const path of sources) {
  const lines = read(path).trimEnd().split(/\r?\n/);
  assert.ok(lines.length <= lineLimit(path), path);
  assert.ok(lines.every(line => [...line].length <= MAX_LINE_WIDTH), path);
}

const categories = JSON.parse(read('data/sets.json'));
const index = kanaIndex(JSON.parse(read('data/kana.json')));
const items = categories.flatMap(set => set.items);
const ids = rows => rows.map(row => row.id);
const unique = list => assert.equal(new Set(list).size, list.length);
const romaji = kana => formatRomaji(splitKana(kana, index), index);
const traps = items.filter(item => item.trap);
const kinds = ['choice', 'listen', 'type'];
assert.deepEqual([categories.length, items.length, traps.length], [12, 258, 137]);
unique(ids([...categories, ...items]));
assert.deepEqual(new Set(categories.map(set => set.theme)), new Set(['time', 'people', 'space', 'life']));
for (const kind of ['word', 'reading']) assert.equal(categories.filter(set => set.askKind === kind).length, 6);

let readings = 0;
for (const set of categories) {
  const { askKind } = set;
  for (const key of ['cue', 'jp', 'kana']) unique(set.items.map(item => item[key]));

  for (const item of set.items) {
    const { jp, kana, alts = [], traps } = item;
    assert.ok(item.id && jp && kana && item.cue && item.tip);
    assert.equal(typeof item.trap, 'boolean');
    const parts = segmentFurigana(jp, kana);
    assert.equal(parts.map(p => p.text).join(''), jp);
    for (const part of parts) {
      if (/\p{sc=Han}/u.test(part.text)) assert.ok(part.rt, jp);
    }
    const question = { item, askKind, kind: 'type' };
    for (const reading of [kana, ...alts]) {
      const split = splitKana(reading, index);
      assert.ok(split.length && acceptsRomaji(romaji(reading), split, index), reading);
      assert.ok(checkSetAnswer(question, reading, index));
      assert.ok(checkSetAnswer(question, romaji(reading), index));
      readings++;
    }

    assert.equal(traps.length, 3);
    unique(traps);
    for (const trap of traps) {
      assert.ok(![jp, kana, ...alts].includes(trap));
      if (askKind === 'word') assert.ok(set.items.some(other => other.jp === trap));
      else assert.match(trap, /^[ぁ-ゖァ-ヶー]+$/u);
    }
  }

  for (const mode of kinds) {
    const round = buildSetRound(set, null, { mode, count: 0 });
    assert.equal(round.length, set.items.length);
    unique(round.map(q => q.item.id));

    for (const q of round) {
      const { options, item } = q;
      assert.equal(q.kind, mode);
      assert.equal(q.askKind, askKind);
      assert.equal(q.setId, set.id);
      if (mode === 'type') {
        assert.deepEqual(options, []);
        continue;
      }

      assert.equal(options.length, 4);
      unique(options.map(o => o.value));
      unique(options.map(o => o.text));
      const answer = askKind === 'word' ? item.jp : item.kana;
      for (const { value, text, kana } of options) {
        const other = set.items.find(entry => entry.id === value);
        if (mode === 'listen') {
          assert.equal(other.cue, text);
          if (askKind === 'word') assert.ok([item.jp, ...item.traps].includes(other.jp));
          assert.equal(checkSetAnswer(q, value), item.id === value);
        } else {
          assert.ok([answer, ...item.traps].includes(value));
          assert.equal(value, text);
          assert.equal(kana, askKind === 'word' ? set.items.find(entry => entry.jp === text).kana : text);
          assert.equal(checkSetAnswer(q, value), value === answer);
        }
      }
    }
  }
}

assert.equal(JSON.stringify(categories), JSON.stringify(JSON.parse(read('data/sets.json'))));
console.log('护栏通过，12 类、258 项、137 个雷区、' + readings + ' 个读音，逐项核对注音、干扰项和三种题型');

const day = localDate(new Date());
const stat = (right, wrong, streak) => ({ right, wrong, streak, lastDate: day });
const mastered = stat(4, 1, 2);
const weak = stat(1, 2, 1);
const practicing = stat(2, 0, 2);
assert.deepEqual([null, stat(0, 0, 0), weak, stat(5, 1, 0)].map(setItemStatus), ['未练', '未练', '易错', '易错']);
assert.deepEqual([stat(3, 0, 1), stat(3, 1, 2), mastered].map(setItemStatus), ['练习中', '练习中', '已熟']);

const [countries] = categories;
const [a, b, c, d, e] = countries.items;
const saved = { [a.id]: weak, [b.id]: weak, [c.id]: practicing, [d.id]: mastered };
const sample = { ...countries, items: [a, b, c, d, e, countries.items[5]] };
assert.deepEqual(setSummary(sample, saved), {
  total: 6,
  mastered: 1,
  weak: 2,
  practicing: 1,
  unseen: 2,
  trapCount: 2,
  trapWeak: 3
});
const mixed = buildSetRound(countries, saved);
assert.equal(mixed.length, 10);
unique(mixed.map(q => q.item.id));
assert.deepEqual(kinds.map(kind => mixed.filter(q => q.kind === kind).length), [4, 3, 3]);
const weakOnly = { weakOnly: true, count: -1, itemIds: [] };
const selected = buildSetRound(countries, saved, weakOnly);
const expected = countries.items.filter(item => item.trap || item === a);
assert.deepEqual(new Set(ids(selected.map(q => q.item))), new Set(ids(expected)));
const retry = { ...weakOnly, itemIds: [d.id, d.id], mode: 'listen' };
const [single] = buildSetRound(countries, saved, retry);
assert.equal(single.item, d);
assert.equal(single.options.length, 4);
assert.deepEqual(buildSetRound(sample, saved, { itemIds: ['missing'] }), []);

const partial = { ...countries, items: [{ ...a, traps: [b.jp] }, b, c, d, e] };
const [filled] = buildSetRound(partial, {}, { itemIds: [a.id], mode: 'listen' });
assert.equal(filled.options.length, 4);
assert.ok(filled.options.some(option => option.value === b.id));
unique(filled.options.map(option => option.value));

// 遍历全部 27 张抽签票，顺次覆盖易错、雷区易错、练习中、已熟、雷区未练、未练。
const tickets = [6, 8, 2, 1, 6, 4];
const picked = Array(6).fill(0);
for (let i = 0; i < 27; i++) {
  const [q] = buildSetRound(sample, saved, { mode: 'type', count: 1, random: () => (i + .5) / 27 });
  picked[sample.items.indexOf(q.item)]++;
}
assert.deepEqual(picked, tickets);

function type(jp, answers, rejected = []) {
  const set = categories.find(group => group.items.some(item => item.jp === jp));
  const item = set.items.find(entry => entry.jp === jp);
  const question = { kind: 'type', item, askKind: set.askKind };
  for (const input of answers) assert.ok(checkSetAnswer(question, input, index), input);
  for (const input of ['', '　', 'xyz', ...rejected]) assert.equal(checkSetAnswer(question, input, index), false);
}

type('日本', ['日本', 'ニホン', '　ﾆｯﾎﾟﾝ ', 'nihoN', 'nihonn', "nihon'", 'ＮＩＰＰＯＮ'], ['にぽん']);
type('四', ['よん', 'シ', 'shi', 'si'], ['四', 'しち']);
type('一つ', ['hitotu', 'hitotsu'], ['一つ']);
type('オーストラリア', ['o-sutoraria', 'oosutoraria', 'おーすとらりあ']);
type('三階', ['sangai', 'さんかい'], ['さんがいです']);
const next = applySetAnswer(saved, c, true, day);
assert.deepEqual(next[c.id], stat(3, 0, 3));
assert.deepEqual(applySetAnswer(next, c, false, day)[c.id], stat(3, 1, 0));
assert.deepEqual(applySetAnswer(undefined, b, false, day), { [b.id]: stat(0, 1, 0) });
assert.deepEqual(saved[c.id], stat(2, 0, 2));
const results = [a, a, c, d].map(item => ({ question: { item }, isCorrect: item !== a }));
const report = summarizeSetRound(results, sample, saved, { ...next, [e.id]: mastered });
assert.deepEqual(report, { total: 4, correct: 2, wrongItems: [a], newlyMastered: [c] });
console.log('四态、加权 6/4/2/1 与雷区加 2、混合 4/3/3、专项和重练、直打别名与小结去重通过');

const memory = new Map();
let failWrite = false;
let writes = 0;
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem(key, value) {
    if (failWrite) throw new Error('空间不足');
    if (key === saveKey) writes++;
    memory.set(key, value);
  },
  removeItem: key => memory.delete(key)
};

const data = loadSave(storage);
assert.equal(data.version, 1);
assert.equal(Object.keys(data.settings).length, 12);
assert.deepEqual(data.sets, {});

const old = { ...data };
delete old.sets;
const oldText = JSON.stringify(old);
assert.deepEqual(parseImportJson(oldText), old);
writeSave(old, storage);
assert.deepEqual(loadSave(storage).sets, {});
assert.equal(JSON.stringify(old), oldText);
assert.equal(storage.getItem(saveKey), oldText);

const withSets = { ...data, sets: saved };
assert.deepEqual(parseImportJson(exportJson(withSets)), withSets);

const invalid = [null, [], 1, { a: null }, { a: [] }, { a: {} }];
for (const key of ['right', 'wrong', 'streak']) {
  for (const value of [-1, 1.5, '1', undefined]) invalid.push({ a: { ...weak, [key]: value } });
}
for (const lastDate of ['2026-2-01', '2026-02-30', '2026-13-01', null, 123]) {
  invalid.push({ a: { ...weak, lastDate } });
}

for (const sets of invalid) {
  const bad = { ...data, sets };
  assert.throws(() => parseImportJson(JSON.stringify(bad)), /集合专练/);
  assert.throws(() => writeSave(bad, storage), /集合专练/);
}

const local = { ...data, sets: { a: weak, b: mastered }, updatedAt: '2026-11-01T01:00:00Z' };
const remote = { ...data, sets: { b: practicing, c: weak }, updatedAt: '2026-11-02T01:00:00Z' };
const combined = { a: weak, b: mastered, c: weak };
assert.deepEqual(mergeSave(old, old).sets, {});
for (const [x, y] of [[local, remote], [remote, local]]) {
  assert.deepEqual(mergeSave(x, old).sets, x.sets);
  assert.deepEqual(mergeSave(old, x).sets, x.sets);
  assert.deepEqual(mergeSave(x, y).sets, combined);
  assert.deepEqual(mergeSave(x, y, local).sets, { ...combined, b: practicing });
  assert.deepEqual(mergeSave(x, y, remote).sets, combined);
}

// 模拟同步后只在一端改动，另一端即使次数更多，也不应覆盖这次改动。
globalThis.localStorage = storage;
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
globalThis.document = new EventTarget();
const settings = { ...data.settings, gistToken: 'test', gistId: 'test' };
writeSave({ ...local, settings });
let cloud = { ...remote };
globalThis.fetch = async (url, { method, body }) => {
  if (method === 'PATCH') cloud = JSON.parse(JSON.parse(body).files['jp_study_save.json'].content);
  const files = { 'jp_study_save.json': { content: JSON.stringify(cloud) } };
  return { ok: true, json: () => ({ id: 'test', files }) };
};
const sync = connectAutoSync({}, () => {});
const baseline = () => JSON.parse(storage.getItem('jp_gist_base_v1')).sets;
assert.ok(await sync());
assert.deepEqual(baseline(), combined);
cloud.sets.b = practicing;
assert.ok(await sync());
assert.deepEqual(baseline(), { ...combined, b: practicing });
assert.deepEqual(loadSave().sets, baseline());
console.log('存档版本 1、设置 12 项，新旧备份、拒绝 ' + invalid.length + ' 种非法记录、三路合并和两次模拟 Gist 同步通过');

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
    if (selector.startsWith('.')) return all(this, selector.slice(1))[0];
    return walk(this).find(n => n.tag === selector);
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

const requests = [];
globalThis.fetch = async url => {
  if (!(url instanceof URL)) return { status: 404 };
  const file = url.pathname.split('/data/')[1];
  if (['sets.json', 'kana.json'].includes(file)) requests.push(file);
  return { ok: true, json: () => JSON.parse(readFileSync(url)) };
};
const find = name => main.querySelector('.' + name);
const byTag = tag => walk(main).filter(n => n.tag === tag);
const button = label => byTag('button').find(n => n.textContent?.startsWith(label));
const click = label => button(label).click();
const press = key => window.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key }));
const refresh = () => window.dispatchEvent(Object.assign(new Event('storage'), { key: saveKey }));
const words = () => walk(main).map(n => n.textContent).join(' ');
const submit = text => {
  const input = main.querySelector('input');
  input.value = text;
  main.querySelector('form').onsubmit(new Event('submit'));
};

Object.assign(data.settings, { enableAnimeMedia: false, enableSound: false, speechRate: .9 });
writeSave(data);
await import('../src/app.js');
await flush();
assert.ok(find('study'));
const enter = new Event('click');
Object.defineProperty(enter, 'target', { value: nav.children[3] });
nav.dispatchEvent(enter);
await flush();
assert.ok(find('drill-home'));
assert.equal(button('综合刷题')['aria-pressed'], 'true');
assert.deepEqual(requests, []);
click('集合专练');
assert.deepEqual(requests, ['sets.json', 'kana.json']);
assert.match(words(), /正在读取/);
click('综合刷题');
await flush();
assert.ok(find('drill-home'));
click('集合专练');
await flush();
assert.equal(all(main, 'magnet').length, 12);
assert.match(words(), /总已熟 0 \/ 258/);
assert.deepEqual(all(main, 'magnet').map(n => n.dataset.theme), categories.map(set => set.theme));
assert.equal(byTag('progress').length, 12);
assert.equal(byTag('details').length, 0);
assert.equal(words().includes(a.tip), false);

memory.set('jp_speech_prefs_v1', JSON.stringify({ audioSource: 'youdao' }));
const audio = [];
const played = [];
globalThis.Audio = class {
  constructor(url) {
    this.term = new URL(url).searchParams.get('audio');
    audio.push(this.term);
    queueMicrotask(() => this.onloadedmetadata?.());
  }

  play() {
    played.push([this.term, this.playbackRate]);
    this.onplaying();
  }

  pause() {}

  removeAttribute() {}

  load() {}
};

const group = categories[9];
const initial = { [a.id]: mastered, [group.items.at(-2).id]: practicing };
writeSave({ ...loadSave(), sets: initial });
refresh();
assert.match(words(), /总已熟 1 \/ 258/);
all(main, 'magnet')[9].click();
assert.ok(find('set-overview'));
assert.deepEqual(audio, group.items.slice(0, 12).map(item => item.kana));
assert.equal(byTag('tr').length, group.items.length);
assert.ok(byTag('rt').length && !byTag('details')[0].open);
assert.match(words(), /练法与快捷键说明/);
click('只看雷区');
assert.equal(byTag('tr').length, 18);
refresh();
assert.equal(byTag('tr').length, 18);
click('全部');
assert.equal(byTag('tr').length, 21);
await flush();
click('🔊');
assert.deepEqual(played, [['いっぽん', .9]]);

// 固定从末尾抽词，题型与选项不换位，便于核对每次播放和写入。
const random = Math.random;
Math.random = () => .99999;
writes = 0;
click('开始练习');
assert.equal(find('sub-tabs'), undefined);
assert.equal(byTag('rt').length, 0);
assert.equal(all(main, 'option').length, 4);
assert.ok(group.items.slice(-10).every(item => audio.includes(item.kana)));
assert.equal(audio.length, 21);
await flush();

failWrite = true;
press('2');
assert.match(walk(main).find(n => n.role === 'alert').textContent, /未能保存/);
assert.equal(writes, 0);
failWrite = false;
press('2');
assert.equal(writes, 1);
assert.equal(loadSave().sets[group.items.at(-1).id].wrong, 1);
assert.deepEqual(loadSave().studyDays, [day]);
assert.ok(find('drill-miss'));

press(' ');
assert.deepEqual(played.at(-1), ['いちだい', .9]);
press('Enter');
assert.ok(find('set-listen'));
assert.deepEqual(played.at(-1), ['いちまい', .9]);
assert.equal(played.length, 3);

press('ArrowLeft');
assert.ok(find('set-review'));
press('1');
press('ArrowRight');
assert.equal(played.length, 3);
press(' ');
assert.equal(played.length, 4);

find('option').click();
assert.equal(writes, 2);
press('Enter');
const input = main.querySelector('input');
input.value = 'ik';
assert.ok(press('1') && press(' '));
refresh();
assert.equal(main.querySelector('input'), input);

const back = find('history-back');
back.onpointerdown({ button: 0 });
await wait(475);
back.onpointerup();
assert.equal(find('history-menu').hidden, false);
assert.equal(all(main, 'history-entry').length, 2);
all(main, 'history-entry')[1].click();
assert.ok(find('set-review'));
assert.equal(main.querySelector('input'), undefined);
press(' ');
assert.deepEqual(played.at(-1), ['いちだい', .9]);

find('history-forward').oncontextmenu(new Event('contextmenu'));
assert.equal(all(main, 'history-entry').length, 2);
find('history-live').click();
assert.equal(main.querySelector('input'), input);
assert.equal(input.value, 'ik');
assert.equal(writes, 2);

for (let i = 2; i < 10; i++) {
  const item = group.items.at(-1 - i);
  if (i === 2) submit('ikko');
  else if (i === 5) submit(item.kana);
  else if (i === 8) submit('さんかい');
  else press('1');
  assert.ok(find('feedback'));
  assert.equal(writes, i + 1);
  press('Enter');
}

assert.ok(find('set-summary') && !find('sub-tabs'));
assert.match(words(), /9 \/ 10 题 · 正确率 90%/);
assert.match(words(), /恭喜/);
press('ArrowLeft');
find('history-forward').oncontextmenu(new Event('contextmenu'));
click('返回本轮小结');
assert.ok(find('set-summary'));
assert.equal(writes, 10);

click('再刷本轮错题（1 项）');
assert.match(words(), /第 1 \/ 1 题/);
assert.ok(find('history-back').disabled);
click('退出本轮');

click('防坑四选一');
click('只刷雷区/易错（19 项）');
assert.match(words(), /第 1 \/ 19 题/);
for (let i = 0; i < 19; i++) {
  press('2');
  press('Enter');
}
click('再刷本轮错题（19 项）');
assert.match(words(), /第 1 \/ 19 题/);
click('退出本轮');
click('← 返回冰箱贴墙');
assert.match(words(), /易错 19/);

find('magnet').click();
assert.ok(audio.includes('ちゅうごく'));
click('防坑四选一');
click('开始练习');
assert.ok(byTag('rt').length);
click('退出本轮');
click('← 返回冰箱贴墙');

all(main, 'magnet')[1].click();
assert.ok(audio.includes('に') && audio.includes('よん'));
click('综合刷题');
press('1');
assert.equal(writes, 29);
assert.deepEqual(requests, ['sets.json', 'kana.json']);
Math.random = random;

// 单独模拟首次加载失败，重试成功后离开刷题页，旧卡片不再响应快捷键。
const controller = new AbortController();
let attempts = 0;
const page = new Control('section');
main.replaceChildren(page);
await renderDrillPage(page, {
  books: JSON.parse(read('data/drills/manifest.json')),
  loadDrill: book => JSON.parse(read(book.file)),
  loadSets: async () => {
    if (++attempts === 1) throw new Error('断网');
    return categories;
  },
  loadKana: async () => JSON.parse(read('data/kana.json')),
  saveSet: () => { writes++; },
  data,
  signal: controller.signal
});
click('集合专练');
await flush();
assert.match(words(), /读取失败/);
click('重试');
await flush();
assert.equal(attempts, 2);
find('magnet').click();
click('防坑四选一');
click('开始练习');
assert.ok(find('set-card'));
controller.abort();
press('1');
assert.equal(writes, 29);
console.log('懒加载 0→1、预热 12→21、三题型、保存失败重试、同步保护、回看与输入恢复通过');
console.log('普通 10 题、专项 19 项、重练 1 和 19 项，答题写入 29 次，回看重复写入 0 次');
console.log('v1.7.0 自检全部通过');
