import { afterAnswer, buildSessionBatch, pickChoices, shuffle } from './quiz.js';
import { createEquivalents } from './equivalents.js';
import {
  applyReviewResult, buildDailyPlan, inLessonScope, sameLessonScope, shiftDate, studiedToday
} from './scheduler.js';

const ids = words => words.map(word => word.id);

export function createSession(words, data, day, deckOf, groups) {
  const { records, settings } = data;
  const { currentDeckId: deckId, currentLesson: lesson } = settings;
  const elsewhere = [];
  const equivalents = createEquivalents(groups);
  const counts = studiedToday(records, day, equivalents);
  const done = { new: counts.new, review: counts.review + counts.spot };
  for (const record of Object.values(records)) {
    const owner = deckOf(record.wordId);
    if (owner && owner !== deckId) elsewhere.push({ id: record.wordId, deckId: owner });
  }
  const plan = buildDailyPlan([...words, ...elsewhere], records, settings, day, equivalents);
  return {
    day,
    deckId,
    lesson,
    done,
    review: ids(plan.review),
    spot: ids(plan.spot),
    fresh: ids(plan.fresh),
    group: [],
    queue: [],
    kind: 'new',
    revealed: null,
    mistakes: {}
  };
}

// 常规复习答错已写入当天记录，仍要在组尾重做。重做答对后，明天的复习日期不变。
export function pendingReviewRetry(saved, record) {
  if (saved.kind !== 'review' || record?.lastDate !== saved.day) return false;
  if (saved.revealed === true && saved.queue[0]?.wordId === record.wordId) return false;
  if (record.lastStudyKind && record.lastStudyKind !== 'review') return false;
  if (record.slashed || record.stage >= 6) return false;
  return record.nextDate === shiftDate(saved.day, 1);
}

function ownAnswer(saved, id, record) {
  if (record?.wordId !== id || record.lastDate !== saved.day) return false;
  if (record.lastStudyKind && record.lastStudyKind !== saved.kind) return false;

  const current = saved.queue[0]?.wordId === id;
  if (saved.kind === 'spot') return current && saved.revealed !== null;
  if (current && saved.revealed === true) return saved.kind === 'review' || lastStep(saved);
  return pendingReviewRetry(saved, record);
}

// 旧存档或其他设备留下的待背池可能含有已学同词。只在有冲突时重排，保留仍有效的题面与选项。
export function resumeSession(words, data, day, deckOf, groups) {
  const saved = data.session;
  const { records, settings } = data;
  const equivalents = createEquivalents(groups);
  const sameBook = saved?.deckId === settings.currentDeckId;
  if (saved?.day !== day || !sameBook || !sameLessonScope(saved.lesson, settings.currentLesson)) {
    return createSession(words, data, day, deckOf, equivalents);
  }

  const seen = new Set();
  const kept = new Set();
  let stale = false;

  function keep(id, kind, active) {
    const key = equivalents.groupOf(id)[0];
    const record = equivalents.effectiveRecord(id, records);
    const answering = active && ownAnswer(saved, id, record);
    const studied = record && (kind === 'new' || record.lastDate === day);
    const mature = record?.slashed || record?.stage >= 6;
    const restored = kind === 'spot' && !mature;
    const notDue = kind === 'review' && (!record || mature || record.nextDate > day);
    const invalid = studied || restored || notDue;
    if (seen.has(key) || (!answering && invalid)) {
      stale = true;
      return false;
    }
    seen.add(key);
    return true;
  }

  for (const id of new Set(saved.queue.map(step => step.wordId))) {
    if (keep(id, saved.kind, true)) kept.add(id);
  }
  for (const pool of ['review', 'spot', 'fresh']) {
    for (const id of saved[pool]) keep(id, pool === 'fresh' ? 'new' : pool, false);
  }

  const plan = createSession(words, data, day, deckOf, equivalents);
  const totals = dailyTotals(saved, equivalents);
  const expected = dailyTotals(plan, equivalents);
  let unfinished = 0;
  for (const id of kept) {
    // 已写入今天记录的题不再占待背名额。常规复习答错时，要重做到答对才计完成。
    if (records[id]?.lastDate !== day) unfinished++;
    else if (saved.kind === 'review' && !(saved.revealed === true && saved.queue[0].wordId === id)) {
      plan.done.review--;
    }
  }

  if (saved.done.new !== plan.done.new || saved.done.review !== plan.done.review) stale = true;
  if (totals.new < expected.new || totals.review < expected.review) stale = true;
  if (!stale) return saved;

  const activeKeys = new Set([...kept].map(id => equivalents.groupOf(id)[0]));
  const currentPool = saved.kind === 'new' ? 'fresh' : saved.kind;
  for (const pool of ['review', 'spot', 'fresh']) {
    const limit = plan[pool].length - (pool === currentPool ? unfinished : 0);
    plan[pool] = plan[pool].filter(id => !activeKeys.has(equivalents.groupOf(id)[0])).slice(0, Math.max(0, limit));
  }
  plan.kind = saved.kind;
  plan.group = saved.group.filter(id => kept.has(id));
  plan.queue = saved.queue.filter(step => kept.has(step.wordId));
  plan.mistakes = Object.fromEntries(Object.entries(saved.mistakes).filter(([id]) => kept.has(id)));
  if (plan.queue[0] && plan.queue[0] === saved.queue[0]) plan.revealed = saved.revealed;
  return plan;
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
    word,
    question: shuffle(getQuestions(word))[0],
    firstMeet: false
  }));

  s.group = ids(group);
  s.mistakes = {};
  s.queue = steps.map(({ word, question, firstMeet }) => ({
    wordId: word.id,
    questionId: question.id,
    firstMeet,
    choices: ids(pickChoices(word, words))
  }));
}

