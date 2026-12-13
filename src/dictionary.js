import { hiragana, lookupAdjectiveByForm, lookupVerbByForm } from './conjugator.js';
import { createEquivalents, wordKey } from './equivalents.js';
import { applyReviewResult, sameLessonScope, shiftDate } from './scheduler.js';
import { createSession } from './session.js';

export function dictionaryHeadword(target) {
  const raw = typeof target === 'string';
  const spelling = (raw ? target : target.kanji).trim().replace(/^[〜～]+|[〜～]+$/gu, '').trim();
  const term = raw ? spelling.normalize('NFKC') : spelling;
  const suru = raw || ['动3', '动词'].includes(target.pos) || target.pos?.includes('サ变');
  if (suru && term.length > 2 && term.endsWith('する')) return term.slice(0, -2);
  return term;
}

function textRank(text, query) {
  if (text === query) return 1;
  if (text.startsWith(query) || text.endsWith(query)) return 4;
  return text.includes(query) ? 5 : Infinity;
}

export function meaningRank(meaning, query) {
  let rank = Infinity;
  let noteRank = Infinity;
  let hasMain = false;
  let main = '';
  let whole = '';
  let depth = 0;
  // 括号里的逗号属于注释。只有括号外的标点才分隔义项。
  for (const ch of meaning.normalize('NFKC') + ';') {
    if ('([【'.includes(ch)) depth++;
    else if (')]】'.includes(ch)) depth = Math.max(0, depth - 1);
    else if (!depth && /[;,、/]/.test(ch)) {
      const sense = main.trim();
      const phrase = whole.trim();
      if (sense) {
        hasMain = true;
        if (sense === query || phrase === query) return 3;
        rank = Math.min(rank, textRank(sense, query));
      } else if (phrase) {
        noteRank = Math.min(noteRank, phrase === query ? 3 : textRank(phrase, query));
      }
      main = '';
      whole = '';
    } else {
      whole += ch;
      if (!depth) main += ch;
    }
  }
  return hasMain ? rank : noteRank;
}

function compareHits(a, b) {
  return a.rank - b.rank || a.tie - b.tie;
}

export function searchWords(query, words, currentDeckId = '') {
  const input = query.trim().normalize('NFKC');
  if (!input) return { matches: [], forms: [] };
  const reading = hiragana(input);
  const forms = [...lookupVerbByForm(input, words), ...lookupAdjectiveByForm(input, words)];
  const formKey = w => JSON.stringify([w.kanji, w.kana, w.pos]);
  const byForm = new Map(forms.map(f => [formKey(f), f]));
  const byKey = new Map();
  for (const word of words) {
    const key = wordKey(word);
    const [spelling, kana] = JSON.parse(key);
    const form = byForm.get(formKey(word));
    let rank = Math.min(textRank(spelling, input), textRank(hiragana(kana), reading),
      textRank(word.kanji.normalize('NFKC'), input), textRank(hiragana(word.kana.normalize('NFKC')), reading));
    if (form && rank > 1) rank = 2;
    rank = Math.min(rank, meaningRank(word.meaningCn, input));
    let tie = 0;
    if (rank === 2 && /\p{sc=Han}/u.test(input)) {
      const stem = input.match(/^\p{sc=Han}+/u)?.[0];
      tie = Number(Boolean(stem) && !word.kanji.startsWith(stem));
    }
    if (rank === 3) tie = word.meaningCn.length;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ word, form: rank === 2 ? form : undefined, rank, tie });
  }

  const results = [];
  for (const entries of byKey.values()) {
    const hits = entries.filter(entry => Number.isFinite(entry.rank)).sort(compareHits);
    if (!hits.length) continue;
    const best = hits[0];
    const selected = hits.find(hit => hit.word.deckId === currentDeckId) || best;
    const ordered = hits.concat(entries.filter(entry => !Number.isFinite(entry.rank)));
    const match = { word: selected.word, form: selected.form || best.form, entries: ordered.map(e => e.word) };
    results.push({ rank: best.rank, tie: best.tie, match });
  }
  const matches = results.sort(compareHits).slice(0, 20).map(item => item.match);
  return { matches, forms };
}

