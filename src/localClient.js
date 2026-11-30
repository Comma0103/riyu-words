let connected = false;

export function pushLocalSave(body) {
  if (connected) fetch('/api/local-save', { method: 'POST', body }).catch(() => {});
}

export async function connectLocalSave(key, parse) {
  const tab = '?tab=' + crypto.getRandomValues(new Uint32Array(4)).join('-');
  const heartbeat = '/api/heartbeat' + tab;
  const bye = '/api/bye' + tab;
  const probe = new AbortController();
  const timeout = setTimeout(() => probe.abort(), 800);
  try {
    const reply = await fetch(heartbeat, { method: 'POST', signal: probe.signal });
    if (reply.status !== 204) return;
  } catch {
    return;
  } finally {
    clearTimeout(timeout);
  }

  connected = true;
  const beat = () => fetch(heartbeat, { method: 'POST' }).catch(() => {});
  let timer = setInterval(beat, 4000);
  window.addEventListener('pagehide', () => {
    clearInterval(timer);
    try {
      if (navigator.sendBeacon(bye, localStorage.getItem(key))) return;
    } catch {
      // 浏览器禁止读取存档时也要通知服务退出。
    }
    navigator.sendBeacon(bye);
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    beat();
    timer = setInterval(beat, 4000);
  });

  function savedTime(text) {
    try {
      return Date.parse(parse(text).updatedAt);
    } catch {
      return -Infinity;
    }
  }

  try {
    const reply = await fetch('/api/local-save', { cache: 'no-store' });
    if (!reply.ok) return;
    const disk = await reply.text();
    const browser = localStorage.getItem(key);
    const diskTime = savedTime(disk);
    const browserTime = savedTime(browser);
    if (diskTime > browserTime) localStorage.setItem(key, disk);
    if (browserTime > diskTime) pushLocalSave(browser);
  } catch {
    // 本地服务或磁盘暂时不可用时，网页继续使用浏览器存档。
  }
}
