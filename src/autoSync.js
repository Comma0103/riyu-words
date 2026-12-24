import { cloudSettings, mergeSave, sameData } from './gistMerge.js';
import { completeSave, loadDeviceMeta, recordRecoveryPoint, rememberRestore, saveWithRoom } from './recovery.js';
import { loadSave, parseImportJson, writeSave } from './store.js';
import { syncWithGist } from './sync.js';

const baseKey = 'jp_gist_base_v1';
const pendingKey = 'jp_gist_pending';

function editedDuringSync(start, latest) {
  const content = ['records', 'drill', 'sets', 'studyDays'];
  if (content.some(key => !sameData(start[key], latest[key]))) return true;
  if (!sameData(cloudSettings(start.settings), cloudSettings(latest.settings))) return true;

  const s = latest.session;
  if (!s || sameData(start.session, s)) return false;
  return s.done.new + s.done.review > 0 || s.revealed !== null;
}

function advanceTime(data, local) {
  const latest = Math.max(Date.parse(data.updatedAt), Date.parse(local.updatedAt));
  data.updatedAt = new Date(Math.max(Date.now(), latest + 1)).toISOString();
}

export function connectAutoSync(status, updated) {
  let storage;
  try {
    storage = window.localStorage;
  } catch {
    return async () => false;
  }
  let lastPull = -Infinity;
  let timer;
  let running;
  let options;
  let credentials;
  let deferred = false;

  function show(message) {
    status.hidden = !message;
    status.textContent = message;
  }

  function restoreLocal(target, local) {
    const restored = completeSave(parseImportJson(JSON.stringify(target)));
    const { gistToken, gistId } = local.settings;
    Object.assign(restored.settings, { gistToken, gistId });
    advanceTime(restored, local);
    recordRecoveryPoint(local, '回滚前', storage);
    saveWithRoom(() => writeSave(restored), storage);
    return restored;
  }

  function applyResult(start, request, { saveData: result, restored, restoreId }) {
    const latest = loadSave();
    if (latest.settings.gistToken !== start.settings.gistToken) return false;
    if (latest.settings.gistId !== start.settings.gistId) return false;

    const edited = !restored && editedDuringSync(start, latest);
    const merged = edited ? mergeSave(latest, result, start) : result;
    // 电脑启动器只接受时间不早于磁盘的存档。
    const older = Date.parse(merged.updatedAt) < Date.parse(latest.updatedAt);
    if (request.mode === 'pull' || (restored && older)) advanceTime(merged, latest);

    const changed = !sameData(latest, merged);
    if (changed || restored) {
      const reason = request.mode === 'pull' ? '拉取覆盖前' : '云端合并前';
      recordRecoveryPoint(latest, reason, storage);
      saveWithRoom(() => writeSave(merged), storage);
    }

    const baseline = JSON.stringify({
      settings: cloudSettings(result.settings),
      records: result.records,
      drill: result.drill,
      sets: result.sets
    });
    saveWithRoom(() => storage.setItem(baseKey, baseline), storage);
    if (restored || request.restoreId) {
      saveWithRoom(() => rememberRestore(result.settings.gistId, restoreId, storage), storage);
    }

    clearTimeout(timer);
    storage.removeItem(pendingKey);
    if (edited && !sameData(merged, result)) dirty();
    else show('已同步');
    if (changed || restored || request.target) updated(merged);
    if (restored && request.mode === 'push') {
      show('已按云端回滚，未上传旧记录。');
      return false;
    }
    return true;
  }

  async function sync(request) {
    const local = loadSave();
    const { gistToken, gistId } = local.settings;
    let start = local;
    deferred = false;
    lastPull = Date.now();

    try {
      if (request.target) {
        start = restoreLocal(request.target, local);
        if (!gistToken) {
          updated(start);
          return true;
        }
        const marker = 'restore:' + gistId + ':' + crypto.randomUUID();
        saveWithRoom(() => storage.setItem(pendingKey, marker), storage);
      }
      if (!gistToken) return show('');

      // 回滚时断网，重试仍要推送恢复结果，不能把旧云端记录合并回来。
      const pending = storage.getItem(pendingKey) || '';
      if (pending.startsWith('restore:' + gistId + ':') && request.mode !== 'pull') {
        if (request.keepalive) return false;
        request.mode = 'push';
        request.restoreId = pending.split(':').at(-1);
      }
      show('同步中…');
      if (request.mode === 'merge') {
        const saved = storage.getItem(baseKey);
        request.base = saved && JSON.parse(saved);
      }
      request.device = loadDeviceMeta(storage);
      const result = await syncWithGist(start, request);
      return applyResult(start, request, result);
    } catch (error) {
      deferred = request.keepalive;
      if (loadSave().settings.gistToken === gistToken) {
        show(error instanceof TypeError ? '网络连接失败，稍后再试。' : error.message);
      }
      if (start !== local) updated(loadSave());
      return false;
    }
  }

  function run(mode = 'merge', keepalive = false, target) {
    let settings;
    try {
      settings = loadSave().settings;
    } catch {
      return Promise.resolve(show(''));
    }
    if (!settings.gistToken && !target) return Promise.resolve(show(''));
    if (running) {
      const switched = settings.gistToken !== credentials.gistToken || settings.gistId !== credentials.gistId;
      if (switched || mode !== 'merge') return running.then(() => run(mode, keepalive, target));
      if (keepalive && options.mode === 'merge') options.keepalive = true;
      return running;
    }

    clearTimeout(timer);
    credentials = settings;
    options = { mode, keepalive, target };
    const execute = () => sync(options);
    // 同一浏览器的多个标签页共用一次读写顺序，回滚也要等上次同步结束。
    const job = navigator.locks ? navigator.locks.request(baseKey, execute) : execute();
    running = job.finally(() => { running = null; });
    return running;
  }

  function dirty() {
    clearTimeout(timer);
    if (!loadSave().settings.gistToken) return show('');
    if (!storage.getItem(pendingKey)?.startsWith('restore:')) storage.setItem(pendingKey, '1');
    show('待同步');
    timer = setTimeout(() => run(), 5000);
  }

  function foreground() {
    if (deferred || Date.now() - lastPull >= 30000) return run();
  }

  function background() {
    if (storage.getItem(pendingKey)) return run('merge', true);
  }

  window.addEventListener('study-save', dirty);
  window.addEventListener('focus', foreground);
  window.addEventListener('pagehide', background);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') background();
    else foreground();
  });
  run.restore = target => run('push', false, target);
  run.initial = foreground();
  return run;
}
