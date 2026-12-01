import { renderExam } from '../exam.js';
import { action, element } from '../visual.js';

export function renderDecksPage(container, { decks, words, data, speak, update, restoreWord,
  refresh, deckOf, loadDecks, signal }) {
  const { settings, records } = data;
  function draw(query = '', expanded = false) {
    const title = element('div', '', 'page-title');
    title.append(element('h1', '词书'));
    container.replaceChildren(title);
    for (const deck of decks) {
      const learned = Object.values(records).filter(record => deckOf(record.wordId) === deck.id);
      const mastered = learned.filter(record => record?.slashed || record?.stage >= 6).length;
      const card = element('article', '', 'card deck');
      const current = settings.currentDeckId === deck.id;
      const select = action(current ? '当前词书' : '设为当前词书', () => {
        update('currentDeckId', deck.id);
        refresh();
      });
      select.disabled = current;
      const header = element('div', '', 'controls');
      header.append(element('h2', deck.title), select);
      const progress = element('progress');
      progress.max = deck.wordCount;
      progress.value = mastered;
      progress.setAttribute('aria-label', '词书掌握进度');
      const summary = element('small', `${deck.category} · 已掌握 ${mastered} / ${deck.wordCount} 词`);
      card.append(header, summary, progress);
      container.append(card);
    }

    const current = words.filter(word => word.deckId === settings.currentDeckId);
    const lessons = [...new Set(current.map(word => word.lesson))].sort((a, b) => a - b);
    const tools = element('section', '', 'card deck');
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
      renderExam(container, { title, pool, count, allWords, settings, speak, back: () => draw(), estimate,
        signal });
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
    }), action('错题本专练', () => widerExam(false)), action('词汇量 / 掌握度估算自测', () => widerExam(true)));
    tools.append(exams);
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
    container.append(tools, list);
  }
  draw();
}
