import { speak } from './audio.js';
import { loadSave, parseImportJson, saveKey, saveSave } from './store.js';
import { connectLocalSave } from './localClient.js';
import { localDate, shiftDate } from './scheduler.js';
import { scheduleNotification } from './sync.js';
import { renderKanaPage } from './pages/kana.js';
import { renderStudyPage } from './pages/study.js';
import { renderSettingsPage } from './pages/settings.js';
import { renderDecksPage } from './pages/decks.js';
import { renderGrammarPage } from './pages/grammar.js';

const main = document.querySelector('#app-main');
const nav = document.querySelector('nav');
let currentPage;
let pageDate;

async function fetchJson(path) {
  const response = await fetch(new URL('../' + path, import.meta.url));
  if (!response.ok) throw new Error('词书读取失败。');
  return response.json();
}

const files = new Map();
function readFile(path) {
  if (!files.has(path)) files.set(path, fetchJson(path).catch(error => {
    files.delete(path);
    throw error;
  }));
  return files.get(path);
}

function update(name, value) {
  const data = loadSave();
  if (['currentDeckId', 'currentLesson'].includes(name) && value !== data.settings[name]) data.session = null;
  if (name === 'currentDeckId' && value !== data.settings.currentDeckId) data.settings.currentLesson = 0;
  data.settings[name] = value;
  saveSave(data);
}

function saveStep(data, session, record, day) {
  const latest = loadSave();
  if (localDate(new Date()) !== day || data.settings.currentDeckId !== latest.settings.currentDeckId ||
      data.settings.currentLesson !== latest.settings.currentLesson ||
      JSON.stringify(latest.session) !== JSON.stringify(data.session)) {
    refresh();
    return false;
  }
  latest.session = session;
  if (record) {
    latest.records[record.wordId] = record;
    if (!latest.studyDays.includes(day)) latest.studyDays.push(day);
  }
  saveSave(latest);
  Object.assign(data, latest);
  return true;
}

function restoreWord(id) {
  const data = loadSave();
  const record = data.records[id];
  if (record?.slashed) {
    record.slashed = false;
    record.stage = 1;
    record.nextDate = shiftDate(localDate(new Date()), 1);
    saveSave(data);
  }
  return record;
}

async function refresh(message = '') {
  await showPage(nav.querySelector('[aria-current]'));
  const status = main.querySelector('[role="status"]');
  if (message && status) status.textContent = message;
}

async function showPage(button) {
  currentPage?.abort();
  currentPage = new AbortController();
  const { signal } = currentPage;
  pageDate = localDate(new Date());
  nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
  button.setAttribute('aria-current', 'page');
  const page = document.createElement('section');
  main.replaceChildren(page);
  const name = button.dataset.page;
  if (name === 'kana') {
    let settings = { speechRate: 1 };
    try {
      settings = loadSave().settings;
    } catch {
      console.warn('本地存档读取失败，本次使用默认语速。');
    }
    renderKanaPage(page, { settings, speak });
    return;
  }
  try {
    const data = loadSave();
    const decks = await readFile('data/manifest.json');
    if (signal.aborted) return;
    if (name === 'settings') {
      const { settings, studyDays } = data;
      renderSettingsPage(page, { decks, settings, studyDays, update, refresh });
      return;
    }
    const deck = decks.find(item => item.id === data.settings.currentDeckId);
    const loadDeck = id => readFile(decks.find(item => item.id === id).file);
    const owners = new Map(decks.map(d => [d.id.replaceAll('-', ''), d.id]));
    const deckOf = id => owners.get(id.split('_')[0]);
    const loadDecks = async ids => (await Promise.all([...new Set(ids)].map(loadDeck))).flat();
    if (name === 'grammar') {
      const grammar = await readFile('data/grammar.json');
      const loadPairs = () => loadDecks(grammar.pairs.flat().map(deckOf));
      if (signal.aborted) return;
      const loadSandbox = async () => {
        await loadDeck(deck.id);
        return loadDecks(decks.filter(d => files.has(d.file)).map(d => d.id));
      };
      renderGrammarPage(page, { grammar, loadPairs, loadSandbox, loadDeck, decks,
        settings: data.settings, speak });
      return;
    }
    const words = await loadDeck(deck.id);
    if (signal.aborted) return;
    if (name === 'decks') {
      renderDecksPage(page, { decks, words, data, speak, update, restoreWord, refresh, deckOf, loadDecks,
        signal });
      return;
    }
    const grammar = await readFile('data/grammar.json');
    const today = pageDate;
    const persist = (session, record) => saveStep(data, session, record, today);
    if (!signal.aborted) renderStudyPage(page, { deck, words, grammar, data, speak, persist,
      signal, today, deckOf, loadDeck });
  } catch {
    page.className = 'card placeholder';
    page.textContent = '词书或本地存档读取失败，请检查设置后重试。';
  }
}

await connectLocalSave(saveKey, parseImportJson);

nav.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button && !button.hasAttribute('aria-current')) showPage(button);
});

main.addEventListener('change', event => {
  if (!event.target.closest('.rate') || event.target.name !== 'speechRate') return;
  try {
    update('speechRate', Number(event.target.value));
  } catch {
    console.warn('本次语速已切换，但未能保存。');
  }
});

window.addEventListener('storage', event => {
  if (event.key === saveKey) refresh();
});
window.addEventListener('focus', () => {
  if (pageDate !== localDate(new Date())) refresh();
});
scheduleNotification();
showPage(nav.querySelector('[data-page="study"]'));
