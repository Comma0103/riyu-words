import { hiragana } from '../conjugator.js';
import { element } from '../visual.js';

export default {
  id: 'spell',
  name: '假名拼写',
  defaultOn: false,
  canAsk: (word, settings) => settings.enableSpelling,
  render(container, { word, onAnswer }) {
    container.append(element('h2', word.meaningCn));
    if (/\p{Script=Han}/u.test(word.kanji)) container.append(element('p', word.kanji));
    const form = element('form');
    const input = element('input');
    input.required = true;
    input.lang = 'ja';
    input.autocomplete = 'off';
    input.placeholder = '输入假名';
    input.setAttribute('aria-label', input.placeholder);
    form.append(input, element('button', '核对读音', 'primary'));
    form.onsubmit = event => {
      event.preventDefault();
      const reading = text => hiragana(text.normalize('NFKC').trim());
      onAnswer(reading(input.value) === reading(word.kana));
    };
    container.append(form);
    input.focus();
  }
};
