import { pushLocalSave } from './localClient.js';

export const saveKey = 'jp_study_save_v1';
const defaults = {
  currentDeckId: 'biaori-1',
  currentLesson: 0,
  dailyNewLimit: 15,
  dailyReviewCap: 60,
  furiganaMode: 'always',
  speechRate: 1.0,
  enableListening: false,
  enableSpelling: false,
  enableAnimeMedia: true,
  enableSound: true,
  gistToken: '',
  gistId: ''
};

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('存档不是有效的 JSON。');
  }
}

function validLessonScope(scope) {
  if (!Array.isArray(scope)) return Number.isSafeInteger(scope) && scope >= 0;
  return scope.length > 0 && scope.every((n, i) => Number.isSafeInteger(n) && n > (scope[i - 1] ?? 0));
}

function validStats(stats, fields = ['right', 'wrong', 'streak']) {
  return isObject(stats) && Object.values(stats).every(stat => {
    if (!isObject(stat) || typeof stat.lastDate !== 'string' || !date.test(stat.lastDate)) return false;
    return fields.every(name => isCount(stat[name]));
  });
}

function validDrill(drill) {
  return isObject(drill) && validStats(drill.points) && validStats(drill.wrong, ['wrongCount']);
}

function validSets(sets) {
  return validStats(sets) && Object.values(sets).every(({ lastDate }) => {
    const time = Date.parse(lastDate);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === lastDate;
  });
}

function checkSave(data) {
  const message = '存档格式有误，请检查版本、日期、设置和学习记录。';
  if (!isObject(data) || data.version !== 1) throw new Error(message);

  const hasTime = typeof data.updatedAt === 'string' && Number.isFinite(Date.parse(data.updatedAt));
  if (!hasTime) throw new Error(message);

  if (!isObject(data.settings) || !isObject(data.records) || !Array.isArray(data.studyDays)) {
    throw new Error(message);
  }
  if ('currentLesson' in data.settings && !validLessonScope(data.settings.currentLesson)) {
    throw new Error('存档中的学习范围有误，请检查课次。');
  }
  if ('drill' in data && !validDrill(data.drill)) throw new Error('存档中的刷题记录有误，请检查次数和日期。');
  if ('sets' in data && !validSets(data.sets)) throw new Error('存档中的集合专练记录有误，请检查次数和日期。');
  return data;
}

export function loadSave(storage = window.localStorage) {
  const text = storage.getItem(saveKey);
  const saved = text === null ? {} : readJson(text);
  if (!isObject(saved) || ('settings' in saved && !isObject(saved.settings))) {
    throw new Error('本地存档格式有误。');
  }

  return checkSave({
    version: 1,
    updatedAt: new Date().toISOString(),
    session: null,
    records: {},
    drill: { points: {}, wrong: {} },
    sets: {},
    studyDays: [],
    ...saved,
    settings: { ...defaults, ...saved.settings }
  });
}

export function saveSave(data, storage = window.localStorage) {
  const previous = Date.parse(data.updatedAt) || 0;
  const updatedAt = new Date(Math.max(Date.now(), previous + 1)).toISOString();
  writeSave({ ...data, updatedAt }, storage);
  data.updatedAt = updatedAt;
  if (storage === globalThis.window?.localStorage) window.dispatchEvent(new Event('study-save'));
}

// 云端合并保留原时间，本地落盘后无需再次触发上传。
export function writeSave(data, storage = window.localStorage) {
  const text = JSON.stringify(checkSave(data));
  storage.setItem(saveKey, text);
  pushLocalSave(text);
}

export function exportJson(data) {
  return JSON.stringify(checkSave(data), null, 2);
}

const date = /^\d{4}-\d{2}-\d{2}$/;
const isCount = value => Number.isSafeInteger(value) && value >= 0;
const isId = value => typeof value === 'string' && value.length > 0;
const isIdList = list => Array.isArray(list) && list.every(isId);

function validSession(session) {
  if (!isObject(session) || !date.test(session.day)) return false;
  if (!isId(session.deckId) || !validLessonScope(session.lesson)) return false;
  if (!['new', 'review', 'spot'].includes(session.kind)) return false;
  if (![null, false, true].includes(session.revealed)) return false;

  const pools = [session.fresh, session.review, session.spot, session.group];
  if (!pools.every(isIdList)) return false;
  if (!isCount(session.done?.new) || !isCount(session.done?.review)) return false;
  if (!isObject(session.mistakes) || !Object.values(session.mistakes).every(isCount)) return false;

  if (!Array.isArray(session.queue)) return false;
  if (session.revealed !== null && !session.queue.length) return false;

  return session.queue.every(step => {
    if (!step || !session.group.includes(step.wordId)) return false;
    if (!isId(step.questionId) || typeof step.firstMeet !== 'boolean') return false;
    return isIdList(step.choices) && step.choices.includes(step.wordId);
  });
}

function validRecord(id, record) {
  if (record?.wordId !== id) return false;
  if (!Number.isInteger(record.stage) || record.stage < 0 || record.stage > 6) return false;
  if (!date.test(record.lastDate) || !date.test(record.nextDate)) return false;

  return typeof record.slashed === 'boolean' && Number.isInteger(record.wrongCount) && record.wrongCount >= 0;
}

export function parseImportJson(text) {
  const data = checkSave(readJson(text));
  if (data.session != null && !validSession(data.session)) {
    throw new Error('备份中的本组学习进度有误。');
  }

  for (const [id, record] of Object.entries(data.records)) {
    if (!validRecord(id, record)) throw new Error('备份中的单词学习记录有误。');
  }

  return data;
}
