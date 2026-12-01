const blocks = /[\p{sc=Han}々〆ヶ]+|[^\p{sc=Han}々〆ヶ]+/gu;
const han = /[\p{sc=Han}々〆ヶ]/u;
const plain = text => ({ text, rt: '' });

function normalize(text) {
  return text.normalize('NFKC').replace(/[\p{P}\p{Z}\s]/gu, '')
    .replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 96));
}

export function segmentFurigana(jp, kana, hints = []) {
  const parts = jp.match(blocks) || [];
  if (!han.test(jp) || !kana) return [plain(jp)];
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
    for (const [start, path] of paths) {
      if (!han.test(text)) {
        const anchor = normalize(text);
        if (reading.startsWith(anchor, start)) add(start + anchor.length, path, '', 0);
        continue;
      }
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
        const missedHint = known.has(text) && !known.get(text).has(rt);
        add(end, path, rt, balance + (crossed + Number(missedHint)) * (reading.length + 1) ** 2);
      }
    }
    paths = next;
  }
  const result = paths.get(reading.length);
  if (result) return parts.map((text, i) => ({ text, rt: result.readings[i] }));

  // 读音缺了一段时，仍可独立对齐同句中标点分开的其他部分。
  const punctuation = /([。！？、，,!?「」])/u;
  const clauses = jp.split(punctuation);
  const sounds = kana.split(punctuation);
  if (clauses.length > 1 && clauses.length === sounds.length &&
      clauses.every((text, i) => i % 2 === 0 || text === sounds[i])) {
    return clauses.flatMap((text, i) => i % 2 ? [plain(text)] : segmentFurigana(text, sounds[i], hints));
  }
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
