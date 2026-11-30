import { afterAnswer, buildSessionBatch, pickChoices, shuffle } from './quiz.js';
import { applyReviewResult, buildDailyPlan, shiftDate } from './scheduler.js';

const ids = words => words.map(word => word.id);

export function createSession(words, data, day, deckOf) {
  const { records, settings } = data;
  const { currentDeckId: deckId, currentLesson: lesson } = settings;
  const elsewhere = [];
  const done = { new: 0, review: 0 };
  for (const record of Object.values(records)) {
    const owner = deckOf(record.wordId);
    if (owner && owner !== deckId) elsewhere.push({ id: record.wordId, deckId: owner });
    if (record.lastDate !== day) continue;
    const kind = record.lastStudyKind || 'new';
    done[kind === 'new' ? 'new' : 'review']++;
  }
  const plan = buildDailyPlan([...words, ...elsewhere], records, settings, day);
  return {
    day, deckId, lesson, done, review: ids(plan.review), spot: ids(plan.spot), fresh: ids(plan.fresh),
    group: [], queue: [], kind: 'new', revealed: null, mistakes: {}
  };
}

export function pendingPool(s) {
  if (s.review.length) return 'review';
  if (s.spot.length) return 'spot';
  return 'fresh';
}

export function startGroup(s, words, getQuestions) {
  const pool = pendingPool(s);
  s.kind = pool === 'fresh' ? 'new' : pool;
  const byId = new Map(words.map(w => [w.id, w]));
  const group = [];
  // 另一册的词留到轮到它时再读。
  while (group.length < 5 && byId.has(s[pool][0])) group.push(byId.get(s[pool].shift()));
  if (!group.length) throw new Error('找不到本组词条，请检查词书。');
  const steps = s.kind === 'new' ? buildSessionBatch(group, getQuestions) : group.map(word => ({
    word, question: shuffle(getQuestions(word))[0], firstMeet: false
  }));
  s.group = ids(group);
  s.mistakes = {};
  s.queue = steps.map(({ word, question, firstMeet }) => ({
    wordId: word.id, questionId: question.id, firstMeet, choices: ids(pickChoices(word, words))
  }));
}

function lastStep(s) {
  return !s.queue.slice(1).some(step => step.wordId === s.queue[0].wordId);
}

export function answerStep(s, records, correct, slash = false) {
  const id = s.queue[0].wordId;
  const completed = lastStep(s);
  const count = s.kind === 'new' ? 'new' : 'review';
  let record;
  if (slash || (correct && completed)) {
    if (!(s.revealed === true && completed)) s.done[count]++;
    record = applyReviewResult(records[id], id, true, s.day, s.kind);
    if (!records[id]) record.wrongCount += s.mistakes[id] || 0;
    if (slash) {
      record.slashed = true;
      record.stage = 6;
      record.nextDate = shiftDate(s.day, 30);
    }
  } else if (!correct) {
    if (s.kind === 'new') s.mistakes[id] = (s.mistakes[id] || 0) + 1;
    else record = applyReviewResult(records[id], id, false, s.day, s.kind);
  }
  if (slash) s.queue = s.queue.filter(step => step.wordId !== id);
  s.revealed = slash ? null : correct;
  return record;
}

export function continueStep(s) {
  s.queue = afterAnswer(s.queue, s.revealed);
  s.revealed = null;
}

export function dailyTotals(s) {
  const total = { new: s.done.new + s.fresh.length, review: s.done.review + s.review.length + s.spot.length };
  const queue = s.revealed === true ? s.queue.slice(1) : s.queue;
  total[s.kind === 'new' ? 'new' : 'review'] += new Set(queue.map(step => step.wordId)).size;
  return total;
}

export function extraWords(words, records, lesson) {
  return ids(words.filter(w => !records[w.id] && (!lesson || w.lesson === lesson)).slice(0, 5));
}
