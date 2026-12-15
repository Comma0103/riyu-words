import { mergeSave, sameData } from './gistMerge.js';
import { loadSave, writeSave } from './store.js';
import { findBackupGist, pullGist, pushGist, syncWithGist } from './sync.js';

const baseKey = 'jp_gist_base_v1';
const pendingKey = 'jp_gist_pending';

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

  async function sync(mode, request) {
    const start = loadSave();
    const { gistToken, gistId } = start.settings;
    if (!gistToken) return show('');
    deferred = false;
    lastPull = Date.now();
    show('同步中…');
    try {
      const saved = storage.getItem(baseKey);
      request.base = saved && JSON.parse(saved);
      let result;
      if (mode === 'merge') {
        result = (await syncWithGist(start, request)).saveData;
      } else {
        let id = gistId || await findBackupGist(gistToken);
        let data = start;
        if (mode === 'pull') data = await pullGist(gistToken, id);
        else id = await pushGist(gistToken, id, start);
        result = { ...data, settings: { ...start.settings, ...data.settings, gistToken, gistId: id } };
      }
      const latest = loadSave();
      if (latest.settings.gistToken !== gistToken || latest.settings.gistId !== gistId) return;
      const edited = !sameData(start, latest);
      const merged = edited ? mergeSave(latest, result, start) : result;
      if (mode === 'pull') merged.updatedAt = new Date(Math.max(Date.now(), Date.parse(latest.updatedAt) + 1,
        Date.parse(merged.updatedAt))).toISOString();
      const changed = !sameData(latest, merged);
      if (changed) writeSave(merged);
      storage.setItem(baseKey, JSON.stringify({
        settings: { gistId: result.settings.gistId },
        records: result.records,
        drill: result.drill,
        sets: result.sets
      }));
      if (edited && !sameData(merged, result)) dirty();
      else {
        storage.removeItem(pendingKey);
        show('已同步');
      }
      if (changed) updated(merged);
      return true;
    } catch (error) {
      deferred = request.keepalive;
      if (loadSave().settings.gistToken === gistToken) {
        show(error instanceof TypeError ? '网络连接失败，稍后再试。' : error.message);
      }
      return false;
    }
  }

  function run(mode = 'merge', keepalive = false) {
    let settings;
    try {
      settings = loadSave().settings;
    } catch {
      return Promise.resolve(show(''));
    }
    if (!settings.gistToken) return Promise.resolve(show(''));
    if (running) {
      if (settings.gistToken !== credentials.gistToken || settings.gistId !== credentials.gistId) {
        return running.then(() => run(mode, keepalive));
      }
      if (keepalive) options.keepalive = true;
      if (mode !== 'merge') return running.then(() => run(mode));
      return running;
    }
    clearTimeout(timer);
    credentials = settings;
    options = { keepalive };
    const execute = () => sync(mode, options);
    // 同一浏览器的多个标签页共用一次读写顺序。
    const job = navigator.locks ? navigator.locks.request(baseKey, execute) : execute();
    running = job.finally(() => { running = null; });
    return running;
  }

  function dirty() {
    clearTimeout(timer);
    if (!loadSave().settings.gistToken) return show('');
    storage.setItem(pendingKey, '1');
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
  foreground();
  return run;
}
