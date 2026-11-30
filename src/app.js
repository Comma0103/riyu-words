import { speak } from './audio.js';
import { loadSave, saveSave } from './store.js';
import { renderKanaPage } from './pages/kana.js';
import { renderStudyPage } from './pages/study.js';
import { renderSettingsPage } from './pages/settings.js';

const main = document.querySelector('#app-main');
const nav = document.querySelector('nav');
let currentPage;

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

function saveRecord(word, slashed, wrongCount) {
  const data = loadSave();
  if (data.records[word.id] && !slashed) return;
  const now = new Date();
  const date = new Intl.DateTimeFormat('sv-SE');
  const lastDate = date.format(now);
  now.setDate(now.getDate() + 1);
  const nextDate = date.format(now);
  const stage = slashed ? 6 : 1;
  data.records[word.id] = { wordId: word.id, stage, slashed, lastDate, nextDate, wrongCount };
  if (!data.studyDays.includes(lastDate)) data.studyDays.push(lastDate);
  saveSave(data);
}

async function showPage(button) {
  currentPage?.abort();
  currentPage = new AbortController();
  const { signal } = currentPage;
  nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
  button.setAttribute('aria-current', 'page');
  const page = document.createElement('section');
  main.replaceChildren(page);
  const name = button.dataset.page;
  if (name === 'decks' || name === 'grammar') {
    page.className = 'card placeholder';
    page.textContent = `阶段 ${name === 'decks' ? 3 : 4} 完成后可用`;
    return;
  }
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
      renderSettingsPage(page, { decks, settings: data.settings, update });
      return;
    }
    const deck = decks.find(item => item.id === data.settings.currentDeckId);
    if (!deck) throw new Error('未找到当前词书。');
    const words = await readFile(deck.file);
    if (!signal.aborted) renderStudyPage(page, { deck, words, data, speak, saveRecord, signal });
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

showPage(nav.querySelector('[data-page="study"]'));
