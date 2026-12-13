const blocks = /[\p{sc=Han}々〆ヶ]+|[A-Za-z0-9Ａ-Ｚａ-ｚ０-９]+|[^\p{sc=Han}々〆ヶA-Za-z0-9Ａ-Ｚａ-ｚ０-９]+/gu;
const han = /[\p{sc=Han}々〆ヶ]/u;
const plain = text => ({ text, rt: '' });
const letters = [
  'えー', 'びー', 'しー', 'でぃー', 'いー', 'えふ', 'じー', 'えいち', 'あい', 'じぇー', 'けー', 'える', 'えむ',
  'えぬ', 'おー', 'ぴー', 'きゅー', 'あーる', 'えす', 'てぃー', 'ゆー', 'ぶい', 'だぶりゅー', 'えっくす', 'わい', 'ぜっと'
];

export function pitchMorae(kana, pitch) {
  const reading = kana.replace(/[〜～\s]/gu, '').normalize('NFKC');
  if (!/^[ぁ-ゖァ-ヺー]+$/u.test(reading)) return [];

  const morae = [];
  for (const ch of reading) {
    if (morae.length && 'ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ'.includes(ch)) morae[morae.length - 1] += ch;
    else morae.push(ch);
  }

  // ③⓪ 表示两种读法，先取第一种，再把圈号转成数字。
  const first = String(pitch).match(/[⓪①-⑳]|[0-9０-９]+/u);
  if (!first) return [];
  const n = Number(first[0].normalize('NFKC'));
  if (n > morae.length) return [];
  return morae.map((text, i) => ({
    text,
    high: n === 1 ? i === 0 : i > 0 && (n === 0 || i < n),
    drop: i + 1 === n
  }));
}

function normalize(text) {
  return text.normalize('NFKC').replace(/[\p{P}\p{Z}\s]/gu, '')
    .replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 96));
}

export function segmentFurigana(jp, kana, hints = []) {
  if (!han.test(jp) || !kana) return [plain(jp)];

  // 先按成对的标点分句，避免前后两段争用同一串假名。
  const punctuation = /([。！？、，,!?「」])/u;
  const clauses = jp.split(punctuation);
  const sounds = kana.split(punctuation);
  if (clauses.length > 1 && clauses.length === sounds.length &&
      clauses.every((text, i) => i % 2 === 0 || text === sounds[i])) {
    return clauses.flatMap((text, i) => {
      if (!text) return [];
      return i % 2 ? [plain(text)] : segmentFurigana(text, sounds[i], hints);
    });
  }

  const parts = jp.match(blocks) || [];
  const boundaries = new Set();
  let reading = '';
  for (const chunk of kana.trim().split(/\s+/u)) {
    reading += normalize(chunk);
    boundaries.add(reading.length);
  }

  const known = new Map();
  for (const { kanji, kana: sound } of hints) {
    if (!kanji || !sound) continue;
    const groups = kanji.match(blocks);
    const chars = groups.filter(part => han.test(part));
    if (chars.length !== 1) continue;
    const start = kanji.indexOf(chars[0]);
    const before = normalize(kanji.slice(0, start));
    const after = normalize(kanji.slice(start + chars[0].length));
    const rt = normalize(sound);
    if (!rt.startsWith(before) || !rt.endsWith(after)) continue;
    const soundOfBlock = rt.slice(before.length, rt.length - after.length);
    if (!/^[ぁ-ゖー]+$/u.test(soundOfBlock) || /^[んっゃゅょー]/u.test(soundOfBlock)) continue;
    if (!known.has(chars[0])) known.set(chars[0], new Set());
    known.get(chars[0]).add(soundOfBlock);
  }

  // 每个位置只保留最优切法；同分时仅抹去两条路径读音不一致的块。
  let paths = new Map([[0, { cost: 0, readings: [] }]]);
  for (const text of parts) {
    const next = new Map();

    function add(end, path, rt, penalty) {
      const cost = path.cost + penalty;
      const old = next.get(end);
      if (old && old.cost < cost - 1e-8) return;
      const readings = [...path.readings, rt];
      if (old && Math.abs(old.cost - cost) < 1e-8) {
        readings.forEach((value, i) => {
          if (old.readings[i] !== value) old.readings[i] = '';
        });
      } else {
        next.set(end, { cost, readings });
      }
    }

    const anchor = normalize(text);
    const alphanumeric = /^[A-Za-z0-9]+$/.test(anchor);
    const spelled = /^[A-Za-z]+$/.test(anchor)
      ? [...anchor.toUpperCase()].map(ch => letters[ch.charCodeAt(0) - 65]).join('') : '';

    for (const [start, path] of paths) {
      if (!han.test(text) && reading.startsWith(anchor, start)) {
        add(start + anchor.length, path, '', 0);
        continue;
      }
      if (!han.test(text) && !alphanumeric) continue;

      if (reading.startsWith(text, start)) {
        const choices = known.get(text);
        const rt = choices?.size === 1 ? [...choices][0] : '';
        add(start + text.length, path, rt, 0);
        continue;
      }
      if (/^[んっゃゅょー]/u.test(reading.slice(start))) continue;
      let crossed = 0;
      const count = [...text].length;
      for (let end = start + 1; end <= reading.length; end++) {
        if (!/[ぁ-ゖー]/u.test(reading[end - 1])) break;
        if (end > start + 1 && boundaries.has(end - 1)) crossed++;
        const rt = reading.slice(start, end);
        const balance = (rt.length - 2 * count) ** 2 / count;

        // JR、IT 等缩写优先按字母读音分界，其他读法靠前后假名和分词空格对齐。
        if (alphanumeric) {
          const cost = rt === spelled ? 0 : 1 + balance;
          add(end, path, '', cost + crossed * (reading.length + 1) ** 2);
          continue;
        }

        const missedHint = known.has(text) && !known.get(text).has(rt);
        add(end, path, rt, balance + (crossed + Number(missedHint)) * (reading.length + 1) ** 2);
      }
    }
    paths = next;
  }

  const result = paths.get(reading.length);
  if (result) return parts.map((text, i) => ({ text, rt: result.readings[i] }));

  return [plain(jp)];
}

