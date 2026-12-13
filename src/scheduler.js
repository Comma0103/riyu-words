import { createEquivalents } from './equivalents.js';
import { shuffle } from './quiz.js';

const intervals = [0, 1, 2, 4, 7, 15, 30];

export function normalizeLessons(scope, available) {
  const values = Array.isArray(scope) ? scope : [scope];
  const valid = values.filter(n => Number.isSafeInteger(n) && n > 0);
  const lessons = [...new Set(valid)].sort((a, b) => a - b);
  if (!available) return lessons;

  const allowed = new Set(available);
  const selected = lessons.filter(n => allowed.has(n));
  return selected.length === allowed.size ? [] : selected;
}

export function packLessonScope(lessons, available) {
  const selected = normalizeLessons(lessons, available);
  if (selected.length === 0) return 0;
  return selected.length === 1 ? selected[0] : selected;
}

export function inLessonScope(lesson, scope) {
  if (Array.isArray(scope)) return scope.length === 0 || scope.includes(lesson);
  return !scope || scope === lesson;
}

export function sameLessonScope(a, b) {
  if (a === b) return true;
  const left = normalizeLessons(a);
  const right = normalizeLessons(b);
  return left.length === right.length && left.every((n, i) => n === right[i]);
}

function lessonRange(first, last) {
  return first === last ? String(first) : first + '–' + last;
}

export function formatLessonScope(scope) {
  const lessons = normalizeLessons(scope);
  if (!lessons.length) return '全部课次';

  const ranges = [];
  let first = lessons[0];
  for (const [i, n] of lessons.entries()) {
    if (lessons[i + 1] === n + 1) continue;
    ranges.push(lessonRange(first, n));
    first = lessons[i + 1];
  }
  if (ranges.length > 3) return '已选 ' + lessons.length + ' 课';
  return '第 ' + ranges.join('、') + ' 课';
}

export function lessonGroups(deckId, lessons) {
  const numbers = normalizeLessons(lessons);
  const textbook = /^biaori-[1-6]$/.test(deckId);
  if (!textbook && numbers.length <= 8) return [];

  // 上下册沿用教材课号，单元编号也接着上册往下排。
  const unitSize = ['biaori-5', 'biaori-6'].includes(deckId) ? 3 : 4;
  const groups = new Map();
  for (const [i, n] of numbers.entries()) {
    const unit = textbook ? Math.ceil(n / unitSize) : Math.floor(i / 5) + 1;
    if (!groups.has(unit)) groups.set(unit, []);
    groups.get(unit).push(n);
  }
  return [...groups].map(([unit, lessons]) => ({
    label: textbook ? '第 ' + unit + ' 单元' : lessonRange(lessons[0], lessons.at(-1)) + ' 课',
    lessons
  }));
}

export function lessonProgress(words, records, groups) {
  const equivalents = createEquivalents(groups);
  const rows = new Map();
  for (const { id, lesson } of words) {
    if (!rows.has(lesson)) rows.set(lesson, { lesson, learned: 0, mastered: 0, total: 0 });
    const row = rows.get(lesson);
    row.total++;
    const record = equivalents.effectiveRecord(id, records);
    if (record) row.learned++;
    if (record?.slashed || record?.stage >= 6) row.mastered++;
  }
  return [...rows.values()].sort((a, b) => a.lesson - b.lesson);
}

export function localDate(date) {
  return new Intl.DateTimeFormat('sv-SE').format(date);
}

export function shiftDate(day, days) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function streak(studyDays, today) {
  const days = new Set(studyDays);
  let day = days.has(today) ? today : shiftDate(today, -1);
  let count = 0;
  while (days.has(day)) {
    count++;
    day = shiftDate(day, -1);
  }
  return count;
}

export function studiedToday(records, day, equivalents) {
  const seen = new Set();
  const done = { new: 0, review: 0, spot: 0 };
  for (const [id, record] of Object.entries(records)) {
    if (record.lastDate !== day) continue;
    const key = equivalents.groupOf(id)[0];
    if (seen.has(key)) continue;
    seen.add(key);
    const current = equivalents.effectiveRecord(key, records);
    done[current.lastStudyKind || 'new']++;
  }
  return done;
}

export function buildDailyPlan(words, records, settings, todayStr, groups) {
  const equivalents = createEquivalents(groups);
  const done = studiedToday(records, todayStr, equivalents);
  const representatives = new Map();

  for (const word of words) {
    const current = word.deckId === settings.currentDeckId && inLessonScope(word.lesson, settings.currentLesson);
    if (!current && !records[word.id]) continue;
    const key = equivalents.groupOf(word.id)[0];
    // 同组先用所选课次的词条；同册有多个义项时，沿用已有直接记录的那一条。
    const rank = 2 * Number(current) + Number(Boolean(records[word.id]));
    if (!representatives.has(key) || rank > representatives.get(key).rank) {
      representatives.set(key, { word, rank, current });
    }
  }

  const due = [];
  const familiar = [];
  const unchecked = [];
  const fresh = [];
  for (const { word, current } of representatives.values()) {
    const record = equivalents.effectiveRecord(word.id, records);
    if (!record) {
      fresh.push(word);
      continue;
    }
    if (record.lastDate >= todayStr) continue;
    if (record.slashed || record.stage >= 6) {
      const pool = current && !records[word.id] ? unchecked : familiar;
      pool.push(word);
    } else if (record.stage >= 1 && record.nextDate <= todayStr) {
      due.push({ word, record });
    }
  }

  due.sort((a, b) => Number(a.record.stage > 2) - Number(b.record.stage > 2)
    || a.record.nextDate.localeCompare(b.record.nextDate));
  const spotCap = unchecked.length ? 10 : 5;
  const spot = [...shuffle(unchecked), ...shuffle(familiar)];
  return {
    review: due.slice(0, Math.max(0, settings.dailyReviewCap - done.review)).map(item => item.word),
    spot: spot.slice(0, Math.max(0, spotCap - done.spot)),
    fresh: fresh.slice(0, Math.max(0, settings.dailyNewLimit - done.new))
  };
}

export function applyReviewResult(record, wordId, isCorrect, todayStr, kind) {
  const mature = record?.slashed || record?.stage >= 6;
  let lastStudyKind = kind;
  if (!lastStudyKind) lastStudyKind = mature ? 'spot' : 'review';
  if (!record) lastStudyKind = 'new';
  const wrongCount = (record?.wrongCount || 0) + Number(!isCorrect);
  if (record?.lastDate === todayStr) return { ...record, wordId, wrongCount };
  let stage = 1;
  if (record && isCorrect) stage = Math.min(6, record.stage + 1);
  if (record && !isCorrect) stage = mature ? 2 : Math.max(1, record.stage - 1);
  const nextDate = shiftDate(todayStr, isCorrect ? intervals[stage] : 1);
  const slashed = Boolean(record?.slashed && isCorrect);
  return { wordId, stage, slashed, lastDate: todayStr, nextDate, wrongCount, lastStudyKind };
}
