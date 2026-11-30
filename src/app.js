import { speak } from './audio.js';
import { loadSave, saveSave } from './store.js';
import { applyReviewResult, localDate, shiftDate } from './scheduler.js';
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

async function readFile(path) {
  const response = await fetch(new URL('../' + path, import.meta.url));
  if (!response.ok) throw new Error('词书读取失败。');
  return response.json();
}

function update(name, value) {
  const data = loadSave();
  if (name === 'currentDeckId' && value !== data.settings.currentDeckId) data.settings.currentLesson = 0;
  data.settings[name] = value;
  saveSave(data);
}

function saveRecord(word, { kind, correct, slashed, mistakes }, today) {
  if (localDate(new Date()) !== today) {
    refresh();
    return false;
  }
  const data = loadSave();
  const previous = data.records[word.id];
  const record = applyReviewResult(previous, word.id, correct, today, kind);
  if (!previous) record.wrongCount += mistakes;
  if (slashed) {
    record.slashed = true;
    record.stage = 6;
    record.nextDate = shiftDate(today, 30);
  }
  data.records[word.id] = record;
  if (!data.studyDays.includes(today)) data.studyDays.push(today);
  saveSave(data);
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
    const entries = await Promise.all(decks.map(deck => readFile(deck.file)));
    if (signal.aborted) return;
    const words = entries.flat();
    if (name === 'decks') {
      renderDecksPage(page, { decks, words, data, speak, update, restoreWord });
      return;
    }
    const grammar = await readFile('data/grammar.json');
    if (signal.aborted) return;
    if (name === 'grammar') {
      renderGrammarPage(page, { grammar, words, settings: data.settings, speak });
    } else {
      const deck = decks.find(item => item.id === data.settings.currentDeckId);
      renderStudyPage(page, { deck, words, grammar, data, speak, saveRecord, signal, today: pageDate });
    }
  } catch {
    page.className = 'card placeholder';
    page.textContent = '词书或本地存档读取失败，请检查设置后重试。';
  }
}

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
  if (event.key === 'jp_study_save_v1') refresh();
});
window.addEventListener('focus', () => {
  if (pageDate !== localDate(new Date())) refresh();
});
scheduleNotification();
showPage(nav.querySelector('[data-page="study"]'));
