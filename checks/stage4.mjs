import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conjugateVerb } from '../src/conjugator.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFileSync(join(root, name), 'utf8');
const json = name => JSON.parse(read(name));
const lengths = [];
function visit(dir) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    assert.notEqual(entry.name, 'node_modules', '仓库含第三方依赖目录');
    const path = join(dir, entry.name);
    if (entry.isDirectory()) visit(path);
    else if (/\.(?:html|css|m?js)$/.test(path)) {
      const lines = read(path).trimEnd().split(/\r?\n/);
      assert.ok(lines.length <= 200, path + ' 超过 200 行');
      assert.ok(lines.every(line => [...line].length <= 110), path + ' 有行超过 110 字符');
      lengths.push(lines.length);
    }
  }
}
visit('');
assert.deepEqual(json('package.json'), { private: true, type: 'module' });
console.log(`代码与脚本 ${lengths.length} 个，最长 ${Math.max(...lengths)} 行，第三方依赖 0 个`);

const keys = ['basic', 'masu', 'te', 'ta', 'nai', 'potential', 'volitional', 'ba',
  'passive', 'causative', 'causativePassive', 'imperative'];
const groups = {
  '动1': [
    '買う かう 買います 買って 買った 買わない 買える 買おう 買えば 買われる 買わせる 買わされる 買え',
    '待つ まつ 待ちます 待って 待った 待たない 待てる 待とう 待てば 待たれる 待たせる 待たされる 待て',
    '帰る かえる 帰ります 帰って 帰った 帰らない 帰れる 帰ろう 帰れば 帰られる 帰らせる 帰らされる 帰れ',
    '死ぬ しぬ 死にます 死んで 死んだ 死なない 死ねる 死のう 死ねば 死なれる 死なせる 死なされる 死ね',
    '読む よむ 読みます 読んで 読んだ 読まない 読める 読もう 読めば 読まれる 読ませる 読まされる 読め',
    '遊ぶ あそぶ 遊びます 遊んで 遊んだ 遊ばない 遊べる 遊ぼう 遊べば 遊ばれる 遊ばせる 遊ばされる 遊べ',
    '書く かく 書きます 書いて 書いた 書かない 書ける 書こう 書けば 書かれる 書かせる 書かされる 書け',
    '泳ぐ およぐ 泳ぎます 泳いで 泳いだ 泳がない 泳げる 泳ごう 泳げば 泳がれる 泳がせる 泳がされる 泳げ',
    '話す はなす 話します 話して 話した 話さない 話せる 話そう 話せば 話される 話させる 話させられる 話せ',
    '行く いく 行きます 行って 行った 行かない 行ける 行こう 行けば 行かれる 行かせる 行かされる 行け',
    'ある ある あります あって あった ない あれる あろう あれば あられる あらせる あらされる あれ',
    '問う とう 問います 問うて 問うた 問わない 問える 問おう 問えば 問われる 問わせる 問わされる 問え',
    '乞う こう 乞います 乞うて 乞うた 乞わない 乞える 乞おう 乞えば 乞われる 乞わせる 乞わされる 乞え'
  ],
  '动2': [
    '見る みる 見ます 見て 見た 見ない 見られる 見よう 見れば 見られる 見させる 見させられる 見ろ',
    '食べる たべる 食べます 食べて 食べた 食べない 食べられる 食べよう 食べれば 食べられる 食べさせる 食べさせられる 食べろ'
  ],
  '动3': [
    'する する します して した しない できる しよう すれば される させる させられる しろ',
    '勉強する べんきょうする 勉強します 勉強して 勉強した 勉強しない 勉強できる 勉強しよう 勉強すれば 勉強される 勉強させる 勉強させられる 勉強しろ',
    '来る くる 来ます 来て 来た 来ない 来られる 来よう 来れば 来られる 来させる 来させられる 来い'
  ]
};
let cases = 0;
for (const [pos, rows] of Object.entries(groups)) {
  for (const row of rows) {
    const [kanji, kana, ...endings] = row.split(' ');
    const values = [kanji, ...endings];
    assert.equal(values.length, keys.length, kanji);
    const expected = Object.fromEntries(keys.map((key, i) => [key, values[i]]));
    assert.deepEqual(conjugateVerb(kanji, kana, pos), expected, kanji);
    cases++;
  }
}
console.log(`动词活用：${cases} 个动词 × 12 种形式，${cases * 12} 项全部正确`);

