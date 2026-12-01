import { loadSave } from '../store.js';
import { renderExam } from '../exam.js';
import { action, element } from '../visual.js';

export function renderDecksPage(container, { decks, words, data, speak, update, restoreWord,
  refresh, deckOf, loadDecks, signal }) {
  const { settings } = data;
  let category = '全部';
  function draw(query = '', expanded = false) {
    const title = element('div', '', 'page-title');
    title.append(element('h1', '词书'));
    container.replaceChildren(title);
    const { records } = loadSave();
    const current = words;
    const deck = decks.find(d => d.id === settings.currentDeckId);
    function progressFor(book) {
      const mastered = Object.values(records).filter(r => deckOf(r.wordId) === book.id &&
        (r.slashed || r.stage >= 6)).length;
      const progress = element('progress');
      progress.max = book.wordCount;
      progress.value = mastered;
      progress.setAttribute('aria-label', '词书掌握进度');
      return [element('small', `已掌握 ${mastered} / ${book.wordCount} 词`), progress];
    }
    const tools = element('section', '', 'card deck');
    tools.append(element('small', '当前词书'), element('h2', deck.title), ...progressFor(deck));
    const lessons = [...new Set(current.map(word => word.lesson))].sort((a, b) => a - b);
    const label = element('label', '学习范围 ');
    const select = element('select');
    select.name = 'currentLesson';
    select.add(new Option('全部课次按序学', 0));
    for (const n of lessons) select.add(new Option(`只学第 ${n} 课`, n));
    select.value = settings.currentLesson;
    select.onchange = () => {
      update('currentLesson', Number(select.value));
      settings.currentLesson = Number(select.value);
    };
    label.append(select);
    tools.append(label);
    const exams = element('div', '', 'exam-actions');
    function start(title, pool, count, estimate = false, allWords = words) {
      renderExam(container, { title, pool, count, allWords, settings, speak, back: refresh, estimate,
        wrongPractice: title === '错题本专练', signal });
    }
    async function widerExam(estimate) {
      const ids = estimate ? decks.map(d => d.id) : Object.keys(records).filter(id => records[id].wrongCount);
      try {
        const books = await loadDecks(estimate ? ids : ids.map(deckOf).filter(Boolean));
        if (!exams.isConnected) return;
        const pool = estimate ? books : books.filter(w => records[w.id]?.wrongCount);
        const count = estimate ? Math.min(20, pool.length) : pool.length;
        start(estimate ? '词汇量自测' : '错题本专练', pool, count, estimate, books);
      } catch {
        exams.append(element('p', '词书读取失败，请再试一次。'));
      }
    }
    exams.append(action('阶段 / 本课抽测（10 题）', () => {
      const pool = current.filter(w => !settings.currentLesson || w.lesson === settings.currentLesson);
      start('本课抽测', pool, 10);
    }));
    const wrong = Object.values(records).filter(r => r.wrongCount > 0).length;
    exams.append(action(`错题本专练（${wrong} 词）`, () => widerExam(false)), action('词汇量自测', () => widerExam(true)));
    tools.append(exams);
    const switcher = element('section', '', 'card deck');
    const filters = element('div', '', 'exam-actions');
    const books = element('div');
    switcher.append(element('h2', '切换词书'), filters, books);
    function filterBooks(selected) {
      category = selected;
      books.replaceChildren();
      for (const button of filters.children) {
        button.setAttribute('aria-pressed', button.textContent === category);
      }
      for (const book of decks.filter(d => category === '全部' || category === d.category)) {
        const row = element('div', '', 'word-row book-row');
        const select = action(book === deck ? '当前词书' : '设为当前词书', () => {
          update('currentDeckId', book.id);
          refresh();
        });
        select.disabled = book === deck;
        row.append(element('b', book.title), ...progressFor(book), select);
        books.append(row);
      }
    }
    for (const name of new Set(['全部', ...decks.map(d => d.category)])) {
      filters.append(action(name, () => filterBooks(name)));
    }
    filterBooks(category);
    const list = element('details', '', 'card notes');
    list.append(element('summary', '按课查看当前词书'));
    const search = element('input');
    search.type = 'search';
    search.placeholder = '搜索汉字、假名或中文';
    search.value = query;
    search.setAttribute('aria-label', search.placeholder);
    const results = element('div');
    list.append(search, results);
    function filter() {
      const term = search.value.trim();
      const matches = current.filter(w => [w.kanji, w.kana, w.meaningCn].some(text => text.includes(term)));
      results.replaceChildren();
      if (!matches.length) results.append(element('p', '没有匹配的词。'));
      if (matches.length > 120) results.append(element('p', `显示前 120 词，还有 ${matches.length - 120} 词。`));
      let lesson;
      for (const word of matches.slice(0, 120)) {
        if (word.lesson !== lesson) results.append(element('h2', `第 ${word.lesson} 课`));
        lesson = word.lesson;
        const record = records[word.id];
        let state = '未学';
        if (record) state = record.stage >= 6 ? '已掌握' : '学习中';
        if (record?.slashed) state = '已斩';
        const row = element('div', '', 'word-row');
        const play = () => speak(word.kana, { audioUrl: word.audioUrl, rate: settings.speechRate });
        const voice = action('🔊', play);
        voice.setAttribute('aria-label', '朗读' + word.kanji);
        row.append(element('b', word.kanji), element('span', word.kana), element('span', word.meaningCn));
        row.append(element('small', (record ? '● ' : '○ ') + state), voice);
        if (record?.slashed) row.append(action('恢复复习', () => {
          records[word.id] = restoreWord(word.id);
          draw(search.value, true);
        }));
        results.append(row);
      }
    }
    list.ontoggle = () => {
      if (list.open) filter();
    };
    search.oninput = filter;
    list.open = expanded;
    container.append(tools, switcher, list);
  }
  draw();
}