function lastStep(s) {
  return !s.queue.slice(1).some(step => step.wordId === s.queue[0].wordId);
}

export function answerStep(s, records, correct, slash = false, groups) {
  const id = s.queue[0].wordId;
  const base = createEquivalents(groups).effectiveRecord(id, records);
  const singleSpot = groups && s.kind === 'spot';
  const completed = lastStep(s);
  const count = s.kind === 'new' ? 'new' : 'review';
  let record;
  if (slash || (correct && completed)) {
    const counted = completed && (s.revealed === true || (singleSpot && s.revealed === false));
    if (!counted) s.done[count]++;
    record = applyReviewResult(base, id, true, s.day, s.kind);
    if (!base) record.wrongCount += s.mistakes[id] || 0;
    if (slash || (singleSpot && base?.slashed)) {
      record.slashed = true;
      record.stage = 6;
      record.nextDate = shiftDate(s.day, 30);
    }
  } else if (!correct) {
    if (s.kind === 'new') s.mistakes[id] = (s.mistakes[id] || 0) + 1;
    else record = applyReviewResult(base, id, false, s.day, s.kind);
    if (singleSpot) s.done.review++;
  }
  if (slash) s.queue = s.queue.filter(step => step.wordId !== id);
  s.revealed = slash ? null : correct;
  return record;
}

export function continueStep(s, groups) {
  s.queue = afterAnswer(s.queue, s.revealed || (groups && s.kind === 'spot'));
  s.revealed = null;
}

export function dailyTotals(s, groups) {
  const total = { new: s.done.new + s.fresh.length, review: s.done.review + s.review.length + s.spot.length };
  const finished = s.revealed === true || (groups && s.kind === 'spot' && s.revealed === false);
  const queue = finished ? s.queue.slice(1) : s.queue;
  total[s.kind === 'new' ? 'new' : 'review'] += new Set(queue.map(step => step.wordId)).size;
  return total;
}

export function extraWords(words, records, lesson, groups) {
  const equivalents = createEquivalents(groups);
  const seen = new Set();
  const extra = [];
  for (const word of words) {
    if (!inLessonScope(word.lesson, lesson)) continue;
    const key = equivalents.groupOf(word.id)[0];
    if (seen.has(key) || equivalents.effectiveRecord(word.id, records)) continue;
    seen.add(key);
    extra.push(word.id);
    if (extra.length === 5) break;
  }
  return extra;
}
