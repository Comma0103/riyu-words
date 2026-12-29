import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { createHistoryNav, createHistoryState } from '../src/historyNav.js';
import { renderStudyPage } from '../src/pages/study.js';
import { renderDrillPage } from '../src/pages/drill.js';
import { renderExam } from '../src/exam.js';
import { renderKanaPage } from '../src/pages/kana.js';
import { loadSave, writeSave } from '../src/store.js';
import { applyDrillAnswer } from '../src/drill.js';

const state = createHistoryState();
const indices = list => list.map(entry => entry.index);
state.goBack();
state.goForward();
assert.equal(state.cursor, null);
assert.ok(!state.canBack() && !state.canForward());
assert.deepEqual(state.backList(), []);
assert.deepEqual(state.forwardList('现题'), []);
for (const word of ['学生', '先生', '教授']) state.push(word);
assert.deepEqual(indices(state.backList()), [2, 1, 0]);
state.goBack();
state.goBack();
assert.deepEqual(indices(state.backList()), [0]);
assert.deepEqual(indices(state.forwardList('现题')), [2, null]);
assert.deepEqual(state.forwardList('现题').at(-1), { index: null, label: '现题' });
state.goTo(0);
state.goBack();
assert.equal(state.cursor, 0);
assert.ok(!state.canBack() && state.canForward());
state.goForward();
assert.equal(state.cursor, 1);
state.goForward();
state.goForward();
assert.equal(state.cursor, null);
state.goTo(2);
state.goTo(-1);
assert.equal(state.cursor, 2);
state.goLive();
assert.equal(state.cursor, null);

// 模拟节点移入、移出页面，既检查显示内容，也核对回到现题时是否仍是原控件。
class Control extends EventTarget {
  constructor(tag, name = '') {
    super();
    this.tag = tag;
    this.className = name;
    this.children = [];
    this.textContent = '';
    this.style = {};
    this.dataset = {};
    this.classList = { toggle() {} };
  }

  get firstElementChild() { return this.children[0]; }

  get isConnected() { return this === page || !!this.parentNode?.isConnected; }

  append(...items) {
    for (const node of items) {
      if (node instanceof Control) {
        const prev = node.parentNode;
        if (prev) prev.children.splice(prev.children.indexOf(node), 1);
        node.parentNode = this;
      }
      this.children.push(node);
    }
  }

  replaceChildren(...items) {
    for (const node of this.children) if (node instanceof Control) node.parentNode = null;
    this.children = [];
    this.append(...items);
  }

  contains(node) { return walk(this).includes(node); }

  setAttribute(name, value) { this[name] = String(value); }

  focus() { document.activeElement = this; }

  click() { if (!this.disabled) this.onclick(); }

  closest(selector) { return selector.split(', ').includes(this.tag) ? this : null; }

  querySelector(selector) { return this.querySelectorAll(selector)[0]; }

  querySelectorAll(selector) {
    if (selector === '.answers button') return find('answers', this)?.children ?? [];
    if (selector.startsWith('select[')) return this.querySelectorAll('select').filter(n => selector.includes(n.name));
    if (selector.startsWith('.')) return all(selector.slice(1), this);
    return walk(this).filter(n => n.tag === selector);
  }
}

const page = new Control('main');
const walk = node => [node, ...node.children.filter(n => n instanceof Control).flatMap(walk)];
const all = (name, root = page) => walk(root).filter(n => n.className.split(' ').includes(name));
const find = (name, root) => all(name, root)[0];
const content = node => walk(node).map(n => n.textContent).join(' ');
const button = text => walk(page).find(n => n.tag === 'button' && n.textContent === text);
const click = name => find(name).click();
const menu = () => find('history-menu');
const entries = () => menu().children;
const back = () => find('history-back');
const forward = () => find('history-forward');
const key = (key, target) => {
  const event = Object.assign(new Event('keydown', { cancelable: true }), { key });
  if (target) Object.defineProperty(event, 'target', { value: target });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

const memory = new Map();
let writes = 0;
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem(key, value) {
    writes++;
    memory.set(key, value);
  }
};
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
globalThis.localStorage = storage;
globalThis.document = Object.assign(new EventTarget(), {
  createElement: tag => new Control(tag),
  createDocumentFragment: () => new Control('fragment'),
  activeElement: new Control('body')
});
const read = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)));
const words = read('decks/biaori-1').slice(0, 5);
const [deck] = read('manifest');
const today = '2026-12-14';
const sounds = [];
const speak = text => sounds.push(text);
const data = loadSave();
const { settings } = data;
Object.assign(settings, { dailyNewLimit: 5, enableAnimeMedia: false, enableSound: false });

