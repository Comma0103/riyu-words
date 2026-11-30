import { action, choiceThumbnail, element, highlight, writtenWord } from '../visual.js';

export default {
  id: 'jp-to-cn',
  name: '看日选汉',
  defaultOn: true,
  canAsk: () => true,
  render(container, { word, choices, settings, speak, onAnswer }) {
    const title = element('h2', '', 'word');
    title.lang = 'ja';
    title.append(writtenWord(word, settings.furiganaMode, true));
    const play = () => speak(word.kana, { audioUrl: word.audioUrl, rate: settings.speechRate });
    const voice = action('🔊', play);
    voice.setAttribute('aria-label', '朗读单词');
    title.append(voice);
    const example = word.examples.find(e => e.jp.includes(word.kanji) || e.jp.includes(word.kana));
    container.append(title, highlight((example || word.examples[0]).jp, word));
    const grid = element('div', '', 'answers picture-choices');
    choices.forEach((choice, i) => {
      const button = action('', () => onAnswer(choice.id === word.id), 'option');
      button.append(choiceThumbnail(choice, settings), element('small', String(i + 1)));
      button.append(element('span', choice.meaningCn, 'choice-caption'));
      grid.append(button);
    });
    container.append(grid);
    play();
  }
};
