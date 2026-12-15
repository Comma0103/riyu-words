import { hiragana } from './conjugator.js';
import { acceptsRomaji, splitKana } from './kanaPractice.js';
import { shuffle } from './quiz.js';

const weights = { 易错: 6, 未练: 4, 练习中: 2, 已熟: 1 };

export function setItemStatus(stat) {
  if (!stat || stat.right + stat.wrong === 0) return '未练';
  const { right, wrong, streak } = stat;
  if (wrong > right || (wrong > 0 && streak === 0)) return '易错';
  if (right - wrong >= 3 && streak >= 2) return '已熟';
  return '练习中';
}

export function setSummary(set, setsSave) {
  const counts = { 未练: 0, 练习中: 0, 易错: 0, 已熟: 0 };
  let trapCount = 0;
  let trapWeak = 0;
  for (const item of set.items) {
    const status = setItemStatus(setsSave?.[item.id]);
    counts[status]++;
    if (item.trap) trapCount++;
    if (item.trap || status === '易错') trapWeak++;
  }

  return {
    total: set.items.length,
    mastered: counts.已熟,
    weak: counts.易错,
    practicing: counts.练习中,
    unseen: counts.未练,
    trapCount,
    trapWeak
  };
}

function answerText(askKind, item) {
  return askKind === 'reading' ? item.kana : item.jp;
}

function optionsFor(set, item, kind, random) {
  if (kind === 'type') return [];
  const reading = set.askKind === 'reading';
  if (kind === 'choice') {
    const answers = [answerText(set.askKind, item), ...item.traps];
    return shuffle(answers, random).map(text => {
      const kana = reading ? text : set.items.find(other => other.jp === text).kana;
      return { value: text, text, kana };
    });
  }

  // 听音干扰项从整组挑，即使本轮只重练一个词也有四个选项。
  const others = set.items.filter(other => other.id !== item.id);
  const similar = reading ? [] : others.filter(other => item.traps.includes(other.jp));
  if (similar.length < 3) {
    const rest = others.filter(other => !similar.includes(other));
    similar.push(...shuffle(rest, random).slice(0, 3 - similar.length));
  }
  return shuffle([item, ...similar], random).map(other => ({ value: other.id, text: other.cue }));
}

export function buildSetRound(set, setsSave, {
  mode = 'mix', weakOnly = false, itemIds = null, count = 10, random = Math.random
} = {}) {
  const selected = itemIds?.length ? new Set(itemIds) : null;
  const pool = [];
  for (const item of set.items) {
    const status = setItemStatus(setsSave?.[item.id]);
    if (selected) {
      if (!selected.has(item.id)) continue;
    } else if (weakOnly && !item.trap && status !== '易错') continue;
    pool.push({ item, weight: weights[status] + (item.trap ? 2 : 0) });
  }

  const limit = count <= 0 ? pool.length : Math.min(count, pool.length);
  const picked = [];
  while (picked.length < limit) {
    let ticket = random() * pool.reduce((sum, entry) => sum + entry.weight, 0);
    const index = pool.findIndex(entry => {
      ticket -= entry.weight;
      return ticket < 0;
    });
    picked.push(pool.splice(index, 1)[0].item);
  }

  const kinds = ['choice', 'listen', 'type'];
  const order = mode === 'mix' ? shuffle(picked.map((_, i) => kinds[i % 3]), random) : [];
  return picked.map((item, i) => {
    const kind = order[i] || mode;
    const options = optionsFor(set, item, kind, random);
    return { setId: set.id, askKind: set.askKind, item, kind, options };
  });
}

export function checkSetAnswer({ kind, askKind, item }, given, kanaIdx) {
  if (kind === 'choice') return given === answerText(askKind, item);
  if (kind === 'listen') return given === item.id;

  const text = given.normalize('NFKC').trim();
  if (!text) return false;
  const reading = hiragana(text);
  if (askKind === 'word' && reading === hiragana(item.jp)) return true;
  return [item.kana, ...(item.alts || [])].some(kana =>
    reading === hiragana(kana) || acceptsRomaji(text, splitKana(kana, kanaIdx), kanaIdx));
}

export function applySetAnswer(setsSave, item, isCorrect, today) {
  const { right, wrong, streak } = setsSave?.[item.id] || { right: 0, wrong: 0, streak: 0 };
  const stat = {
    right: right + Number(isCorrect),
    wrong: wrong + Number(!isCorrect),
    streak: isCorrect ? streak + 1 : 0,
    lastDate: today
  };
  return { ...setsSave, [item.id]: stat };
}

export function summarizeSetRound(results, set, beforeSets, afterSets) {
  const answered = new Set();
  const missed = new Set();
  let correct = 0;
  for (const { question, isCorrect } of results) {
    answered.add(question.item.id);
    if (isCorrect) correct++;
    else missed.add(question.item.id);
  }

  const wrongItems = set.items.filter(item => missed.has(item.id));
  const newlyMastered = set.items.filter(({ id }) => answered.has(id)
    && setItemStatus(beforeSets?.[id]) !== '已熟' && setItemStatus(afterSets?.[id]) === '已熟');
  return { total: results.length, correct, wrongItems, newlyMastered };
}
