import { connectAutoSync } from './autoSync.js';
import { renderDictPage } from './pages/dict.js';
import { applyDrillAnswer } from './drill.js';
import { applySetAnswer } from './sets.js';
import { renderDrillPage } from './pages/drill.js';
import { action } from './visual.js';
import { speak } from './audio.js';
import { loadSave, parseImportJson, saveKey, saveSave, writeSave } from './store.js';
import { connectLocalSave } from './localClient.js';
import { createEquivalents } from './equivalents.js';
import { restoreReview } from './dictionary.js';
import { localDate, sameLessonScope } from './scheduler.js';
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
  if (!files.has(path)) {
    const request = fetchJson(path).catch(error => {
      files.delete(path);
      throw error;
    });
    files.set(path, request);
  }
  return files.get(path);
}

let wordGroups;

async function loadEquivalents() {
  if (!wordGroups) wordGroups = createEquivalents(await readFile('data/equivalents.json'));
  return wordGroups;
}

function update(name, value) {
  const data = loadSave();
  if (name === 'gistToken' || name === 'gistId') {
    data.settings[name] = value;
    writeSave(data);
    return;
  }

  const deckChanged = name === 'currentDeckId' && value !== data.settings.currentDeckId;
  const lessonChanged = name === 'currentLesson' && !sameLessonScope(value, data.settings.currentLesson);
  const limitChanged = ['dailyNewLimit', 'dailyReviewCap'].includes(name) && value !== data.settings[name];
  if (deckChanged || lessonChanged || limitChanged) data.session = null;
  if (deckChanged) data.settings.currentLesson = 0;
  data.settings[name] = value;
  saveSave(data);
}

function saveStep(data, session, record, day, equivalents) {
  const latest = loadSave();
  const id = record?.wordId;
  const dayChanged = localDate(new Date()) !== day;
  const deckChanged = data.settings.currentDeckId !== latest.settings.currentDeckId;
  const lessonChanged = !sameLessonScope(data.settings.currentLesson, latest.settings.currentLesson);
  if (dayChanged || deckChanged || lessonChanged) {
    refresh();
    return false;
  }

  const recordChanged = id && equivalents.groupOf(id).some(other =>
    JSON.stringify(latest.records[other]) !== JSON.stringify(data.records[other]));
  const sessionChanged = JSON.stringify(latest.session) !== JSON.stringify(data.session);
  if (recordChanged || sessionChanged) {
    refresh();
    return false;
  }

  latest.session = session;
  if (record) {
    latest.records[record.wordId] = record;
    if (!latest.studyDays.includes(day)) latest.studyDays.push(day);
  }

  // 断网启动时自动排出的第一组不应把旧设备变成最近学习的设备。
  const emptyPlan = session && session.done.new + session.done.review === 0 && session.revealed === null;
  const opening = data.session?.day !== day || !data.session?.queue.length;
  if (emptyPlan && !record && opening) writeSave(latest);
  else saveSave(latest);
  Object.assign(data, latest);
  return true;
}

function saveDrill(question, isCorrect) {
  const latest = loadSave();
  const day = localDate(new Date());
  latest.drill = applyDrillAnswer(latest.drill, question, isCorrect, day);
  if (!latest.studyDays.includes(day)) latest.studyDays.push(day);
  saveSave(latest);
  return latest.drill;
}

function saveSet(item, isCorrect) {
  const latest = loadSave();
  const day = localDate(new Date());
  latest.sets = applySetAnswer(latest.sets, item, isCorrect, day);
  if (!latest.studyDays.includes(day)) latest.studyDays.push(day);
  saveSave(latest);
  return latest.sets;
}

