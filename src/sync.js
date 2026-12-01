import { exportJson, parseImportJson } from './store.js';
import { mergeSave, sameData } from './gistMerge.js';

export { mergeSave };
const filename = 'jp_study_save.json';

export function backupJson(data) {
  return exportJson({ ...data, settings: { ...data.settings, gistToken: '' } });
}

async function gistRequest(token, path, method, body, keepalive = false) {
  if (!token.trim()) throw new Error('请先填写 GitHub Token。');
  const url = 'https://api.github.com/gists' + path;
  const text = JSON.stringify(body);
  if (keepalive && text && new Blob([text]).size > 60 * 1024) {
    throw new Error('存档较大，回到页面后继续同步。');
  }
  const response = await fetch(url, {
    method, keepalive, cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token.trim(),
      'Content-Type': 'application/json'
    },
    body: text
  });
  if (!response.ok) throw new Error(`GitHub 返回 ${response.status}，请检查 Token、Gist ID 和网络。`);
  return response.json();
}

function cloudSave(data) {
  const settings = { ...data.settings };
  delete settings.gistToken;
  return { ...data, settings };
}

async function upload(token, gistId, data, keepalive) {
  const content = exportJson(cloudSave(data));
  const body = { files: { [filename]: { content } } };
  if (!gistId) body.public = false;
  const path = gistId ? '/' + encodeURIComponent(gistId) : '';
  const result = await gistRequest(token, path, gistId ? 'PATCH' : 'POST', body, keepalive);
  if (!result.id) throw new Error('GitHub 没有返回 Gist ID。');
  return result.id;
}

export function pushGist(token, gistId, saveData) {
  return upload(token, gistId, saveData, false);
}

export async function findBackupGist(token, keepalive = false) {
  const gists = await gistRequest(token, '?per_page=30', 'GET', undefined, keepalive);
  return gists.find(gist => Object.hasOwn(gist.files || {}, filename))?.id || '';
}

export async function pullGist(token, gistId, keepalive = false) {
  if (!gistId) throw new Error('请填写要拉取的 Gist ID。');
  const gist = await gistRequest(token, '/' + encodeURIComponent(gistId), 'GET', undefined, keepalive);
  const file = gist.files?.[filename];
  if (!file) throw new Error('此 Gist 中没有日语学习备份。');
  if (!file.truncated) return parseImportJson(file.content);
  const raw = await fetch(file.raw_url, { keepalive, cache: 'no-store' });
  if (!raw.ok) throw new Error('未能下载完整的学习备份。');
  return parseImportJson(await raw.text());
}

export async function syncWithGist(localSave, options = {}) {
  const { gistToken, gistId } = localSave.settings;
  let id = gistId || await findBackupGist(gistToken, options.keepalive);
  let saveData = localSave;
  let pushed = false;
  if (id) {
    const remote = await pullGist(gistToken, id, options.keepalive);
    const base = options.base;
    const otherGist = base?.settings?.gistId && base.settings.gistId !== id;
    const merged = mergeSave(localSave, remote, otherGist ? null : base);
    saveData = { ...merged, settings: { ...merged.settings, gistId: id } };
    const comparable = { ...remote, settings: { ...remote.settings, gistId: id } };
    if (!sameData(cloudSave(saveData), cloudSave(comparable))) {
      await upload(gistToken, id, saveData, options.keepalive);
      pushed = true;
    }
  } else {
    id = await upload(gistToken, '', localSave, options.keepalive);
    saveData = { ...localSave, settings: { ...localSave.settings, gistId: id } };
    pushed = true;
  }
  return { saveData, gistId: id, changedLocal: !sameData(saveData, localSave), pushed };
}

export function buildReminderIcs(hour, minute) {
  const now = new Date();
  const start = new Date(now);
  start.setHours(hour, minute, 0, 0);
  if (start <= now) start.setDate(start.getDate() + 1);
  const pad = value => String(value).padStart(2, '0');
  const date = String(start.getFullYear()) + pad(start.getMonth() + 1) + pad(start.getDate());
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Japanese Study//Daily Reminder//ZH',
    'BEGIN:VEVENT', 'UID:daily-study-' + pad(hour) + pad(minute) + '@jp-study.local',
    'DTSTAMP:' + stamp, 'DTSTART:' + date + 'T' + pad(hour) + pad(minute) + '00',
    'DURATION:PT5M', 'RRULE:FREQ=DAILY', 'SUMMARY:日雨单词',
    'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:复习今天的日语单词',
    'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''
  ].join('\r\n');
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let reminderTime = '20:30';
let timer;
export function currentReminderTime() {
  return reminderTime;
}

export function scheduleNotification(time = reminderTime) {
  reminderTime = time;
  clearTimeout(timer);
  if (globalThis.Notification?.permission !== 'granted') return;
  const next = new Date();
  const [hour, minute] = time.split(':').map(Number);
  next.setHours(hour, minute, 0, 0);
  if (next <= new Date()) next.setDate(next.getDate() + 1);
  timer = setTimeout(() => {
    try {
      new Notification('日雨单词', { body: '今天的单词等你来复习。' });
    } finally {
      scheduleNotification();
    }
  }, next.getTime() - Date.now());
}
