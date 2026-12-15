import { localDate } from './scheduler.js';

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

export function mergeSave(local, remote, base = null) {
  const newer = Date.parse(local.updatedAt) > Date.parse(remote.updatedAt) ? local : remote;
  const records = mergeEntries(local.records, remote.records, base?.records, newer.records, chooseRecord);
  const sets = mergeEntries(local.sets, remote.sets, base?.sets, newer.sets, choosePoint);

  function mergeDrill(key, choose) {
    return mergeEntries(local.drill?.[key], remote.drill?.[key], base?.drill?.[key], newer.drill?.[key], choose);
  }

  const drill = { points: mergeDrill('points', choosePoint), wrong: mergeDrill('wrong', chooseWrong) };
  const settings = {
    ...local.settings,
    ...newer.settings,
    gistToken: local.settings.gistToken,
    gistId: local.settings.gistId || remote.settings.gistId || ''
  };
  const studyDays = [...new Set([...local.studyDays, ...remote.studyDays])].sort();
  const day = localDate(new Date(newer.updatedAt));
  let session = newer.session?.day === day ? newer.session : null;
  if (session) session = { ...session, fresh: session.fresh.filter(id => !Object.hasOwn(records, id)) };
  return { ...newer, records, drill, sets, settings, studyDays, session: session || null };
}
