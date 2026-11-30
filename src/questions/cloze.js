import { element, showChoices } from '../visual.js';

function findLine(word) {
  return word.examples.find(({ jp }) => jp.includes(word.kanji) || jp.includes(word.kana));
}

export default {
  id: 'cloze',
  name: '例句选词填空',
  defaultOn: true,
  canAsk: word => Boolean(findLine(word)),
  render(container, { word, choices, onAnswer }) {
    const example = findLine(word);
    const blank = '［　？　］';
    const line = example.jp.replaceAll(word.kanji, blank).replaceAll(word.kana, blank);
    const prompt = element('h2', line);
    prompt.lang = 'ja';
    container.append(prompt, element('p', example.cn));
    showChoices(container, word, choices, choice => choice.kanji, onAnswer);
  }
};
