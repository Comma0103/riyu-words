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

function checkSave(data) {
  if (!isObject(data) || data.version !== 1 || typeof data.updatedAt !== 'string' ||
      !Number.isFinite(Date.parse(data.updatedAt)) || !isObject(data.settings) ||
      !isObject(data.records) || !Array.isArray(data.studyDays)) {
    throw new Error('存档格式有误，请检查版本、日期、设置和学习记录。');
  }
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

export function parseImportJson(text) {
  const data = checkSave(readJson(text));
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if (data.session != null) {
    const s = data.session;
    const count = n => Number.isSafeInteger(n) && n >= 0;
    const id = value => typeof value === 'string' && value.length > 0;
    const ids = list => Array.isArray(list) && list.every(id);
    if (!isObject(s) || !date.test(s.day) || !id(s.deckId) || !count(s.lesson) ||
        !['new', 'review', 'spot'].includes(s.kind) || ![null, false, true].includes(s.revealed) ||
        ![s.fresh, s.review, s.spot, s.group].every(ids) || !count(s.done?.new) || !count(s.done?.review) ||
        !isObject(s.mistakes) || !Object.values(s.mistakes).every(count) || !Array.isArray(s.queue) ||
        (s.revealed !== null && !s.queue.length) || !s.queue.every(step =>
          step && s.group.includes(step.wordId) && id(step.questionId) && typeof step.firstMeet === 'boolean'
          && ids(step.choices) && step.choices.includes(step.wordId))) {
      throw new Error('备份中的本组学习进度有误。');
    }
  }
  for (const [id, record] of Object.entries(data.records)) {
    if (record?.wordId !== id || !Number.isInteger(record.stage) || record.stage < 0 || record.stage > 6 ||
        !date.test(record.lastDate) || !date.test(record.nextDate) || typeof record.slashed !== 'boolean' ||
        !Number.isInteger(record.wrongCount) || record.wrongCount < 0) {
      throw new Error('备份中的单词学习记录有误。');
    }
  }
  return data;
}
