import { parseBracketFurigana, segmentFurigana } from './furigana.js';

function splitCompound(part, word) {
  const { text, rt } = part;
  if (!rt || !word.kana || text === word.kanji) return [part];
  const pos = text.indexOf(word.kanji);
  const sound = rt.indexOf(word.kana);
  if (pos < 0 || sound < 0 || pos !== text.lastIndexOf(word.kanji) || sound !== rt.lastIndexOf(word.kana)) {
    return [part];
  }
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
