import { spokenWord } from '../audio.js';
import { action, showChoices } from '../visual.js';

export default {
  id: 'listen',
  name: '听音选义',
  defaultOn: false,
  canAsk: (word, settings) => settings.enableListening,
  render(container, { word, choices, settings, speak, onAnswer }) {
    const play = () => speak(spokenWord(word), { word, audioUrl: word.audioUrl, rate: settings.speechRate });
    container.append(action('🔊 再听一次', play));
    showChoices(container, word, choices, choice => choice.meaningCn, onAnswer);
    play();
  }
};
