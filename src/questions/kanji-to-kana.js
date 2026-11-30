import { element, showChoices } from '../visual.js';

export default {
  id: 'kanji-to-kana',
  name: '看汉字选假名读音',
  defaultOn: true,
  canAsk: word => word.kanji !== word.kana && /\p{Script=Han}/u.test(word.kanji),
  render(container, { word, choices, onAnswer }) {
    const title = element('h2', word.kanji, 'word');
    title.lang = 'ja';
    container.append(title);
    const labels = new Set(choices.map(w => w.kana));
    const similar = [
      word.kana.replace(/[うー]/, ''), word.kana.replace('っ', ''),
      word.kana.replace(/か|き|く|け|こ|た|ち|て|と/, ch => String.fromCharCode(ch.charCodeAt(0) + 1)),
      word.kana.replace(/(.)([かきくけこさしすせそたちつてとぱぴぷぺぽ])/, '$1っ$2')
    ].filter(Boolean);
    const shown = choices.map(choice => {
      if (choice.lesson === word.lesson) return choice;
      const kana = similar.find(text => !labels.has(text) && text !== word.kana) || choice.kana;
      labels.add(kana);
      return { ...choice, kana };
    });
    showChoices(container, word, shown, choice => choice.kana, onAnswer);
  }
};
