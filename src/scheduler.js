import { shuffle } from './quiz.js';

const intervals = [0, 1, 2, 4, 7, 15, 30];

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

export function buildDailyPlan(words, records, settings, todayStr) {
  const remaining = { new: settings.dailyNewLimit, review: settings.dailyReviewCap, spot: 5 };
  for (const record of Object.values(records)) {
    // 阶段 2 只记录新学和在新学时斩掉的词。
    if (record.lastDate === todayStr) remaining[record.lastStudyKind || 'new']--;
  }

  const priority = [];
  const due = [];
  const familiar = [];
  const fresh = [];
  for (const word of words) {
    const record = records[word.id];
    if (!record) {
      const inLesson = !settings.currentLesson || word.lesson === settings.currentLesson;
      if (word.deckId === settings.currentDeckId && inLesson) fresh.push(word);
    } else if (record.lastDate < todayStr) {
      if (record.slashed || record.stage >= 6) familiar.push(word);
      else if (record.nextDate <= todayStr && record.stage >= 1) {
        if (record.stage <= 2) priority.push(word);
        else due.push(word);
      }
    }
  }
  const oldestFirst = (a, b) => records[a.id].nextDate.localeCompare(records[b.id].nextDate);
  const review = [...priority.sort(oldestFirst), ...due.sort(oldestFirst)];
  return {
    review: review.slice(0, Math.max(0, remaining.review)),
    spot: shuffle(familiar).slice(0, Math.max(0, remaining.spot)),
    fresh: fresh.slice(0, Math.max(0, remaining.new))
  };
}

export function applyReviewResult(record, wordId, isCorrect, todayStr, kind) {
  const mature = record?.slashed || record?.stage >= 6;
  let lastStudyKind = kind;
  if (!lastStudyKind) lastStudyKind = mature ? 'spot' : 'review';
  if (!record) lastStudyKind = 'new';
  const wrongCount = (record?.wrongCount || 0) + Number(!isCorrect);
  if (record?.lastDate === todayStr) return { ...record, wrongCount };
  let stage = 1;
  if (record && isCorrect) stage = Math.min(6, record.stage + 1);
  if (record && !isCorrect) stage = mature ? 2 : Math.max(1, record.stage - 1);
  const nextDate = shiftDate(todayStr, isCorrect ? intervals[stage] : 1);
  const slashed = Boolean(record?.slashed && isCorrect);
  return { wordId, stage, slashed, lastDate: todayStr, nextDate, wrongCount, lastStudyKind };
}
