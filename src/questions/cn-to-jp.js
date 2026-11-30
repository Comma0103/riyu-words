import { element, showChoices } from '../visual.js';

export default {
  id: 'cn-to-jp',
  name: '看汉选日',
  defaultOn: true,
  canAsk: () => true,
  render(container, { word, choices, onAnswer }) {
    container.append(element('h2', word.meaningCn), element('p', word.pos + ' ' + word.emoji));
    showChoices(container, word, choices, choice => choice.kanji, onAnswer);
  }
};
