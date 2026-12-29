import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

function serve(req, res, root, files) {
  const path = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (!files.includes(path) || path.endsWith('.local.json')) return res.writeHead(404).end();

  const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json' };
  const mime = types[path.split('.').at(-1)] || 'application/octet-stream';
  res.setHeader('Content-Type', mime);
  res.end(readFileSync(new URL(path, root)));
}

export async function launchChrome({ root, files }) {
  const errors = [];
  const chrome = process.env.CHROME_PATH || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  ].find(path => existsSync(path));
  assert.ok(chrome, '请用 CHROME_PATH 指定 Chrome 的位置。');

  const server = createServer((req, res) => serve(req, res, root, files));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const profile = mkdtempSync(join(tmpdir(), 'riyu-check-'));
  const browser = spawn(chrome, [
    '--headless', '--mute-audio', '--no-first-run', '--disable-background-networking',
    '--user-data-dir=' + profile, '--remote-debugging-pipe', 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const ended = once(browser, 'exit');

  let serial = 0;
  let buffer = '';
  const jobs = new Map();

  browser.stdio[4].setEncoding('utf8').on('data', chunk => {
    const messages = (buffer + chunk).split('\0');
    buffer = messages.pop();
    for (const text of messages) {
      const { id, method, params, result, error } = JSON.parse(text);
      if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.text);
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args);
      if (method === 'Log.entryAdded' && params.entry.level === 'error') errors.push(params.entry.text);
      jobs.get(id)?.(result, error);
      jobs.delete(id);
    }
  });

  function send(method, params = {}, sessionId) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(method)), 10000);
      jobs.set(id, (result, error) => {
        clearTimeout(timer);
        if (error) reject(new Error(error.message));
        else resolve(result);
      });
      browser.stdio[3].write(JSON.stringify({ method, params, sessionId, id }) + '\0');
    });
  }

  async function openTab({ width, height = 850, initScript, urlPath = '/', waitAttempts = 200 }) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const command = (method, params) => send(method, params, sessionId);

    async function run(expression) {
      const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
      return result.result.value;
    }

    async function wait(condition) {
      for (let i = 0; i < waitAttempts; i++) {
        if (await run(condition)) return;
        await delay(30);
      }
      assert.fail(condition + ' ' + await run('document.body.innerText.slice(0, 200)'));
    }

    for (const name of ['Runtime', 'Log', 'Page']) await command(name + '.enable');
    await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

    if (initScript) await command('Page.addScriptToEvaluateOnNewDocument', { source: initScript });
    await command('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + urlPath });

    const closeTab = () => send('Target.closeTarget', { targetId });
    return { run, wait, closeTab };
  }

  async function close() {
    browser.kill();
    await ended;
    server.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }

  return { openTab, close, errors };
}