async function hold(arrow, move = 0) {
  arrow.onpointerdown({ clientX: 10, clientY: 10, button: 0 });
  arrow.onpointermove({ clientX: 10 + move, clientY: 10 });
  await wait(485);
  arrow.onpointerup();
  arrow.click();
  assert.equal(menu().hidden, move > 10);
}

function rightClick(arrow) {
  const event = new Event('contextmenu', { cancelable: true });
  arrow.oncontextmenu(event);
  assert.ok(event.defaultPrevented && !menu().hidden);
  assert.equal(menu().role, 'menu');
  assert.ok(entries().every(n => n.role === 'menuitem'));
}

async function testNav() {
  const events = new AbortController();
  const nav = createHistoryNav({
    signal: events.signal,
    getLabel: n => String(n),
    onChange: item => seen.push(item)
  });
  const seen = [];
  page.replaceChildren(nav.element);
  assert.ok(back().disabled && forward().disabled && find('history-live').hidden);
  for (let i = 1; i <= 5; i++) nav.push(i);
  await hold(back(), 11);

  back().onpointerdown({ clientX: 0, clientY: 0, button: 0 });
  await wait(480);
  assert.ok(!menu().hidden);
  back().onpointermove({ clientX: 0, clientY: 12 });
  back().onpointerup();
  back().click();
  assert.ok(menu().hidden);

  await hold(back(), 10);
  assert.deepEqual(seen, []);
  assert.deepEqual(entries().map(n => n.textContent), ['5', '4', '3', '2', '1']);
  entries()[2].click();
  assert.deepEqual(seen, [3]);
  assert.ok(menu().hidden && !find('history-live').hidden);
  nav.setLiveLabel('返回结果');
  rightClick(forward());
  assert.deepEqual(entries().map(n => n.textContent), ['4', '5', '返回结果']);
  document.dispatchEvent(new Event('pointerdown'));
  assert.ok(menu().hidden);
  rightClick(back());
  document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(nav.current, 3);
  assert.ok(menu().hidden);
  forward().onpointerdown({ button: 0 });
  forward().onpointerup();
  forward().click();
  assert.equal(nav.current, 4);
  rightClick(forward());
  entries().at(-1).click();
  assert.ok(forward().disabled && find('history-live').hidden);
  assert.deepEqual(seen, [3, 4, null]);
  events.abort();
  console.log('空历史、前进后退、任意跳选、短按、长按、11px 移动取消、右键、点外部与 Escape 通过');
}

async function study() {
  const events = new AbortController();
  let persists = 0;
  let allow = true;
  renderStudyPage(page, {
    deck,
    words,
    data,
    today,
    speak,
    grammar: { particles: [], changes: [] },
    deckOf: () => deck.id,
    signal: events.signal,
    persist() {
      persists++;
      return allow;
    }
  });

  assert.ok(back().disabled);
  key('1');
  allow = false;
  click('next');
  assert.ok(back().disabled);

  allow = true;
  click('next');
  click('slash');
  key('2');
  click('next');

  const current = find('answers');
  const saved = persists;
  const reads = sounds.length;
  back().click();
  assert.ok(!find('slash') && find('dict-links') && find('word-meaning'));
  assert.match(content(page), /回看第 3 .*答错了/);
  for (const shortcut of ['x', 'X', '1', '2', '3', '4']) key(shortcut);
  key(' ');
  assert.equal(sounds.at(-1), words[2].kana);

  await hold(back());
  entries().at(-1).click();
  assert.match(content(page), /回看第 1 .*答对了/);
  assert.ok(back().disabled);
  forward().click();
  assert.match(content(page), /回看第 2 .*已斩/);
  key('Enter');
  click('history-live');
  assert.equal(find('answers'), current);
  assert.equal(sounds.length, reads + 1);
  assert.equal(persists, saved);

  for (let i = 0; i < 8 && find('slash'); i++) click('slash');
  assert.match(content(page), /今天的计划已完成/);
  const done = persists;
  key('ArrowLeft');
  rightClick(forward());
  assert.equal(entries().at(-1).textContent, '返回今日完成');
  key('Escape');
  assert.ok(menu().hidden && !find('history-live').hidden);
  key('Escape');
  assert.match(content(page), /今天的计划已完成/);
  assert.equal(persists, done);
  events.abort();
  console.log('学习推进失败不记历史，连过 3 词后回看、斩词与数字键保护、初见只读一次、完成页返回通过');
}