export function parseBracketFurigana(furiganaText, fallbackJp) {
  const annotated = furiganaText || '';
  const jp = fallbackJp ?? annotated.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, '');
  const result = [];
  let cursor = 0;
  let offset = 0;
  for (const match of annotated.matchAll(/([^\s[\]]+)\[([^\s[\]]+)\]/gu)) {
    // 标注中的空格用于分词，正文的空格和标点要保留。
    let base = match[1];
    const head = base.match(/^[\p{P}ぁ-ゖ]+(?=[\p{sc=Han}々])/u)?.[0] || '';
    let prefix = '';
    if (head && !normalize(match[2]).startsWith(head)) {
      prefix = head;
      base = base.slice(head.length);
    }
    const gap = (annotated.slice(offset, match.index) + prefix).replace(/\s/g, '');
    let pos = cursor;
    for (const ch of gap) {
      while (/\s/u.test(jp.charAt(pos)) && pos < jp.length) pos++;
      if (!jp.startsWith(ch, pos)) return [plain(jp)];
      pos += ch.length;
    }
    while (pos < jp.length && /\s/u.test(jp[pos])) pos++;
    if (!jp.startsWith(base, pos)) return [plain(jp)];
    if (pos > cursor) result.push(plain(jp.slice(cursor, pos)));
    result.push({ text: base, rt: normalize(match[2]) });
    cursor = pos + base.length;
    offset = match.index + match[0].length;
  }
  if (cursor < jp.length || !result.length) result.push(plain(jp.slice(cursor)));
  return result;
}

function splitCompound(part, word) {
  const { text, rt } = part;
  if (!rt || !word.kana || text === word.kanji) return [part];
  const pos = text.indexOf(word.kanji);
  const sound = rt.indexOf(word.kana);
  const uniqueWord = pos >= 0 && pos === text.lastIndexOf(word.kanji);
  const uniqueReading = sound >= 0 && sound === rt.lastIndexOf(word.kana);
  if (!uniqueWord || !uniqueReading) return [part];
  const before = { text: text.slice(0, pos), rt: rt.slice(0, sound) };
  const after = { text: text.slice(pos + word.kanji.length), rt: rt.slice(sound + word.kana.length) };
  if ([before, after].some(p => Boolean(p.text) !== Boolean(p.rt))) return [part];
  return [before, { text: word.kanji, rt: word.kana }, after].filter(p => p.text);
}

// 在原句中找出目标词；跨过送假名时也只挖一个空。
export function sentenceParts(example, word, blank) {
  const { jp, kana, furigana } = example;
  const parts = kana ? segmentFurigana(jp, kana, [word]) : parseBracketFurigana(furigana, jp);
  const forms = [word.kanji, word.kana].filter(Boolean);

  const hits = [];
  for (let i = 0; i < jp.length;) {
    const form = forms.find(value => jp.startsWith(value, i));
    if (form) hits.push({ start: i, end: i + form.length });
    i += form?.length || 1;
  }

  let start = 0;
  return parts.flatMap(part => splitCompound(part, word)).map(({ text, rt }) => {
    const end = start + text.length;
    const spans = [];
    let pos = start;
    for (const hit of hits) {
      if (hit.end <= start || hit.start >= end) continue;
      if (hit.start > pos) spans.push({ text: jp.slice(pos, hit.start) });
      if (blank) {
        if (hit.start >= start) spans.push({ text: '［　？　］' });
        rt = '';
      } else {
        spans.push({ text: jp.slice(Math.max(start, hit.start), Math.min(end, hit.end)), marked: true });
      }
      pos = Math.min(end, hit.end);
    }
    if (pos < end) spans.push({ text: jp.slice(pos, end) });
    start = end;
    return { spans, rt };
  });
}
