import { readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifestFile = join(root, 'data/manifest.json');
const read = path => readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
const readJson = path => JSON.parse(read(path));
const optional = ['transitivity', 'pairWordId', 'originHint', 'mnemonic', 'emoji', 'imageUrl', 'audioUrl'];
const required = ['id', 'deckId', 'kanji', 'kana', 'pitch', 'pos', 'meaningCn'];
const lessons = {
  'biaori-1': [1, 24], 'biaori-2': [25, 48],
  'biaori-3': [1, 16], 'biaori-4': [17, 32],
  'biaori-5': [1, 12], 'biaori-6': [13, 24]
};
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

function expect(ok, message) {
  if (!ok) throw new Error(message);
}

function save(path, json) {
  const temporary = path + '.' + process.pid + '.tmp';
  writeFileSync(temporary, json + '\n', { flag: 'wx' });
  renameSync(temporary, path);
}

function parseTable(text, delimiter) {
  const rows = [];
  let fields = [];
  let value = '';
  let quoted = false;
  let closed = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted && char === '"' && text[i + 1] === '"') {
      value += '"';
      i++;
    } else if (quoted && char === '"') {
      quoted = false;
      closed = true;
    } else if (quoted) {
      value += char;
    } else if (char === delimiter || char === '\n' || char === '\r') {
      fields.push(value.trim());
      value = '';
      closed = false;
      if (char === delimiter) continue;

      if (char === '\r' && text[i + 1] === '\n') i++;
      if (fields.some(Boolean)) rows.push(fields);
      fields = [];
    } else if (char === '"' && !value && !closed) {
      quoted = true;
    } else {
      expect(!closed && char !== '"', '表格引号位置有误');
      value += char;
    }
  }

  expect(!quoted, '表格引号未闭合');
  fields.push(value.trim());
  if (fields.some(Boolean)) rows.push(fields);

  const [headers, ...records] = rows;
  expect(headers?.every(Boolean) && new Set(headers).size === headers.length, '表头为空或重复');
  return records.map((row, i) => {
    expect(row.length === headers.length, '第 ' + (i + 2) + ' 行的列数不符');
    return Object.fromEntries(headers.map((header, j) => [header, row[j]]));
  });
}

function convert(path, deckId) {
  const ext = extname(path).toLowerCase();
  expect(['.json', '.csv', '.tsv'].includes(ext), '词表格式应是 JSON、CSV 或 TSV');
  const rows = ext === '.json' ? readJson(path) : parseTable(read(path), ext === '.csv' ? ',' : '\t');
  expect(Array.isArray(rows), '词表应为数组');
  return rows.map(row => {
    const word = {};
    for (const key of [...required, ...optional]) {
      word[key] = typeof row[key] === 'string' ? row[key].trim() : (row[key] ?? '');
    }
    if (!word.deckId) word.deckId = deckId;
    word.lesson = Number(row.lesson);
    let examples = row.examples;
    if (typeof examples === 'string' && examples.trim()) examples = JSON.parse(examples);
    if (!examples) {
      const { jp, exampleKana: kana, cn, source } = row;
      examples = [{ jp, kana, cn, source, grammarIds: row.grammarIds }];
    }
    expect(Array.isArray(examples), word.id + ' 的例句应为数组');
    word.examples = examples.map(example => {
      const clean = { ...example };
      for (const [key, value] of Object.entries(clean)) {
        if (typeof value === 'string') clean[key] = value.trim();
      }
      clean.grammarIds ??= [];
      if (typeof clean.grammarIds === 'string') {
        clean.grammarIds = clean.grammarIds.split(/\s+/).filter(Boolean);
      }
      return clean;
    });
    return word;
  });
}