async function drill() {
  const events = new AbortController();
  const bank = read('drills/biaori-1');
  let count = 0;
  let drill = data.drill;
  await renderDrillPage(page, {
    data,
    books: read('drills/manifest'),
    loadDrill: async () => bank,
    signal: events.signal,
    speak,
    saveDrill(question, correct) {
      count++;
      drill = applyDrillAnswer(drill, question, correct, today);
      return drill;
    }
  });

  button('只刷本考点').click();
  assert.ok(back().disabled);
  key('4');
  assert.ok(back().disabled && find('feedback'));
  key('Enter');

  const second = find('drill-card');
  back().click();
  assert.ok(find('drill-review'));
  assert.equal(find('drill-review'), find('drill-card'));
  assert.match(content(page), /回看第 1 .*你的答案是「は」/);
  assert.ok(find('related-words') && !find('next'));
  key('1');
  key(' ');
  assert.equal(sounds.at(-1), bank.questions[0].fullJp);
  key('ArrowRight');
  assert.equal(second, find('drill-card'));

  key('1');
  const revealed = find('drill-feedback');
  key('ArrowLeft');
  assert.match(content(page), /回看第 1 /);
  key('Enter');
  assert.equal(find('drill-feedback'), revealed);
  key('Enter');
  key('2');
  key('Enter');

  const tiles = [...find('order-tiles').children];
  tiles[0].click();
  const chosen = find('order-slots').firstElementChild;
  rightClick(back());
  entries().at(-1).click();
  assert.match(content(page), /回看第 1 /);
  click('history-live');
  assert.equal(find('order-slots').firstElementChild, chosen);
  assert.ok(tiles.every((tile, i) => find('order-tiles').children[i] === tile));
  assert.equal(count, 3);

  tiles.slice(1).forEach(tile => tile.click());
  button('检查答案').click();
  key('Enter');
  key('3');
  key('Enter');

  const report = find('drill-summary');
  assert.ok(report);
  await hold(back());
  assert.equal(entries().length, 5);
  entries().at(-1).click();
  assert.match(content(page), /回看第 1 \/ 5/);
  rightClick(forward());
  assert.equal(entries().at(-1).textContent, '返回本轮诊断');
  entries().at(-1).click();
  assert.equal(find('drill-summary'), report);
  assert.equal(count, 5);

  button('再来一轮').click();
  assert.ok(back().disabled);
  events.abort();
  console.log('刷题 5 题只保存 5 次，未答、揭晓、拼句、跳看解析、返回诊断与新轮清空通过');
}

async function exam(title) {
  const events = new AbortController();
  const wrongPractice = title === '错题本专练';
  const records = Object.fromEntries(words.map(w => [w.id, { wrongCount: 1 }]));
  writeSave({ ...data, records });
  const before = writes;
  let left = false;
  renderExam(page, {
    title,
    pool: words,
    count: 3,
    allWords: words,
    settings,
    speak,
    estimate: title === '词汇量自测',
    wrongPractice,
    signal: events.signal,
    back: () => { left = true; }
  });

  for (let i = 0; i < 3; i++) {
    const word = words[i];
    if (i) {
      const current = find('answers');
      back().click();
      key('1');
      key(' ');
      assert.equal(sounds.at(-1), words[i - 1].kana);
      key('Escape');
      assert.equal(find('answers'), current);
    }
    key('1');
    const line = find('exam-card').children[1];
    assert.equal(line.textContent, word.kanji + '（' + word.kana + '） · ' + word.meaningCn);
    key('Enter');
  }

  assert.match(content(page), /测验完成.*答对 3 \/ 3 题/);
  await hold(back());
  entries().at(-1).click();
  assert.ok(find('study-example'));
  key('ArrowRight');
  assert.match(content(page), /回看第 2 /);
  rightClick(forward());
  assert.equal(entries().at(-1).textContent, '返回测验结果');
  entries().at(-1).click();
  assert.match(content(page), /测验完成.*答对 3 \/ 3 题/);
  assert.equal(writes - before, wrongPractice ? 3 : 0);

  button('返回词书').click();
  assert.ok(left && !key('ArrowLeft'));
  events.abort();
}

