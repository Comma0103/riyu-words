import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSave } from '../src/store.js';
import { afterAnswer, buildSessionBatch, pickChoices } from '../src/quiz.js';
import { getActiveQuestions, questions } from '../src/questions/index.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFileSync(join(root, name), 'utf8');
let longest = 0;
let fileCount = 0;

function checkFolder(folder) {
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    assert.notEqual(entry.name, 'node_modules', '仓库内有依赖目录');
    const name = join(folder, entry.name);
    if (entry.isDirectory()) checkFolder(name);
    if (!/\.(?:m?js|css|html|py)$/.test(name)) continue;
    const lines = read(name).trimEnd().split(/\r?\n/);
    const limit = lineLimit(name);
    assert.ok(lines.length <= limit, name + ' 超过 ' + limit + ' 行');
    assert.ok(lines.every(line => [...line].length <= MAX_LINE_WIDTH), name + ' 有行超过 ' + MAX_LINE_WIDTH + ' 个字符');
    longest = Math.max(longest, lines.length);
    fileCount++;
  }
}

checkFolder('');
assert.deepEqual(JSON.parse(read('package.json')), { private: true, type: 'module' });
console.log(`代码：${fileCount} 个文件，最长 ${longest} 行，第三方依赖 0 个`);

const manifest = JSON.parse(read('data/manifest.json'));
for (const id of ['biaori-1', 'acg-core']) assert.ok(manifest.some(deck => deck.id === id));
const words = [];
const keys = ['id', 'deckId', 'lesson', 'kanji', 'kana', 'pitch', 'pos', 'transitivity', 'pairWordId',
  'meaningCn', 'originHint', 'mnemonic', 'emoji', 'imageUrl', 'audioUrl', 'examples'];

for (const deck of manifest) {
  const entries = JSON.parse(read(deck.file));
  assert.equal(entries.length, deck.wordCount);
  assert.ok(entries.length >= (deck.id === 'biaori-1' ? 30 : 15));

  for (const word of entries) {
    assert.deepEqual(Object.keys(word).sort(), [...keys].sort());
    assert.equal(word.deckId, deck.id);
    assert.ok(Number.isInteger(word.lesson) && word.lesson >= 1 && word.lesson <= 48);
    assert.ok(keys.filter(k => !['examples', 'lesson'].includes(k)).every(k => typeof word[k] === 'string'));
    for (const key of ['id', 'kanji', 'kana', 'pitch', 'pos', 'meaningCn']) assert.ok(word[key].trim());
    assert.ok(['', 'auto', 'trans'].includes(word.transitivity));
    assert.ok(Array.isArray(word.examples) && word.examples.length > 0);

    for (const example of word.examples) {
      for (const key of ['jp', 'cn', 'kana', 'source']) assert.ok(example[key].trim());
      assert.ok(Array.isArray(example.grammarIds));
    }
  }
  words.push(...entries);
  console.log(deck.title + '：' + entries.length + ' 词，字段、读音、例句齐全');
}
assert.equal(new Set(words.map(w => w.id)).size, words.length);

const textbook = words.filter(w => w.deckId === 'biaori-1');
const originalLessons = [
  '学生 先生 留学生 教授 店員 会社員 大学 父 中国人 日本人',
  '本 鉛筆 傘 靴 新聞 辞書 カメラ テレビ 机 かばん 時計 写真'
];
for (const [i, list] of originalLessons.entries()) {
  for (const [j, kanji] of list.split(' ').entries()) {
    const id = 'biaori1_0' + (i + 1) + '_' + String(j + 1).padStart(2, '0');
    const original = textbook.find(w => w.id === id);
    assert.equal(original?.kanji, kanji, id);
    assert.equal(original.lesson, i + 1, id);
  }
}
console.log('原有前两课 22 个词条的 ID、词形和课次均正确');

assert.ok(['名', '动1', '动2', '动3', '形1'].every(pos => textbook.some(w => w.pos === pos)));
for (const [auto, trans] of [['始まる', '始める'], ['決まる', '決める']]) {
  const a = textbook.find(w => w.kanji === auto);
  const b = textbook.find(w => w.kanji === trans);
  assert.deepEqual([a.transitivity, b.transitivity], ['auto', 'trans']);
  assert.deepEqual([a.pairWordId, b.pairWordId], [b.id, a.id]);
}
assert.ok(textbook.find(w => w.kanji === '手紙').originHint);

const { settings } = loadSave({ getItem: () => null });
const word = words[0];
const ids = active => active.map(q => q.id);
const basic = ['jp-to-cn', 'cn-to-jp', 'kanji-to-kana', 'cloze'];
assert.deepEqual(ids(questions.filter(q => q.defaultOn)), basic);
assert.deepEqual(ids(getActiveQuestions(word, settings)), basic);
for (const kanji of ['かばん', 'テレビ']) {
  const kanaWord = textbook.find(w => w.kanji === kanji);
  assert.ok(!ids(getActiveQuestions(kanaWord, settings)).includes('kanji-to-kana'));
}
const unmatched = { ...word, examples: [{ jp: 'おはよう。' }] };
assert.ok(!ids(getActiveQuestions(unmatched, settings)).includes('cloze'));
for (const [key, id] of [['enableListening', 'listen'], ['enableSpelling', 'spell']]) {
  assert.deepEqual(ids(getActiveQuestions(word, { ...settings, [key]: true })), [...basic, id]);
}
const enabled = { ...settings, enableListening: true, enableSpelling: true };
assert.deepEqual(ids(getActiveQuestions(word, enabled)), [...basic, 'listen', 'spell']);
console.log('题型：默认 4 种，两项开关可独立启用，全部开启共 6 种；出题条件通过');

for (const target of textbook) {
  const choices = pickChoices(target, [...textbook, target]);
  assert.equal(choices.length, 4);
  assert.ok(choices.includes(target));
  for (const key of ['id', 'kanji', 'kana', 'meaningCn']) {
    assert.equal(new Set(choices.map(w => w[key])).size, 4);
  }
  if (target.pos === '名') assert.ok(choices.every(w => w.pos === '名'));
}
const queue = buildSessionBatch(textbook, w => getActiveQuestions(w, enabled));
const group = textbook.slice(0, 5);
assert.equal(queue.length, 10);
assert.deepEqual(queue.slice(0, 5).map(step => step.word), group);
assert.ok(queue.slice(0, 5).every(step => step.firstMeet && step.question.id === 'jp-to-cn'));
const quizzes = queue.slice(5);
assert.deepEqual(quizzes.map(step => step.word), group);
assert.ok(quizzes.every(step => !step.firstMeet && step.question.id !== 'jp-to-cn'
  && getActiveQuestions(step.word, enabled).includes(step.question)));
const missed = quizzes[0];
let rest = afterAnswer(quizzes, false);
assert.deepEqual(rest, [...quizzes.slice(1), missed]);
while (rest.length > 1) rest = afterAnswer(rest, true);
assert.deepEqual(afterAnswer(rest, false), [missed]);
assert.deepEqual(afterAnswer(rest, true), []);
console.log('小循环：5 道初见题，5 道巩固题，四选一无重复，连续答错两次后答对才出组');
console.log('阶段 2 自检全部通过');
