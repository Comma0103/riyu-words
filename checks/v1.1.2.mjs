import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sentenceParts } from '../src/furigana.js';
import { verbGrid } from '../src/pages/grammar.js';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const files = new Set();

function visit(folder) {
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const path = join(folder, entry.name);
    assert.notEqual(entry.name, 'node_modules', path);
    if (entry.isDirectory()) visit(path);
    else files.add(path);
  }
}

visit('');
assert.deepEqual(JSON.parse(read('package.json')), { private: true, type: 'module' });

const removed = ['kana.css', 'grammar.css', 'study.css', join('src', 'verbGrid.js'), join('src', 'sentence.js')];
for (const path of removed) assert.ok(!files.has(path), '仍有旧文件：' + path);
assert.deepEqual([...files].filter(path => path.endsWith('.css')), ['style.css']);

const links = read('index.html').match(/<link\b[^>]*>/gi) || [];
const stylesheets = links.filter(tag => /\brel=["'][^"']*\bstylesheet\b[^"']*["']/i.test(tag));
assert.equal(stylesheets.length, 1);
assert.match(stylesheets[0], /\bhref=["']\.\/style\.css["']/i);

const css = read('style.css').replace(/\/\*[\s\S]*?\*\//g, '');
assert.doesNotMatch(css, /@import\b/i);
assert.doesNotMatch(css, /;[ \t]*[\w-]+[ \t]*:/, '同一行写了多条 CSS 声明');
console.log('5 个旧文件已移除，入口只引用 style.css，单行多声明规则 0 条');

let longest = 0;
let widest = 0;
let styleLines = 0;
for (const file of files) {
  if (!/\.(html|css|m?js|py)$/.test(file)) continue;
  const lines = read(file).replace(/\r?\n$/, '').split(/\r?\n/);
  const limit = lineLimit(file);
  assert.ok(lines.length <= limit, file + ' 超过 ' + limit + ' 行');
  for (const [index, line] of lines.entries()) {
    const width = [...line].length;
    assert.ok(width <= MAX_LINE_WIDTH, file + ' 第 ' + (index + 1) + ' 行过长');
    widest = Math.max(widest, width);
  }
  if (file === 'style.css') styleLines = lines.length;
  else longest = Math.max(longest, lines.length);
}
console.log(`源码与脚本最长 ${longest} 行，style.css ${styleLines} 行，最大行宽 ${widest}，第三方依赖 0 个`);

const word = { kanji: '学生', kana: 'がくせい' };
const example = { jp: '学生です。', kana: 'がくせいです。' };
const parts = sentenceParts(example, word, false);
assert.deepEqual(parts[0], { spans: [{ text: '学生', marked: true }], rt: 'がくせい' });
const cloze = sentenceParts(example, word, true);
assert.equal(cloze.flatMap(part => part.spans).map(span => span.text).join(''), '［　？　］です。');

const grid = verbGrid({ kanji: '書く', kana: 'かく', pos: '动1' }, ['受身形']);
assert.equal(grid.expand, true);
assert.match(grid.advanced, /<dt>受身形<\/dt><dd lang="ja" class="matched-form">書<strong>かれる<\/strong>/);
console.log('合并后的例句注音、高亮、挖空与动词活用命中格通过');
console.log('v1.1.2 自检全部通过');