function restoreWord(id, equivalents) {
  const data = loadSave();
  const record = restoreReview(data.records, id, localDate(new Date()), equivalents);
  saveSave(data);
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
    const loadWords = async () => (await Promise.all([
      readFile('data/decks/biaori-1.json'), readFile('data/decks/jlpt-n5.json')
    ])).flat();
    renderKanaPage(page, { settings, speak, loadWords, signal });
    return;
  }

  try {
    if (name === 'drill') {
      const books = await readFile('data/drills/manifest.json');
      if (signal.aborted) return;
      await renderDrillPage(page, {
        books,
        loadDrill: book => readFile(book.file),
        loadSets: () => readFile('data/sets.json'),
        loadKana: () => readFile('data/kana.json'),
        data: loadSave(),
        saveDrill,
        saveSet,
        speak,
        signal
      });
      return;
    }

    const data = loadSave();
    const decks = await readFile('data/manifest.json');
    if (signal.aborted) return;

    if (name === 'settings') {
      const { settings, studyDays } = data;
      renderSettingsPage(page, { decks, settings, studyDays, update, refresh, syncNow, signal });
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

      renderGrammarPage(page, {
        grammar,
        loadPairs,
        loadSandbox,
        loadDeck,
        decks,
        settings: data.settings,
        speak
      });
      return;
    }

    const [words, equivalents] = await Promise.all([loadDeck(deck.id), loadEquivalents()]);
    if (signal.aborted) return;

    if (name === 'decks') {
      renderDecksPage(page, {
        decks,
        words,
        equivalents,
        data,
        speak,
        update,
        restoreWord,
        refresh,
        deckOf,
        loadDecks,
        signal
      });
      return;
    }

    const grammar = await readFile('data/grammar.json');
    if (signal.aborted) return;

    if (name === 'dict') {
      const loadAll = () => loadDecks(decks.map(d => d.id));
      renderDictPage(page, { decks, grammar, loadAll, speak, restoreWord, deckOf, equivalents, signal });
      return;
    }

    const today = pageDate;
    const persist = (session, record) => saveStep(data, session, record, today, equivalents);
    renderStudyPage(page, {
      deck,
      decks,
      update,
      refresh,
      words,
      equivalents,
      grammar,
      data,
      speak,
      persist,
      signal,
      today,
      deckOf,
      loadDeck
    });
  } catch {
    page.className = 'card placeholder';
    page.textContent = name === 'drill' ? '题库或本地存档读取失败，请重试。' : '词书或本地存档读取失败，请检查设置后重试。';
    if (name === 'drill') page.append(action('重试', () => refresh()));
  }
}

function updatePage(data) {
  const page = main.firstElementChild;
  const name = nav.querySelector('[aria-current]')?.dataset.page;
  if (!page || name === 'kana') return;
  if (!page.hasChildNodes()) return refresh();

  if (name === 'drill' && page.querySelector('.drill-card')) return;
  if (name === 'settings' || name === 'dict' || name === 'drill') {
    page.dispatchEvent(new CustomEvent('study-update', { detail: data }));
    return;
  }

  if (name === 'decks' && page.querySelector('.exam-card')) return;
  if (page.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) {
    document.activeElement.addEventListener('blur', () => {
      setTimeout(() => { if (page.isConnected) refresh(); }, 0);
    }, { once: true });
  } else refresh();
}

await connectLocalSave(saveKey, parseImportJson);
const syncNow = connectAutoSync(document.querySelector('#cloud-status'), updatePage, loadEquivalents);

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
  if (event.key === saveKey) {
    const data = loadSave();
    if (!data.settings.gistToken) document.querySelector('#cloud-status').hidden = true;
    updatePage(data);
  }
});

window.addEventListener('focus', () => {
  if (pageDate && pageDate !== localDate(new Date())) refresh();
});

async function waitForSync() {
  try {
    if (!syncNow.initial || !loadSave().settings.gistToken) return;
  } catch {
    return;
  }

  main.textContent = '正在同步云端进度…';
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(resolve, 2500); });
  await Promise.race([syncNow.initial, timeout]);
  clearTimeout(timer);
}

scheduleNotification();
await waitForSync();
if (!currentPage) showPage(nav.querySelector('[data-page="study"]'));
