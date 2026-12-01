import { localDate } from './scheduler.js';

export function sameData(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key)
    && sameData(a[key], b[key]));
}

function chooseRecord(a, b, base, newer) {
  if (!a || !b) return a || b;
  if (base) {
    if (sameData(a, base)) return b;
    if (sameData(b, base)) return a;
  }
  if (a.lastDate !== b.lastDate) return a.lastDate > b.lastDate ? a : b;
  if (a.slashed !== b.slashed) return a.slashed ? a : b;
  if (a.stage !== b.stage) return a.stage > b.stage ? a : b;
  return newer;
}

export function mergeSave(local, remote, base = null) {
  const newer = Date.parse(local.updatedAt) > Date.parse(remote.updatedAt) ? local : remote;
  const ids = new Set([...Object.keys(local.records), ...Object.keys(remote.records)]);
  const records = Object.fromEntries(Array.from(ids, id => [
    id, chooseRecord(local.records[id], remote.records[id], base?.records[id], newer.records[id])
  ]));
  const settings = { ...local.settings, ...newer.settings, gistToken: local.settings.gistToken,
    gistId: local.settings.gistId || remote.settings.gistId || '' };
  const studyDays = [...new Set([...local.studyDays, ...remote.studyDays])].sort();
  const day = localDate(new Date(newer.updatedAt));
  let session = newer.session?.day === day ? newer.session : null;
  if (session) session = { ...session, fresh: session.fresh.filter(id => !Object.hasOwn(records, id)) };
  return { ...newer, records, settings, studyDays, session: session || null };
}
