const key = 'jp_study_save_v1';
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
  const text = storage.getItem(key);
  const saved = text === null ? {} : readJson(text);
  if (!isObject(saved) || ('settings' in saved && !isObject(saved.settings))) {
    throw new Error('本地存档格式有误。');
  }
  return checkSave({
    version: 1,
    updatedAt: new Date().toISOString(),
    records: {},
    studyDays: [],
    ...saved,
    settings: { ...defaults, ...saved.settings }
  });
}

export function saveSave(data, storage = window.localStorage) {
  const updatedAt = new Date().toISOString();
  const saved = checkSave({ ...data, updatedAt });
  storage.setItem(key, JSON.stringify(saved));
  data.updatedAt = updatedAt;
}

export function exportJson(data) {
  return JSON.stringify(checkSave(data), null, 2);
}

export function parseImportJson(text) {
  return checkSave(readJson(text));
}
