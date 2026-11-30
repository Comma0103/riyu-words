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
    const meta = [word.pos, { auto: '自动词', trans: '他动词' }[word.transitivity], '声调 ' + word.pitch];
    const example = word.examples.find(e => e.jp.includes(word.kanji) || e.jp.includes(word.kana));
    container.append(title, element('small', meta.filter(Boolean).join(' · ')),
      highlight((example || word.examples[0]).jp, word));
    const grid = element('div', '', 'answers picture-choices');
    choices.forEach((choice, i) => {
      const button = action('', () => onAnswer(choice.id === word.id), 'option');
      const pos = choice.pos + ({ auto: '·自', trans: '·他' }[choice.transitivity] || '');
      const caption = element('span', '', 'choice-caption');
      caption.append(element('em', pos, 'choice-pos'), choice.meaningCn);
      button.append(choiceThumbnail(choice, settings), element('small', String(i + 1)), caption);
      grid.append(button);
    });
    container.append(grid);
    play();
  }
};
