import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { launchChrome } from './lib/chrome.mjs';
import { lineLimit, MAX_LINE_WIDTH } from './lib/limits.mjs';

const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const files = readdirSync(root, { recursive: true }).filter(file => !file.startsWith('.git/'));
const sources = files.filter(file => /\.(html|css|m?js|py|command|bat)$/.test(file));

assert.deepEqual(JSON.parse(read('package.json')), { private: true, type: 'module' });
assert.ok(!files.some(file => file.split('/').includes('node_modules')));
for (const name of ['limits', 'chrome']) assert.ok(sources.includes('checks/lib/' + name + '.mjs'));

let longest = 0;
let widest = 0;
for (const file of sources) {
  const lines = read(file).replace(/\r?\n$/, '').split(/\r?\n/);
  assert.ok(lines.length <= lineLimit(file), file + ' 共 ' + lines.length + ' 行');
  if (file !== 'style.css') longest = Math.max(longest, lines.length);

  for (const [i, line] of lines.entries()) {
    const width = [...line].length;
    assert.ok(width <= MAX_LINE_WIDTH, file + ' 第 ' + (i + 1) + ' 行有 ' + width + ' 个字符');
    widest = Math.max(widest, width);
  }
}

const rules = [
  'conjugator', 'dictionary', 'drill', 'equivalents', 'furigana', 'gistMerge',
  'kanaPractice', 'quiz', 'scheduler', 'session', 'sets'
];
for (const name of rules) {
  const file = 'src/' + name + '.js';
  assert.doesNotMatch(read(file), /\b(window|document|localStorage|fetch)\b/, file);
  await import(new URL(file, root));
}
console.log(sources.length, '个文件，源码与脚本最长', longest, '行，最大行宽', widest, '，纯规则', rules.length, '个，第三方依赖 0 个');

const oldChecks = files.filter(file => /^checks\/(stage[1-7]|v1\.1\.[0-2]|v1\.7\.[0-3])\.mjs$/.test(file));
assert.equal(oldChecks.length, 14);
for (const file of oldChecks) {
  const source = read(file);
  assert.match(source, /^import .+ from ['"]\.\/lib\/limits\.mjs['"]/m, file);
  assert.match(source, /<= MAX_LINE_WIDTH\b/, file);
  assert.match(source, /\blineLimit\(|<= MAX_FILE_LINES\b/, file);
  assert.doesNotMatch(source, /\b(550|1200)\b/, file);
}
console.log(oldChecks.length, '份历史自检共用行数和行宽上限');

// 保留行号。引号里的分号和注释里的代码都不参与判断。
function checkSource(source, file) {
  const ignored = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  const code = source.replace(ignored, text => {
    const mark = text.startsWith('/') ? '' : 'S';
    return mark + text.replace(/[^\n]/g, '');
  });

  // 例如用 /[;,、/]/ 分隔义项时，分号是正则的一部分。
  const pattern = /(^|[=(:,!&|?;]|\breturn)\s*\/(?:\\.|\[[^\]\n]*\]|[^/\\[\n])+\/[dgimsuvy]*/g;
  const original = source.split('\n');
  for (const [i, line] of code.split('\n').entries()) {
    const where = file + ' 第 ' + (i + 1) + ' 行';
    if (i && /^(?:export (?:default )?)?(?:async )?function\b/.test(line)) {
      const above = original[i - 1].trim();
      assert.ok(!above || above.startsWith('//') || above.endsWith('*/'), where + ' 函数前缺空行');
    }

    // 只跳过循环头，仍检查循环体。回调结尾的分号后面可以紧跟右花括号。
    const body = line.replace(pattern, '$1S').replace(/\bfor\s*\((?:[^()]|\([^()]*\))*\)/g, '');
    assert.doesNotMatch(body, /;[ \t]*[^\s}]/, where + ' 同一行写了多条语句');
  }
}

function checkCss(source) {
  const css = source.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, text => {
    if (text.startsWith('/*')) return '/* */' + text.replace(/[^\n]/g, '');
    return 'S';
  });
  const lines = css.split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    const where = 'style.css 第 ' + (i + 1) + ' 行';
    const declarations = line.replaceAll('/* */', '');
    assert.doesNotMatch(declarations, /;[ \t]*[\w-]+[ \t]*:/, where + ' 同一行写了多条声明');
    assert.doesNotMatch(line, /}[ \t]*[^\s}]/, where + ' 同一行写了多条规则');
    if (!line.trimEnd().endsWith('}')) continue;

    const next = lines[i + 1]?.trim();
    assert.ok(!next || next === '}', where + ' 规则后缺空行');
  }
}