const build = (...args) => execFileSync(process.execPath, [join(root, 'scripts/build-decks.mjs'), ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const manifestBefore = read('data/manifest.json');
console.log(build('--check').trim());
assert.equal(read('data/manifest.json'), manifestBefore, '只校验时改写了词数');
const manifest = JSON.parse(manifestBefore);
const minimum = { 'biaori-1': 160, 'biaori-2': 30, 'acg-core': 60 };
for (const [id, count] of Object.entries(minimum)) {
  const deck = manifest.find(d => d.id === id);
  assert.ok(deck.wordCount >= count, id + ' 词数不足');
  if (id.startsWith('biaori')) {
    const first = id === 'biaori-1' ? 1 : 25;
    assert.ok(json(deck.file).every(w => w.lesson >= first && w.lesson < first + 24));
  }
}
const words = new Map(manifest.flatMap(deck => json(deck.file)).map(w => [w.id, w]));
const grammar = json('data/grammar.json');
const pairs = grammar.pairs.map(pair => pair.map(id => words.get(id).kanji).join('/'));
for (const pair of ['始まる/始める', '決まる/決める', '入る/入れる', '開く/開ける', '閉まる/閉める',
  'つく/つける', '消える/消す', '集まる/集める', '変わる/変える', '見つかる/見つける']) {
  assert.ok(pairs.includes(pair), '缺少配对 ' + pair);
}
for (const word of '帰る 入る 要る 走る 切る 知る'.split(' ')) assert.ok(grammar.sandbox.note.includes(word));
const senses = { 'は': 2, 'が': 3, 'に': 6, 'で': 7, 'を': 2, 'へ': 1, 'と': 1, 'から・まで': 2, 'より': 2 };
for (const [label, n] of Object.entries(senses)) {
  const particle = grammar.particles.find(p => p.label === label);
  assert.ok(particle.uses.length >= n && particle.uses.every(use => use.jp && use.cn));
}
for (const [key, n] of Object.entries({ particles: 12, changes: 6, sandbox: 3 })) {
  const pool = grammar.practice[key];
  assert.ok(new Set(pool.map(q => q.prompt)).size >= n);
  assert.ok(pool.every(q => q.choices.length === 2 && new Set(q.choices).size === 2
    && q.choices.includes(q.answer) && q.reason.trim()));
}
const counts = Object.values(grammar.practice).map(pool => pool.length);
console.log(`语法：${pairs.length} 对自他动词，三个专题各有 ${counts.join(' / ')} 道二选一题`);

const temp = mkdtempSync(join(tmpdir(), 'jp-decks-'));
try {
  const word = { ...words.values().next().value, id: 'check-student', deckId: 'check' };
  const output = join(temp, 'out.json');
  for (const ext of ['json', 'csv', 'tsv']) {
    const input = join(temp, 'words.' + ext);
    if (ext === 'json') {
      writeFileSync(input, JSON.stringify([word]));
    } else {
      const delimiter = ext === 'csv' ? ',' : '\t';
      const quote = v => '"' + String(v).replaceAll('"', '""') + '"';
      const values = Object.values(word).map(v => quote(Array.isArray(v) ? JSON.stringify(v) : v));
      writeFileSync(input, '\uFEFF' + Object.keys(word).join(delimiter) + '\r\n' + values.join(delimiter));
    }
    build('--convert', input, 'check', output);
    assert.deepEqual(JSON.parse(readFileSync(output)), [word]);
  }
  const input = join(temp, 'bad.json');
  for (const patch of [{ pairWordId: 'missing' }, { meaningCn: ' ' },
    { examples: [{ ...word.examples[0], grammarIds: ['missing'] }] }]) {
    writeFileSync(input, JSON.stringify([{ ...word, ...patch }]));
    assert.throws(() => build('--convert', input, 'check', output));
    assert.deepEqual(JSON.parse(readFileSync(output)), [word], '失败时覆盖了原文件');
  }
  console.log('本地 JSON、CSV、TSV 均可转换，缺释义、坏配对和未知语法标签均被拒绝');
  cpSync(join(root, 'data'), join(temp, 'data'), { recursive: true });
  mkdirSync(join(temp, 'scripts'));
  const script = join(temp, 'scripts/build-decks.mjs');
  cpSync(join(root, 'scripts/build-decks.mjs'), script);
  const manifestPath = join(temp, 'data/manifest.json');
  const outdated = JSON.parse(manifestBefore);
  outdated[0].wordCount = 0;
  writeFileSync(manifestPath, JSON.stringify(outdated));
  const localBuild = (...args) => execFileSync(process.execPath, [script, ...args], { stdio: 'pipe' });
  assert.throws(() => localBuild('--check'));
  localBuild();
  assert.deepEqual(JSON.parse(readFileSync(manifestPath)), manifest);
  localBuild('--check');
  console.log('词数不符时只读校验报错，回填后再次校验通过');
} finally {
  rmSync(temp, { recursive: true });
}
console.log('阶段 4 自检全部通过');