// 只补上五十音页面通过 innerHTML 创建的固定控件。
async function kana() {
  const events = new AbortController();
  const panel = new Control('section', 'kana-practice');
  const form = new Control('form');
  const review = new Control('div', 'practice-review');
  const filters = { 题型: '假名写罗马音', 字形: '平假名', 范围: '全部', 粒度: '单假名' };
  const select = name => panel.querySelector('select[name="' + name + '"]');
  for (const [name, value] of Object.entries(filters)) {
    panel.append(Object.assign(new Control('select'), { name, value }));
  }

  page.replaceChildren(panel);
  for (const name of ['kana-grid', 'selection', 'reading', 'replay', 'origins', 'reset-kana']) {
    page.append(new Control('div', name));
  }
  panel.append(new Control('div', 'bar-actions'), new Control('p', 'practice-count'), form, review);
  const fields = ['kind', 'practice-prompt', 'word-clue', 'practice-answer', 'practice-feedback', 'submit', 'sound'];
  for (const name of fields) form.append(new Control('div', name));
  const submit = () => form.onsubmit({ preventDefault() {} });
  globalThis.fetch = async () => Response.json(read('kana'));

  await renderKanaPage(page, {
    settings,
    speak,
    loadWords: async () => [words[0]],
    signal: events.signal
  });

  const before = writes;
  find('practice-answer').firstElementChild.value = 'xxx';
  await submit();
  assert.ok(back().disabled);
  await submit();
  const input = find('practice-answer').firstElementChild;
  input.value = 'ka';
  for (const target of [input, select('题型'), new Control('textarea')]) {
    for (const code of ['ArrowLeft', 'ArrowRight', 'Escape']) assert.ok(!key(code, target));
  }

  key('ArrowLeft');
  assert.ok(form.hidden && !review.hidden && find('practice-origins', review));
  assert.match(content(review), /xxx.*正确答案 · あ · a/);
  find('replay', review).click();
  assert.equal(sounds.at(-1), 'あ');
  click('history-live');
  assert.ok(!form.hidden && review.hidden);
  assert.equal(find('practice-answer').firstElementChild, input);
  assert.equal(input.value, 'ka');

  select('粒度').value = '真词';
  await select('粒度').onchange();
  find('practice-answer').firstElementChild.value = 'gakusei';
  await submit();
  await submit();

  select('题型').value = '罗马音拼假名';
  await select('题型').onchange();
  const slots = find('kana-slots');
  all('tile')[0].click();
  const first = slots.firstElementChild;
  back().click();
  assert.ok(find('kana-word-card', review));
  find('replay', review).click();
  assert.equal(sounds.at(-1), words[0].kana);

  await hold(back());
  entries()[0].click();
  assert.match(content(review), /回看第 1 \/ 2/);
  key('ArrowRight');
  assert.match(content(review), /回看第 2 \/ 2/);
  key('Escape');
  assert.equal(find('kana-slots').firstElementChild, first);
  assert.equal(writes - before, 2);

  back().click();
  await select('范围').onchange();
  assert.ok(review.hidden && !form.hidden);
  assert.equal(writes - before, 2);
  events.abort();
  console.log('五十音单假名和真词共写入 2 次，回看点读、错题字源、输入与假名槽恢复、筛选与光标保护通过');
}

const original = Math.random;
try {
  await testNav();
  Math.random = () => .999;
  await study();
  for (const title of ['阶段抽测', '错题本专练', '词汇量自测']) await exam(title);
  console.log('3 类测验答题与结果页回看通过，错题清零 3 次，回看重复写入 0 次');
  Math.random = () => 0;
  await drill();
  await kana();
} finally {
  Math.random = original;
}
console.log('v1.6.1 自检全部通过');
