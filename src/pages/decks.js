import { renderExam } from '../exam.js';
import { action, element } from '../visual.js';

export function renderDecksPage(container, { decks, words, data, speak, update, restoreWord }) {
  const { settings, records } = data;
  function draw() {
    const title = element('div', '', 'page-title');
    title.append(element('h1', '词书'));
    container.replaceChildren(title);
    for (const deck of decks) {
      const entries = words.filter(word => word.deckId === deck.id);
      const learned = entries.map(word => records[word.id]);
      const mastered = learned.filter(record => record?.slashed || record?.stage >= 6).length;
      const card = element('article', '', 'card deck');
      const current = settings.currentDeckId === deck.id;
      const select = action(current ? '当前词书' : '设为当前词书', () => {
        update('currentDeckId', deck.id);
        settings.currentDeckId = deck.id;
        settings.currentLesson = 0;
        draw();
      });
      select.disabled = current;
      const header = element('div', '', 'controls');
      header.append(element('h2', deck.title), select);
      const progress = element('progress');
      progress.max = entries.length;
      progress.value = mastered;
      progress.setAttribute('aria-label', '词书掌握进度');
      const summary = element('small', `${deck.category} · 已掌握 ${mastered} / ${entries.length} 词`);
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
    function start(title, pool, count, estimate = false) {
      renderExam(container, { title, pool, count, allWords: words, settings, speak, back: draw, estimate });
    }
    exams.append(action('阶段 / 本课抽测（10 题）', () => {
      const pool = current.filter(w => !settings.currentLesson || w.lesson === settings.currentLesson);
      start('本课抽测', pool, 10);
    }), action('错题本专练', () => {
      const pool = words.filter(w => records[w.id]?.wrongCount > 0);
      start('错题本专练', pool, pool.length);
    }), action('词汇量 / 掌握度估算自测', () => start('词汇量自测', words, Math.min(20, words.length), true)));
    tools.append(exams);
    const list = element('details', '', 'card notes');
    list.append(element('summary', '按课查看当前词书'));
    for (const n of lessons) {
      list.append(element('h2', `第 ${n} 课`));
      for (const word of current.filter(w => w.lesson === n)) {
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
          draw();
          container.querySelector('details').open = true;
        }));
        list.append(row);
      }
    }
    container.append(tools, list);
  }
  draw();
}
