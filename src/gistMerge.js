import { localDate, sameLessonScope } from './scheduler.js';
import { pendingReviewRetry } from './session.js';

export function hasProgress(data) {
  const pools = [data.records, data.studyDays, data.drill?.points, data.drill?.wrong, data.sets];
  return pools.some(pool => Object.keys(pool || {}).length > 0);
}

export function cloudSettings(settings) {
  const copy = { ...settings };
  delete copy.gistToken;
  return copy;
}

export function sameData(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key)
    && sameData(a[key], b[key]));
}

function mergeEntries(local = {}, remote = {}, base, newer, choose) {
  const ids = new Set([...Object.keys(local), ...Object.keys(remote)]);
  return Object.fromEntries(Array.from(ids, id => {
    const a = local[id];
    const b = remote[id];
    const original = base?.[id];
    if (!a || !b) return [id, a || b];
    if (original && sameData(a, original)) return [id, b];
    if (original && sameData(b, original)) return [id, a];
    return [id, choose(a, b, newer[id])];
  }));
}

function chooseRecord(a, b, newer) {
  if (a.lastDate !== b.lastDate) return a.lastDate > b.lastDate ? a : b;
  if (a.slashed !== b.slashed) return a.slashed ? a : b;
  if (a.stage !== b.stage) return a.stage > b.stage ? a : b;
  return newer;
}

function choosePoint(a, b, newer) {
  const total = a.right + a.wrong - b.right - b.wrong;
  if (total) return total > 0 ? a : b;
  if (a.lastDate !== b.lastDate) return a.lastDate > b.lastDate ? a : b;
  if (a.right !== b.right) return a.right > b.right ? a : b;
  if (a.streak !== b.streak) return a.streak > b.streak ? a : b;
  return newer;
}

function chooseWrong(a, b, newer) {
  if (a.lastDate === b.lastDate) return newer;
  return a.lastDate > b.lastDate ? a : b;
}

function mergeSettings(local, remote, base, preferred) {
  const settings = { ...remote.settings, ...local.settings, ...preferred.settings };
  for (const key of Object.keys(settings)) {
    if (key === 'gistId' || key === 'gistToken') continue;
    if (!Object.hasOwn(base?.settings || {}, key)) continue;
    const original = base.settings[key];
    const localChanged = !sameData(local.settings[key], original);
    const remoteChanged = Object.hasOwn(remote.settings, key) && !sameData(remote.settings[key], original);
    if (localChanged !== remoteChanged) settings[key] = localChanged ? local.settings[key] : remote.settings[key];
  }

  settings.gistToken = local.settings.gistToken;
  settings.gistId = local.settings.gistId || remote.settings.gistId || '';
  return settings;
}

function clearedSession(active, idle, base, equivalents) {
  if (!idle || idle.session != null) return false;
  const s = active.session;
  const today = record => record?.lastDate === s.day;

  // 只有一端清空了上次同步的队列。重做答对再点继续时，词条记录可能完全没变。
  if (sameData(s, base?.session)) return Object.values(idle.records).some(today);

  // 首次同步或双方都改过现场，逐词核对。加餐刚开始时两端记录相同，但新队列仍有效。
  const pending = [...s.review, ...s.spot, ...s.fresh, ...s.queue.map(step => step.wordId)];
  const learned = id => equivalents?.effectiveRecord(id, idle.records) ?? idle.records[id];
  if (!pending.length || !pending.every(id => today(learned(id)))) return false;

  // 另一端也只有相同的错题记录时，没有证据表明已重做。
  return !s.queue.some(({ wordId }) => {
    const record = active.records[wordId];
    return pendingReviewRetry(s, record) && sameData(record, learned(wordId));
  });
}

function chooseSession(preferred, other, settings, records, base, equivalents) {
  const day = localDate(new Date(preferred.updatedAt));
  const completed = s => s.done.new + s.done.review;
  const a = preferred.session?.day === day ? preferred : null;
  const b = other?.session?.day === day ? other : null;
  let source = a || b;
  if (!source) return null;

  if (a && b) {
    // 初见后点继续不会增加完成数。此时优先保留相对基线有推进的现场。
    const advanced = sameData(a.session, base?.session) && !sameData(b.session, base.session);
    const difference = completed(b.session) - completed(a.session);
    if (difference > 0 || (difference === 0 && advanced)) source = b;
  }
  if (clearedSession(source, source === preferred ? other : preferred, base, equivalents)) return null;

  const plan = source.settings;
  if (!sameLessonScope(plan.currentLesson, settings.currentLesson)) return null;
  const keys = ['currentDeckId', 'dailyNewLimit', 'dailyReviewCap'];
  if (keys.some(key => plan[key] !== settings[key])) return null;

  const { session } = source;
  return { ...session, fresh: session.fresh.filter(id => !Object.hasOwn(records, id)) };
}

export function mergeSave(local, remote, base = null, equivalents) {
  const protect = !base && hasProgress(local) !== hasProgress(remote);
  const preferLocal = protect ? hasProgress(local) : Date.parse(local.updatedAt) > Date.parse(remote.updatedAt);
  const preferred = preferLocal ? local : remote;
  const other = preferLocal ? remote : local;
  const records = mergeEntries(local.records, remote.records, base?.records, preferred.records, chooseRecord);
  const sets = mergeEntries(local.sets, remote.sets, base?.sets, preferred.sets, choosePoint);

  function mergeDrill(key, choose) {
    const newer = preferred.drill?.[key];
    return mergeEntries(local.drill?.[key], remote.drill?.[key], base?.drill?.[key], newer, choose);
  }

  const drill = { points: mergeDrill('points', choosePoint), wrong: mergeDrill('wrong', chooseWrong) };
  const settings = mergeSettings(local, remote, base, preferred);
  const studyDays = [...new Set([...local.studyDays, ...remote.studyDays])].sort();
  const session = chooseSession(preferred, protect ? null : other, settings, records, base, equivalents);
  return { ...preferred, records, drill, sets, settings, studyDays, session };
}
