import { element, showChoices, writtenWord } from '../visual.js';

export default {
  id: 'cn-to-jp',
  name: '看汉选日',
  defaultOn: true,
  canAsk: () => true,
  render(container, { word, choices, settings, onAnswer }) {
    container.append(element('h2', word.meaningCn), element('p', word.pos + ' ' + word.emoji));
    const label = choice => writtenWord(choice, settings.furiganaMode, true);
    showChoices(container, word, choices, label, onAnswer);
  }
};
