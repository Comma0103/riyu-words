import { action, element, highlight, showChoices, writtenWord } from '../visual.js';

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
    container.append(title, highlight(word.examples[0].jp, word));
    const label = choice => [choice.emoji, choice.meaningCn].filter(Boolean).join(' ');
    showChoices(container, word, choices, label, onAnswer);
  }
};
