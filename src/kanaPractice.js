import { shuffle } from './quiz.js';

const similar = [
  'ぬめねれわ', 'るろ', 'さきちら', 'はほま', 'あお',
  'シツソン', 'アマム', 'クケタワウフ', 'コユヨロ'
];

const aliases = {
  shi: ['si'],
  chi: ['ti'],
  tsu: ['tu'],
  fu: ['hu'],
  ji: ['zi', 'di', 'dzi'],
  zu: ['du', 'dzu'],
  wo: ['o']
};

export function kanaIndex(kana) {
  const index = new Map();
  const smallTsuOrigin = kana.find(k => k.hira === 'つ').origin + '。写小一号，停一拍。';
  const extras = [
    { hira: 'っ', kata: 'ッ', type: '特殊', origin: smallTsuOrigin },
    { hira: 'ー', kata: 'ー', type: '特殊', origin: '长音符，把前一个元音延长一拍。' }
  ];
  for (const item of [...kana, ...extras]) {
    index.set(item.hira, item);
    index.set(item.kata, item);
  }
  return index;
}

export function splitKana(text, index) {
  const parts = [];
  for (let i = 0; i < text.length;) {
    const pair = text.slice(i, i + 2);
    const part = index.has(pair) ? pair : text[i];
    if (!index.has(part)) return [];
    parts.push(part);
    i += part.length;
  }
  return parts;
}

function spellings(base) {
  const vowel = base.at(-1);
  if (base.startsWith('sh') && base !== 'shi') return [base, 'sy' + vowel];
  if (base.startsWith('ch') && base !== 'chi') return [base, 'ty' + vowel, 'cy' + vowel];
  if (base.startsWith('j') && base !== 'ji') return [base, 'jy' + vowel, 'zy' + vowel, 'dy' + vowel];
  return [base, ...(aliases[base] || [])];
}

// 每拍保留可接受的拼写。促音和后一拍一起匹配，避免把普通单辅音判成促音。
function romajiParts(parts, index) {
  const groups = [];
  let vowel = '';
  for (let i = 0; i < parts.length; i++) {
    const kana = index.get(parts[i]);
    const next = index.get(parts[i + 1])?.romaji || '';
    let choices;
    if (kana.hira === 'ー') {
      if (!vowel) return [];
      choices = ['-', vowel];
    } else if (kana.hira === 'ん') {
      const needsBreak = /^[aeiouy]/.test(next);
      choices = needsBreak ? ["n'", 'nn'] : ['n', 'nn', "n'"];
      if (/^[bmp]/.test(next)) choices.push('m');
      vowel = '';
    } else if (kana.hira === 'っ') {
      if (!/^[bcdfghjkmprstwyz]/.test(next)) return [];
      choices = spellings(next).map(s => s[0] + s);
      if (next.startsWith('ch')) choices.unshift('t' + next);
      vowel = next.at(-1);
      i++;
    } else {
      choices = spellings(kana.romaji);
      vowel = kana.romaji.at(-1);
    }
    groups.push(choices);
  }
  return groups;
}

export function formatRomaji(parts, index) {
  return romajiParts(parts, index).map(choices => choices[0]).join('');
}

export function acceptsRomaji(input, parts, index) {
  const answer = input.normalize('NFKC').trim().toLowerCase().replace(/[’‘]/g, "'");
  const groups = romajiParts(parts, index);
  if (!answer || !groups.length) return false;
  let positions = new Set([0]);
  for (const choices of groups) {
    const next = new Set();
    for (const pos of positions) {
      for (const s of choices) {
        if (answer.startsWith(s, pos)) next.add(pos + s.length);
      }
    }
    positions = next;
  }
  return positions.has(answer.length);
}

const plain = glyph => glyph.normalize('NFD').replace(/[\u3099\u309a]/g, '');

export function inRange(parts, range, index) {
  if (range === '全部') return true;
  if (range === '易混特训') {
    return parts.some(g => similar.some(set => set.includes(g)) || plain(g) !== g
      || index.has((g[0] + '\u3099' + g.slice(1)).normalize('NFC')));
  }
  return parts.every(g => {
    const type = index.get(g).type;
    return type === '清音' || type === '特殊' || (range === '含浊·半浊音' && type === '浊音·半浊音');
  });
}

export function practiceWords(words, index) {
  const pool = [];
  for (const word of words) {
    const spelling = word.kanji.normalize('NFKC');
    const reading = word.kana.normalize('NFKC');
    const katakana = /^[ァ-ヶー]+$/u.test(spelling);
    if (!katakana && !/^[\p{sc=Han}々ぁ-ゖァ-ヶー]+$/u.test(spelling)) continue;
    if (!/^[ぁ-ゖー]+$/u.test(reading)) continue;

    const script = katakana ? 'kata' : 'hira';
    const parts = splitKana(katakana ? spelling : reading, index);
    if (parts.length < 2 || parts.length > (katakana ? 6 : 5)) continue;
    if (katakana && parts.map(g => index.get(g).hira).join('') !== reading) continue;
    if (!formatRomaji(parts, index)) continue;
    pool.push({ word, script, parts });
  }
  return pool;
}

export function buildTileChoices(parts, kana, script) {
  const choices = new Set(parts);
  const alphabet = kana.map(k => k[script]);
  const close = alphabet.filter(g => parts.some(p => plain(p) === plain(g)
    || similar.some(set => set.includes(p) && set.includes(g))));
  for (const g of [...shuffle(close), ...shuffle(alphabet)]) {
    if (choices.size >= 12) break;
    choices.add(g);
  }
  return shuffle([...choices]);
}

export function mastery(record) {
  if (!record) return '';
  if (record.right - record.wrong >= 3) return '熟练';
  return record.wrong > record.right ? '薄弱' : '';
}

function weight(record) {
  if (!record || !(record.right + record.wrong)) return 5;
  if (mastery(record) === '薄弱') return 8;
  return mastery(record) === '熟练' ? 1 : 3;
}

export function pickTarget(pool, stats, random = Math.random) {
  const weights = pool.map(({ parts }) => parts.reduce((sum, g) => sum + weight(stats[g]), 0) / parts.length);
  let ticket = random() * weights.reduce((a, b) => a + b, 0);
  for (const [i, weight] of weights.entries()) {
    ticket -= weight;
    if (ticket < 0) return pool[i];
  }
  return pool.at(-1);
}

export function recordAnswer(stats, parts, correct, tiles) {
  const results = new Map();
  parts.forEach((g, i) => {
    const hit = tiles ? tiles[i] === g : correct;
    results.set(g, results.get(g) !== false && hit);
  });

  const updated = { ...stats };
  for (const [glyph, hit] of results) {
    const record = { right: 0, wrong: 0, ...stats[glyph] };
    record[hit ? 'right' : 'wrong']++;
    updated[glyph] = record;
  }
  return updated;
}
