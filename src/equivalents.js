export function wordKey({ kanji, kana, pos = '' }) {
  const clean = text => text.normalize('NFKC').replace(/\s/g, '');
  let spelling = clean(kanji);
  let reading = clean(kana);
  const suru = pos === '动3' || pos === '动词' || pos.includes('サ变');
  const hasEnding = spelling.endsWith('する') && reading.endsWith('する');
  if (suru && spelling.length > 2 && hasEnding) {
    spelling = spelling.slice(0, -2);
    reading = reading.slice(0, -2);
  }
  return JSON.stringify([spelling, reading]);
}

function compareRecords(a, b) {
  return a.lastDate.localeCompare(b.lastDate) || Number(a.slashed) - Number(b.slashed) || a.stage - b.stage;
}

export function createEquivalents(groups = []) {
  if (!Array.isArray(groups)) return groups;
  const byId = new Map();
  for (const group of groups) {
    for (const id of group) byId.set(id, group);
  }

  function groupOf(id) {
    return byId.get(id) || [id];
  }

  function effectiveRecord(id, records) {
    let best = records[id];
    for (const other of byId.get(id) || []) {
      const record = records[other];
      if (record && (!best || compareRecords(record, best) > 0)) best = record;
    }
    return best;
  }

  return { groupOf, effectiveRecord };
}