checkSource("const text = 'a(); b();'; // a(); b();\n/* x(); y(); */\nexport async function run() {}", '注释');
checkSource('if (!depth && /[;,、/]/.test(ch)) next();', '正则');
checkSource('for (let i = 0; i < n; i++) act(i);\njob.finally(() => { job = null; });', '循环和回调');
checkSource('const title = `a; b;`;\n\nfunction show() {}', '模板字符串');
assert.throws(() => checkSource('a(); b();', '普通语句'), /多条语句/);
assert.throws(() => checkSource('onClick(() => { a(); b(); });', '回调'), /多条语句/);
assert.throws(() => checkSource('for (;;) { a(); b(); }', '循环体'), /多条语句/);
assert.throws(() => checkSource('const n = 1;\nexport function run() {}', '函数'), /缺空行/);

checkCss('@media (hover: hover) {\n  a { color: red; }\n\n  b { content: "; a: b"; }\n}');
assert.throws(() => checkCss('a { color: red; width: 2px }'), /多条声明/);
assert.throws(() => checkCss('a {}\n/* 下一组 */'), /缺空行/);
assert.throws(() => checkCss('@media print {\n  a {}\n  b {}\n}'), /缺空行/);
assert.throws(() => checkCss('a {} b {}'), /多条规则/);

const css = read('style.css');
checkCss(css);
const modules = sources.filter(file => file.startsWith('src/') && file.endsWith('.js'));
for (const file of modules) checkSource(read(file), file);
console.log('CSS', css.trimEnd().split(/\r?\n/).length, '行，规则间距、多声明和', modules.length, '个源码文件的排版检查通过');

// 使用独立的临时存档，关闭联网取图和真人录音。本地启动器的探测请求返回未连接。
function preparePage() {
  localStorage.clear();
  localStorage.jp_study_save_v1 = JSON.stringify({ settings: { enableSound: false, enableAnimeMedia: false } });
  localStorage.jp_speech_prefs_v1 = JSON.stringify({ humanWordAudio: false });
  const request = window.fetch;
  window.fetch = (url, options) => {
    if (String(url).startsWith('/api/')) return Promise.resolve(new Response());
    return request(url, options);
  };
}

const { openTab, close, errors } = await launchChrome({ root, files });
const pages = [
  ['study', '今日学习', '.answers button'],
  ['drill', '小题狂练', '.drill-home .drill-modes button'],
  ['settings', '设置', 'input[name=dailyNewLimit]']
];

try {
  for (const width of [1152, 375]) {
    const initScript = '(' + preparePage + ')()';
    const { run, wait, closeTab } = await openTab({ width, initScript });

    for (const [page, title, selector] of pages) {
      const nav = 'document.querySelector("[data-page=' + page + ']")';
      if (page !== 'study') await run(nav + '.click()');
      await wait('document.querySelector("main ' + selector + '")?.getBoundingClientRect().width > 0');
      assert.equal(await run(nav + '.getAttribute("aria-current")'), 'page');
      assert.equal(await run('document.querySelector("main h1").innerText'), title);
      assert.equal(await run('innerWidth'), width);
      const actual = await run('document.documentElement.scrollWidth');
      assert.ok(actual <= width, title + ' 页面宽度 ' + actual + ' 超过 ' + width);
      assert.deepEqual(errors, []);
      console.log('Chrome', width, 'px', title, '页面宽度', actual, 'px，无横向溢出，控制台错误 0');
    }
    await closeTab();
  }
} finally {
  await close();
}
console.log('v1.7.4 自检全部通过');
