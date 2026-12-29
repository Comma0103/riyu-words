import { exportJson, parseImportJson } from './store.js';
import { cloudSettings, hasProgress, mergeSave, sameData } from './gistMerge.js';
import { completeSave, summarizeSave } from './recovery.js';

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
  return { ...data, settings: cloudSettings(data.settings) };
}

function gistPath(id) {
  if (!id) throw new Error('请填写要拉取的 Gist ID。');
  return '/' + encodeURIComponent(id);
}

async function readFiles(token, id, keepalive) {
  const gist = await gistRequest(token, gistPath(id), 'GET', undefined, keepalive);
  return gist.files || {};
}

async function readContent(file, keepalive = false) {
  if (!file) throw new Error('此 Gist 中没有日语学习备份。');
  if (!file.truncated) return file.content;
  const raw = await fetch(file.raw_url, { keepalive, cache: 'no-store' });
  if (!raw.ok) throw new Error('未能下载完整的学习备份。');
  return raw.text();
}

const deviceFile = /^jp_device_([a-z0-9]{4,12})\.json$/;
const restoreFile = 'jp_restore.json';

function savedTime(file) {
  // savedAt 在文件开头，正文被截断时也能排序，无需再下载各台设备的存档。
  const date = file?.content?.match(/"savedAt"\s*:\s*"([^"]+)"/)?.[1];
  return Date.parse(date) || 0;
}

function deviceFiles(device, data, files) {
  if (typeof device.id !== 'string' || !/^[a-z0-9]{4,12}$/.test(device.id)) {
    throw new Error('本机设备编号有误。');
  }
  const name = 'jp_device_' + device.id + '.json';
  const content = JSON.stringify({
    version: 1,
    deviceId: device.id,
    deviceName: device.name,
    savedAt: new Date().toISOString(),
    summary: summarizeSave(data),
    save: cloudSave(data)
  });

  const extra = { [name]: { content } };
  const others = Object.keys(files).filter(key => key !== name && deviceFile.test(key));
  others.sort((a, b) => savedTime(files[b]) - savedTime(files[a]));
  for (const key of others.slice(4)) extra[key] = null;
  return extra;
}

async function upload(token, gistId, data, keepalive, extraFiles) {
  const content = exportJson(cloudSave(data));
  const body = { files: { [filename]: { content }, ...extraFiles } };
  if (!gistId) body.public = false;
  const path = gistId ? gistPath(gistId) : '';
  const result = await gistRequest(token, path, gistId ? 'PATCH' : 'POST', body, keepalive);
  if (!result.id) throw new Error('GitHub 没有返回 Gist ID。');
  return result.id;
}

export async function pushGist(token, gistId, saveData, options = {}) {
  const { device, restoreId } = options;
  let extra = {};
  if (device && !options.keepalive && hasProgress(saveData)) {
    let files = options.files;
    if (gistId && !files) files = await readFiles(token, gistId);
    extra = deviceFiles(device, saveData, files || {});
  }
  if (restoreId) extra[restoreFile] = { content: JSON.stringify({ restoreId }) };
  return upload(token, gistId, saveData, options.keepalive, extra);
}

export async function findBackupGist(token, keepalive = false) {
  for (let page = 1; page <= 10; page++) {
    const path = '?per_page=30' + (page === 1 ? '' : '&page=' + page);
    const gists = await gistRequest(token, path, 'GET', undefined, keepalive);
    const match = gists.find(gist => Object.hasOwn(gist.files || {}, filename));
    if (match) return match.id;
    if (gists.length < 30) break;
  }
  return '';
}

export async function pullGist(token, gistId, keepalive = false) {
  const files = await readFiles(token, gistId, keepalive);
  return parseImportJson(await readContent(files[filename], keepalive));
}

export async function listCloudRecovery(token, gistId) {
  const path = gistPath(gistId) + '/commits?per_page=10';
  const [files, history] = await Promise.all([readFiles(token, gistId), gistRequest(token, path, 'GET')]);
  const names = Object.keys(files).filter(name => deviceFile.test(name));
  const entries = await Promise.all(names.map(async name => {
    try {
      const item = JSON.parse(await readContent(files[name]));
      if (item.version !== 1 || item.deviceId !== name.match(deviceFile)[1]) return;
      if (typeof item.deviceName !== 'string' || !Number.isFinite(Date.parse(item.savedAt))) return;
      const save = cloudSave(parseImportJson(JSON.stringify(item.save)));
      return { ...item, save, summary: summarizeSave(save) };
    } catch {
      // 单台设备的文件损坏时仍能恢复其他版本。
    }
  }));
  const devices = entries.filter(Boolean).sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
  const commits = history.slice(0, 10).map(item => ({
    sha: item.version,
    committedAt: item.committed_at,
    additions: item.change_status?.additions ?? 0,
    deletions: item.change_status?.deletions ?? 0
  }));
  return { devices, commits };
}

export async function pullCloudVersion(token, gistId, sha) {
  const path = gistPath(gistId) + '/' + encodeURIComponent(sha);
  const gist = await gistRequest(token, path, 'GET');
  return parseImportJson(await readContent(gist.files?.[filename]));
}

export async function syncWithGist(localSave, options = {}) {
  const { gistToken, gistId } = localSave.settings;
  const { base, device, mode = 'merge' } = options;
  let id = gistId || await findBackupGist(gistToken, options.keepalive);
  if (!id && mode === 'pull') throw new Error('没有找到云端备份，请检查 Gist ID。');

  const files = id ? await readFiles(gistToken, id, options.keepalive) : {};
  let restoreId = options.restoreId;
  if (!restoreId && files[restoreFile]) {
    restoreId = JSON.parse(await readContent(files[restoreFile], options.keepalive)).restoreId;
    if (typeof restoreId !== 'string' || !restoreId) throw new Error('云端回滚标识有误，已暂停同步。');
  }

  const restored = restoreId && !options.restoreId && restoreId !== device?.restores?.[id];
  let saveData = localSave;
  let pushed = false;
  if (restored || mode === 'pull') {
    // 回滚后的第一次同步须直接采用云端结果，避免把已经撤销的记录合并回来。
    saveData = completeSave(parseImportJson(await readContent(files[filename], options.keepalive)));
  } else if (!id || mode === 'push') {
    id = await pushGist(gistToken, id, localSave, { ...options, files });
    pushed = true;
  } else {
    const remote = parseImportJson(await readContent(files[filename], options.keepalive));
    const otherGist = base?.settings?.gistId && base.settings.gistId !== id;
    saveData = mergeSave(localSave, remote, otherGist ? null : base, options.equivalents);
    saveData.settings.gistId = id;
    const comparable = { ...remote, settings: { ...remote.settings, gistId: id } };
    if (!sameData(cloudSave(saveData), cloudSave(comparable))) {
      await pushGist(gistToken, id, saveData, { ...options, files });
      pushed = true;
    }
  }

  saveData = { ...saveData, settings: { ...saveData.settings, gistToken, gistId: id } };
  const changedLocal = !sameData(saveData, localSave);
  return { saveData, gistId: id, changedLocal, pushed, restored: Boolean(restored), restoreId };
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
