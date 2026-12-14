import { prefetchWordAudio, spokenWord } from './audio.js';
import { createHistoryNav } from './historyNav.js';
import { pickChoices, shuffle } from './quiz.js';
import { getActiveQuestions } from './questions/index.js';
import { loadSave, saveSave } from './store.js';
import { action, element, exampleLine } from './visual.js';

export function clearWrongAnswer(id) {
  const data = loadSave();
  const record = data.records[id];
  if (record?.wrongCount) {
    record.wrongCount = 0;
    saveSave(data);
  }
}

export function renderExam(container, {
  title, pool, count, allWords, settings, speak, back, estimate, wrongPractice, signal
}) {
  container.replaceChildren(element('h1', title));
  const card = element('article', '', 'card exam-card');
  const keys = new AbortController();
  const lifetime = AbortSignal.any([keys.signal, signal].filter(Boolean));
  const leave = action('返回词书', () => {
    keys.abort();
    back();
  });
  container.append(card, leave);
  if (!pool.length) {
    card.append(element('p', '当前范围没有可练习的词。'));
    return;
  }

  const words = [];
  while (words.length < count) words.push(...shuffle(pool).slice(0, count - words.length));
  let index = 0;
  let score = 0;
  let liveChildren;
  const historyNav = createHistoryNav({
    signal: lifetime,
    getLabel: ({ word, correct }, i) => (i + 1) + ' · ' + word.kanji + (correct ? ' · 答对了' : ' · 答错了'),
    onChange(item, i, total) {
      if (!item) {
        card.replaceChildren(...liveChildren);
        liveChildren = null;
        return;
      }
      liveChildren ??= [...card.children];
      const status = item.correct ? '答对了' : '答错了';
      showAnswer(item.word, element('span', `回看第 ${i + 1} / ${total} 题 · ${item.questionName} · ${status}`));
    }
  });

  function read(word) {
    return speak(spokenWord(word), { word, audioUrl: word.audioUrl, rate: settings.speechRate });
  }

  function showAnswer(word, heading) {
    const line = element('p', `${word.kanji}（${word.kana}） · ${word.meaningCn}`);
    const voice = action('🔊', () => read(word));
    voice.setAttribute('aria-label', '朗读单词');
    line.append(' ', voice);
    const play = (text, audioUrl) => speak(text, { audioUrl, rate: settings.speechRate });
    const example = exampleLine(word.examples[0], word, settings.furiganaMode, play);
    card.replaceChildren(historyNav.bar(heading), line, example);
  }

  window.addEventListener('keydown', event => {
    if (event.repeat || event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const navigation = event.target.closest?.('nav, summary') || event.target === leave;
    if (navigation && ['Enter', ' '].includes(event.key)) return;
    if (historyNav.handleKey(event)) return;

    const word = historyNav.current?.word ?? words[index];
    if (event.key === ' ' && word) {
      event.preventDefault();
      read(word);
      return;
    }
    if (historyNav.current || !word) return;
    let button;
    if (/^[1-4]$/.test(event.key)) button = card.querySelectorAll('.answers button')[Number(event.key) - 1];
    if (event.key === 'Enter') button = card.querySelector('.next');
    if (button) {
      event.preventDefault();
      button.click();
    }
  }, { signal: lifetime });

  function draw() {
    if (index === words.length) {
      historyNav.setLiveLabel('返回测验结果');
      const rate = Math.round(100 * score / words.length);
      const bar = historyNav.bar(element('h2', '测验完成'));
      card.replaceChildren(bar, element('p', `答对 ${score} / ${words.length} 题`));
      if (estimate) card.append(element('p', `按本次抽样估算，掌握率为 ${rate}%。`));
      return;
    }

    prefetchWordAudio(words.slice(index, index + 4));
    const word = words[index];
    const [question] = shuffle(getActiveQuestions(word, settings));
    const label = `第 ${index + 1} / ${words.length} 题 · ${question.name}`;
    card.replaceChildren(historyNav.bar(element('span', label)));
    let answered = false;
    question.render(card, {
      word,
      settings,
      speak,
      choices: pickChoices(word, allWords),
      onAnswer(correct) {
        if (historyNav.current || answered || lifetime.aborted) return;
        if (wrongPractice && correct) clearWrongAnswer(word.id);
        answered = true;
        score += Number(correct);
        showAnswer(word, element('h2', correct ? '答对了' : '再记一下'));

        const label = index + 1 === words.length ? '查看结果' : '下一题';
        const next = action(label, () => {
          if (historyNav.current || !next.isConnected || lifetime.aborted) return;
          historyNav.push({ word, questionName: question.name, correct });
          index++;
          draw();
        }, 'primary next');
        card.append(next);
        next.focus();
      }
    });
  }
  draw();
}
