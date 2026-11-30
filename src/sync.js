import { exportJson, parseImportJson } from './store.js';

const filename = 'jp_study_save.json';

export function backupJson(data) {
  return exportJson({ ...data, settings: { ...data.settings, gistToken: '' } });
}

async function gistRequest(token, gistId, method, body) {
  if (!token.trim()) throw new Error('请先填写 GitHub Token。');
  const url = 'https://api.github.com/gists' + (gistId ? '/' + encodeURIComponent(gistId) : '');
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token.trim(),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`GitHub 返回 ${response.status}，请检查 Token、Gist ID 和网络。`);
  return response.json();
}

export async function pushGist(token, gistId, saveData) {
  const body = { files: { [filename]: { content: backupJson(saveData) } } };
  if (!gistId) body.public = false;
  const result = await gistRequest(token, gistId, gistId ? 'PATCH' : 'POST', body);
  if (!result.id) throw new Error('GitHub 没有返回 Gist ID。');
  return result.id;
}

export async function pullGist(token, gistId) {
  if (!gistId) throw new Error('请填写要拉取的 Gist ID。');
  const gist = await gistRequest(token, gistId, 'GET');
  const file = gist.files?.[filename];
  if (!file) throw new Error('此 Gist 中没有日语学习备份。');
  if (!file.truncated) return parseImportJson(file.content);
  const raw = await fetch(file.raw_url);
  if (!raw.ok) throw new Error('未能下载完整的学习备份。');
  return parseImportJson(await raw.text());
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
