import { spokenWord } from './audio.js';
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

export function renderExam(container, { title, pool, count, allWords, settings, speak, back,
  estimate, wrongPractice, signal }) {
  container.replaceChildren(element('h1', title));
  const card = element('article', '', 'card exam-card');
  const keys = new AbortController();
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
  let word;
  window.addEventListener('keydown', event => {
    if (event.repeat || event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const navigation = event.target.closest?.('nav, summary') || event.target === leave;
    if (navigation && ['Enter', ' '].includes(event.key)) return;
    let button;
    if (/^[1-4]$/.test(event.key)) button = card.querySelectorAll('.answers button')[Number(event.key) - 1];
    if (event.key === 'Enter') button = card.querySelector('.next');
    if (button) {
      event.preventDefault();
      button.click();
    } else if (event.key === ' ') {
      event.preventDefault();
      speak(spokenWord(word), { word, audioUrl: word.audioUrl, rate: settings.speechRate });
    }
  }, { signal: AbortSignal.any([keys.signal, signal].filter(Boolean)) });
  function draw() {
    card.replaceChildren();
    if (index === words.length) {
      keys.abort();
      const rate = Math.round(100 * score / words.length);
      card.append(element('h2', '测验完成'), element('p', `答对 ${score} / ${words.length} 题`));
      if (estimate) card.append(element('p', `按本次抽样估算，掌握率为 ${rate}%。`));
      return;
    }
    word = words[index];
    const [question] = shuffle(getActiveQuestions(word, settings));
    card.append(element('p', `第 ${index + 1} / ${words.length} 题 · ${question.name}`));
    question.render(card, {
      word, settings, speak, choices: pickChoices(word, allWords),
      onAnswer(correct) {
        if (wrongPractice && correct) clearWrongAnswer(word.id);
        score += Number(correct);
        index++;
        card.replaceChildren(element('h2', correct ? '答对了' : '再记一下'));
        const wordLine = element('p', `${word.kanji}（${word.kana}） · ${word.meaningCn}`);
        const play = (text, audioUrl) => speak(text, { audioUrl, rate: settings.speechRate });
        const read = () => speak(spokenWord(word), { word, audioUrl: word.audioUrl, rate: settings.speechRate });
        const voice = action('🔊', read);
        voice.setAttribute('aria-label', '朗读单词');
        wordLine.append(' ', voice);
        card.append(wordLine, exampleLine(word.examples[0], word, settings.furiganaMode, play));
        const next = action(index === words.length ? '查看结果' : '下一题', draw, 'primary next');
        card.append(next);
        next.focus();
      }
    });
  }
  draw();
}
