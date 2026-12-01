import { createEquivalents } from './equivalents.js';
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
    const inLesson = !settings.currentLesson || word.lesson === settings.currentLesson;
    const current = word.deckId === settings.currentDeckId && inLesson;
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
