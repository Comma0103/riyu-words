import { lookupVerbByForm } from './conjugator.js';
import { applyReviewResult, shiftDate } from './scheduler.js';
import { createSession } from './session.js';

export function searchWords(query, words) {
  const forms = lookupVerbByForm(query, words);
  const exact = [];
  const partial = [];
  const inflected = [];

  for (const word of words) {
    const form = forms.find(f => f.kanji === word.kanji && f.kana === word.kana && f.pos === word.pos);
    if (word.kanji === query || word.kana === query) exact.push({ word });
    else if (form) inflected.push({ word, form });
    else if ([word.kanji, word.kana, word.meaningCn].some(text => text.includes(query))) {
      partial.push({ word });
    }
  }

  return { matches: [...exact, ...inflected, ...partial].slice(0, 20), forms };
}

export function canAddReview(session, id, day) {
  if (session?.day !== day) return true;
  if (session.review.includes(id) || session.spot.includes(id)) return false;
  return !session.group.includes(id) && !session.queue.some(step => step.wordId === id);
}

export function addReview(data, word, day, words, deckOf) {
  let s = data.session;
  const { currentDeckId, currentLesson } = data.settings;
  if (s?.day !== day || s.deckId !== currentDeckId || s.lesson !== currentLesson) {
    s = createSession(words, data, day, deckOf);
  } else if (!canAddReview(s, word.id, day)) return false;

  const old = data.records[word.id];
  data.records[word.id] = {
    stage: 1,
    wrongCount: 0,
    ...old,
    wordId: word.id,
    lastDate: shiftDate(day, -1),
    nextDate: day,
    slashed: false
  };

  s.fresh = s.fresh.filter(id => id !== word.id);
  s.spot = s.spot.filter(id => id !== word.id);
  if (!s.review.includes(word.id)) s.review.push(word.id);
  data.session = s;
  return true;
}

export function slashWord(data, id, day) {
  const old = data.records[id];
  const s = data.session;
  let kind = 'review';
  if (!old) kind = 'new';
  else if (s?.day === day) {
    const spot = s.spot.includes(id) || (s.kind === 'spot' && s.group.includes(id));
    if (spot) kind = 'spot';
  }

  const record = applyReviewResult(old, id, true, day, kind);
  if (!old && s?.day === day) record.wrongCount += s.mistakes[id] || 0;
  data.records[id] = { ...record, stage: 6, slashed: true, nextDate: shiftDate(day, 30) };
  if (!data.studyDays.includes(day)) data.studyDays.push(day);

  if (s?.day !== day) return;
  for (const pool of ['fresh', 'review', 'spot']) s[pool] = s[pool].filter(value => value !== id);
  if (s.queue[0]?.wordId === id) s.revealed = null;
  s.queue = s.queue.filter(step => step.wordId !== id);
  s.group = s.group.filter(value => value !== id);
  if (old?.lastDate !== day) s.done[record.lastStudyKind === 'new' ? 'new' : 'review']++;
}

export function deckStats(book, records, deckOf) {
  let mastered = 0;
  let learned = 0;

  for (const r of Object.values(records)) {
    if (deckOf(r.wordId) !== book.id) continue;
    learned++;
    if (r.slashed || r.stage >= 6) mastered++;
  }

  return { mastered, learned, total: book.wordCount };
}
