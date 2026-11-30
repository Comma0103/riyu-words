import { pickChoices, shuffle } from './quiz.js';
import { getActiveQuestions } from './questions/index.js';
import { action, element } from './visual.js';

export function renderExam(container, { title, pool, count, allWords, settings, speak, back, estimate }) {
  container.replaceChildren(element('h1', title));
  const card = element('article', '', 'card');
  const leave = action('返回词书', back);
  container.append(card, leave);
  if (!pool.length) {
    card.append(element('p', '当前范围没有可练习的词。'));
    return;
  }
  const words = [];
  while (words.length < count) words.push(...shuffle(pool).slice(0, count - words.length));
  let index = 0;
  let score = 0;
  function draw() {
    card.replaceChildren();
    if (index === words.length) {
      const rate = Math.round(100 * score / words.length);
      card.append(element('h2', '测验完成'), element('p', `答对 ${score} / ${words.length} 题`));
      if (estimate) card.append(element('p', `按本次抽样估算，掌握率为 ${rate}%。`));
      return;
    }
    const word = words[index];
    const [question] = shuffle(getActiveQuestions(word, settings));
    card.append(element('p', `第 ${index + 1} / ${words.length} 题 · ${question.name}`));
    question.render(card, {
      word, settings, speak, choices: pickChoices(word, allWords),
      onAnswer(correct) {
        score += Number(correct);
        index++;
        card.replaceChildren(element('h2', correct ? '答对了' : '再记一下'));
        card.append(element('p', `${word.kanji}（${word.kana}） · ${word.meaningCn}`));
        const next = action(index === words.length ? '查看结果' : '下一题', draw, 'primary');
        card.append(next);
        next.focus();
      }
    });
  }
  draw();
}