function validate(decks, grammar) {
  const cards = [...grammar.particles, ...grammar.changes];
  const grammarIds = new Set(cards.map(card => card.id));
  const words = new Map();
  for (const [id, entries] of decks) {
    expect(Array.isArray(entries) && entries.length, id + ' 的词表为空或格式有误');
    const [first, last] = Object.hasOwn(lessons, id) ? lessons[id] : [1, 48];
    for (const w of entries) {
      expect(w.deckId === id, '词书编号不符：' + w.id);
      for (const key of required) expect(nonempty(w[key]), id + ' 有词条缺少 ' + key);
      for (const key of optional) expect(typeof w[key] === 'string', w.id + ' 缺少字段 ' + key);
      expect(Number.isInteger(w.lesson) && w.lesson >= first && w.lesson <= last, w.id + ' 课次有误');
      expect(['auto', 'trans', ''].includes(w.transitivity), w.id + ' 自他动词标记有误');
      expect(!words.has(w.id), '词条 ID 重复：' + w.id);
      words.set(w.id, w);
      expect(Array.isArray(w.examples) && w.examples.length, w.id + ' 缺少例句');
      for (const ex of w.examples) {
        expect(['jp', 'kana', 'cn', 'source'].every(key => nonempty(ex[key])), w.id + ' 例句缺少内容');
        expect(Array.isArray(ex.grammarIds) && ex.grammarIds.every(g => grammarIds.has(g)),
          w.id + ' 例句的语法标签有误');
      }
    }
  }
  for (const w of words.values()) {
    if (!w.pairWordId) continue;
    const pair = words.get(w.pairWordId);
    const opposite = { auto: 'trans', trans: 'auto' }[w.transitivity];
    expect(pair?.pairWordId === w.id && opposite === pair.transitivity, w.id + ' 缺少对应的自他动词');
    expect([pair, w].every(v => ['动1', '动2', '动3'].includes(v.pos)), w.id + ' 配对词性有误');
  }
  for (const [a, b] of grammar.pairs) {
    expect(words.get(a)?.pairWordId === b && words.get(a)?.transitivity === 'auto', '语法对照表有误：' + a);
  }
}

function wordKey({ kanji, kana, pos = '' }) {
  const clean = text => text.normalize('NFKC').replace(/\s/g, '');
  let spelling = clean(kanji);
  let reading = clean(kana);
  const suru = pos === '动3' || pos === '动词' || pos.includes('サ变');
  const hasEnding = spelling.endsWith('する') && reading.endsWith('する');
  if (suru && spelling.length > 2 && hasEnding) {
    spelling = spelling.slice(0, -2);
    reading = reading.slice(0, -2);
  }
  return JSON.stringify([spelling, reading]);
}

function equivalentGroups(decks) {
  const byKey = new Map();
  for (const words of decks.values()) {
    for (const word of words) {
      const key = wordKey(word);
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(word);
    }
  }

  return [...byKey.values()].filter(words => words.some(w => w.deckId !== words[0].deckId))
    .map(words => words.map(w => w.id));
}

function main(args) {
  const [mode, input, deckId, output] = args;
  const converting = mode === '--convert' && args.length === 4;
  expect(!args.length || (mode === '--check' && args.length === 1) || converting,
    '用法：无参数更新词数和同词索引，--check 只校验，--convert 输入文件 词书编号 输出文件');

  const manifest = readJson(manifestFile);
  const folder = join(root, 'data/decks');
  const filenames = readdirSync(folder).filter(name => name.endsWith('.json'));
  const decks = new Map();
  for (const deck of manifest) {
    expect(!decks.has(deck.id), '重复的词书编号：' + deck.id);
    const file = basename(deck.file);
    expect(deck.file === 'data/decks/' + file && filenames.includes(file), '词书路径有误：' + deck.file);
    decks.set(deck.id, readJson(join(folder, file)));
  }
  for (const name of filenames) {
    expect(manifest.some(deck => deck.file === 'data/decks/' + name), '有词书未登记：' + name);
  }

  if (converting) {
    const target = manifest.find(deck => join(root, deck.file) === resolve(output));
    expect(!target || target.id === deckId, '输出文件属于另一册词书');
    decks.set(deckId, convert(input, deckId));
  }

  validate(decks, readJson(join(root, 'data/grammar.json')));
  if (converting) {
    save(output, JSON.stringify(decks.get(deckId), null, 2));
    console.log('已转换 ' + decks.get(deckId).length + ' 词：' + output);
    return;
  }

  let total = 0;
  for (const deck of manifest) {
    const count = decks.get(deck.id).length;
    if (mode === '--check') expect(deck.wordCount === count, deck.id + ' 登记词数不符');
    deck.wordCount = count;
    total += count;
    console.log(deck.title + '：' + count + ' 词');
  }

  const groups = equivalentGroups(decks);
  const indexFile = join(root, 'data/equivalents.json');
  if (mode === '--check') {
    let saved;
    try {
      saved = readJson(indexFile);
    } catch {
      throw new Error('同词索引缺失或格式有误，请重新生成。');
    }
    expect(JSON.stringify(saved) === JSON.stringify(groups), '同词索引不符，请重新生成。');
  } else {
    save(manifestFile, JSON.stringify(manifest, null, 2));
    const rows = groups.map(group => '  ' + JSON.stringify(group));
    save(indexFile, '[\n' + rows.join(',\n') + '\n]');
  }

  console.log('跨书同词共 ' + groups.length + ' 组');
  console.log(`共 ${total} 词，词条字段、ID、双向配对和语法标签均通过`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
