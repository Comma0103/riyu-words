import { cloudSettings, hasProgress, sameData } from './gistMerge.js';
import { localDate, streak } from './scheduler.js';
import { loadSave } from './store.js';

const deviceKey = 'jp_device_meta_v1';
const pointsKey = 'jp_recovery_points_v1';

function platform() {
  const { userAgent, platform, maxTouchPoints } = navigator;
  const info = userAgent + ' ' + platform;
  if (/iPhone/i.test(info)) return 'iPhone';
  if (/iPad/i.test(info) || (/Mac/i.test(platform) && maxTouchPoints > 1)) return 'iPad';
  if (/Android/i.test(info)) return 'Android';
  if (/Mac/i.test(info)) return 'MacBook';
  if (/Windows|Win32/i.test(info)) return 'Windows';
  return '设备';
}

function read(key, storage) {
  try {
    return JSON.parse(storage.getItem(key));
  } catch {
    return null;
  }
}

export function loadDeviceMeta(storage = window.localStorage) {
  const meta = read(deviceKey, storage);
  if (typeof meta?.id === 'string' && /^[a-z0-9]{4}$/.test(meta.id) && typeof meta.name === 'string') return meta;

  const id = Array.from(crypto.getRandomValues(new Uint8Array(4)), n => (n % 36).toString(36)).join('');
  const device = { id, name: platform() + '-' + id };
  try {
    storage.setItem(deviceKey, JSON.stringify(device));
  } catch {
    // 空间不足时仍可查看备份。
  }
  return device;
}

export function saveDeviceName(name, storage = window.localStorage) {
  const device = loadDeviceMeta(storage);
  device.name = name.trim() || platform() + '-' + device.id;
  storage.setItem(deviceKey, JSON.stringify(device));
  return device;
}

export function rememberRestore(gistId, restoreId, storage) {
  const device = loadDeviceMeta(storage);
  device.restores = { ...device.restores, [gistId]: restoreId };
  storage.setItem(deviceKey, JSON.stringify(device));
}

export function completeSave(data) {
  const defaults = loadSave({ getItem: () => null });
  return { ...defaults, ...data, settings: { ...defaults.settings, ...data.settings } };
}

export function summarizeSave(data) {
  const { settings, studyDays } = completeSave(data);
  const count = pool => Object.keys(pool || {}).length;
  const days = streak(studyDays, localDate(new Date()));
  return [
    count(data.records) + ' 词',
    settings.dailyNewLimit + '新/' + settings.dailyReviewCap + '复',
    settings.enableListening && '听音',
    settings.enableSpelling && '拼写',
    '连续 ' + days + ' 天，累计打卡 ' + new Set(studyDays).size + ' 天',
    '刷题 ' + count(data.drill?.points),
    '集合 ' + count(data.sets)
  ].filter(Boolean).join(' · ');
}

export function loadRecoveryPoints(storage = window.localStorage) {
  const points = read(pointsKey, storage);
  if (!Array.isArray(points)) return [];
  return points.filter(point => point?.data?.settings).slice(0, 5);
}

// 还原点刚好占满剩余空间时，先让出最旧的一份，优先保住主存档。
export function saveWithRoom(write, storage = window.localStorage) {
  while (true) {
    try {
      return write();
    } catch (error) {
      if (error.name !== 'QuotaExceededError') throw error;
      const points = loadRecoveryPoints(storage);
      if (!points.length) throw error;
      points.pop();
      if (points.length) storage.setItem(pointsKey, JSON.stringify(points));
      else storage.removeItem(pointsKey);
    }
  }
}

export function recordRecoveryPoint(data, reason, storage = window.localStorage) {
  const settings = cloudSettings(data.settings);
  const defaults = completeSave({}).settings;
  const custom = Object.keys(defaults).some(key =>
    key !== 'gistToken' && key !== 'gistId' && !sameData(settings[key] ?? defaults[key], defaults[key]));
  if (!hasProgress(data) && !custom) return;

  const save = { ...data, settings };
  const points = loadRecoveryPoints(storage);
  if (sameData(points[0]?.data, save)) return;

  const device = loadDeviceMeta(storage);
  points.unshift({
    id: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    reason,
    deviceName: device.name,
    summary: summarizeSave(save),
    data: save
  });

  points.splice(5);
  while (points.length) {
    try {
      storage.setItem(pointsKey, JSON.stringify(points));
      return;
    } catch (error) {
      if (error.name !== 'QuotaExceededError') return;
      points.pop();
    }
  }
}