export function canAddReview(session, id, day, groups, records = {}) {
  const relatives = createEquivalents(groups).groupOf(id);
  if (relatives.length > 1 && relatives.some(other => records[other]?.lastDate === day)) return false;
  if (session?.day !== day) return true;
  const pending = [...session.review, ...session.spot, ...session.group, ...session.queue.map(step => step.wordId)];
  return !pending.some(value => relatives.includes(value));
}

export function addReview(data, word, day, words, deckOf, groups) {
  let s = data.session;
  const { currentDeckId, currentLesson } = data.settings;
  const equivalents = createEquivalents(groups);
  const relatives = equivalents.groupOf(word.id);
  if (s?.day !== day || s.deckId !== currentDeckId || !sameLessonScope(s.lesson, currentLesson)) s = null;
  if (!canAddReview(s, word.id, day, equivalents, data.records)) return false;
  if (!s) s = createSession(words, data, day, deckOf, equivalents);

  const old = equivalents.effectiveRecord(word.id, data.records);
  for (const id of relatives) {
    if (data.records[id]?.slashed) data.records[id].slashed = false;
  }
  data.records[word.id] = {
    stage: 1,
    wrongCount: 0,
    ...old,
    wordId: word.id,
    lastDate: shiftDate(day, -1),
    nextDate: day,
    slashed: false
  };

  for (const pool of ['fresh', 'spot', 'review']) s[pool] = s[pool].filter(id => !relatives.includes(id));
  s.review.push(word.id);
  data.session = s;
  return true;
}

export function slashWord(data, id, day, groups) {
  const equivalents = createEquivalents(groups);
  const relatives = equivalents.groupOf(id);
  const old = equivalents.effectiveRecord(id, data.records);
  const s = data.session;
  let kind = 'review';
  if (!old) kind = 'new';
  else if (s?.day === day) {
    const spot = s.spot.some(value => relatives.includes(value));
    if (spot || (s.kind === 'spot' && s.group.some(value => relatives.includes(value)))) kind = 'spot';
  }

  const record = applyReviewResult(old, id, true, day, kind);
  if (!old && s?.day === day) {
    for (const value of relatives) record.wrongCount += s.mistakes[value] || 0;
  }
  data.records[id] = { ...record, stage: 6, slashed: true, nextDate: shiftDate(day, 30) };
  if (!data.studyDays.includes(day)) data.studyDays.push(day);

  if (s?.day !== day) return;
  for (const pool of ['fresh', 'review', 'spot', 'group']) {
    s[pool] = s[pool].filter(value => !relatives.includes(value));
  }
  if (relatives.includes(s.queue[0]?.wordId)) s.revealed = null;
  s.queue = s.queue.filter(step => !relatives.includes(step.wordId));
  if (old?.lastDate !== day) s.done[record.lastStudyKind === 'new' ? 'new' : 'review']++;
}

export function restoreReview(records, id, day, groups) {
  const equivalents = createEquivalents(groups);
  const old = equivalents.effectiveRecord(id, records);
  if (!old?.slashed) return records[id];

  const nextDate = shiftDate(day, 1);
  for (const other of equivalents.groupOf(id)) {
    const record = records[other];
    if (!record) continue;
    record.slashed = false;
    // 同日旧满阶记录也要一起恢复，否则下次查词仍会取到第 6 阶。
    if (record.lastDate === old.lastDate) Object.assign(record, { stage: 1, nextDate });
  }
  records[id] = { ...old, wordId: id, slashed: false, stage: 1, nextDate };
  return records[id];
}

export function deckStats(book, records, deckOf, groups) {
  const equivalents = createEquivalents(groups);
  const learnedIds = new Set();
  let mastered = 0;
  for (const id of Object.keys(records)) {
    for (const other of equivalents.groupOf(id)) {
      if (deckOf(other) !== book.id || learnedIds.has(other)) continue;
      learnedIds.add(other);
      const record = equivalents.effectiveRecord(other, records);
      if (record.slashed || record.stage >= 6) mastered++;
    }
  }

  const learned = Math.min(learnedIds.size, book.wordCount);
  return { mastered: Math.min(mastered, learned), learned, total: book.wordCount };
}
