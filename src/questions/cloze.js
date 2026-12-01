import { element, sentence, showChoices } from '../visual.js';

function findLine(word) {
  return word.examples.find(({ jp }) => jp.includes(word.kanji) || jp.includes(word.kana));
}

export default {
  id: 'cloze',
  name: '例句选词填空',
  defaultOn: true,
  canAsk: word => Boolean(findLine(word)),
  render(container, { word, choices, settings, onAnswer }) {
    const example = findLine(word);
    const prompt = element('h2');
    prompt.append(sentence(example, word, settings.furiganaMode, { answering: true, blank: true }));
    container.append(prompt, element('p', example.cn));
    showChoices(container, word, choices, choice => choice.kanji, onAnswer);
  }
};
