import { fetchAnimeMedia } from './media.js';

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function action(label, handle, className = 'replay') {
  const button = element('button', label, className);
  button.type = 'button';
  button.onclick = handle;
  return button;
}

export function writtenWord(word, mode, answering = false) {
  if (word.kanji === word.kana || (answering && mode === 'quiz-hidden')) return element('span', word.kanji);
  const ruby = element('ruby', word.kanji);
  ruby.append(element('rt', word.kana));
  if (mode === 'hover') {
    ruby.className = 'on-hover';
    ruby.tabIndex = 0;
  }
  return ruby;
}

export function highlight(text, word) {
  const line = element('span');
  const forms = [word.kanji, word.kana].filter(Boolean);
  let rest = text;
  while (rest) {
    const start = forms.map(form => rest.indexOf(form)).filter(index => index >= 0);
    if (!start.length) break;
    const next = Math.min(...start);
    const form = forms.find(value => rest.startsWith(value, next));
    line.append(rest.slice(0, next), element('mark', form));
    rest = rest.slice(next + form.length);
  }
  line.append(rest);
  line.lang = 'ja';
  return line;
}

export function showChoices(container, word, choices, label, onAnswer) {
  const list = element('div', '', 'answers');
  choices.forEach((choice, i) => {
    const button = action(label(choice), () => onAnswer(choice.id === word.id), 'option');
    button.prepend(element('small', String(i + 1)));
    list.append(button);
  });
  container.append(list);
}

export function renderVisualBox(container, word, animeMedia) {
  const fallback = element('div', '', 'visual');
  if (word.emoji || word.mnemonic) {
    fallback.append(element('strong', word.emoji), element('span', word.mnemonic));
  } else {
    fallback.append(highlight(word.examples[0].jp, word));
  }
  container.replaceChildren(fallback);
  const url = word.imageUrl || animeMedia?.imageUrl;
  if (!url) return;
  const image = new Image();
  image.alt = word.imageUrl ? word.kanji : animeMedia.source;
  image.onload = () => {
    if (fallback.parentNode !== container) return;
    const figure = element('figure');
    figure.append(image, element('figcaption', word.imageUrl ? '词书配图' : animeMedia.source));
    container.replaceChildren(figure);
  };
  image.src = url;
}

export function renderWordCard(container, word, settings, speak, pair, topics) {
  const heading = element('h2', '', 'word');
  heading.lang = 'ja';
  heading.append(writtenWord(word, settings.furiganaMode));
  const play = (text, audioUrl = '') => speak(text, { audioUrl, rate: settings.speechRate });
  const voice = action('🔊', () => play(word.kana, word.audioUrl));
  voice.setAttribute('aria-label', '朗读单词');
  heading.append(voice);
  const tags = [word.pos, { auto: '自动词', trans: '他动词' }[word.transitivity], '声调 ' + word.pitch];
  const visual = element('div');
  container.append(heading, element('small', tags.filter(Boolean).join(' · ')), visual);
  container.append(element('h3', word.meaningCn));
  if (pair) {
    const kind = pair.transitivity === 'trans' ? '他动词' : '自动词';
    container.append(element('p', '对照' + kind + '：' + pair.kanji + '（' + pair.meaningCn + '）'));
  }
  if (word.originHint) container.append(element('p', word.originHint));
  function exampleLine(example) {
    const line = element('div', '', 'study-example');
    const audio = action('🔊', () => play(example.jp, example.audioUrl));
    audio.setAttribute('aria-label', '朗读例句');
    line.append(highlight(example.jp, word), ' ', audio, element('span', example.cn, 'translation'));
    for (const id of example.grammarIds) {
      const entry = topics.find(topic => topic.id === id);
      const tag = element('details', '', 'grammar-tag');
      tag.append(element('summary', entry.label), element('p', entry.summary));
      line.append(tag);
    }
    return line;
  }
  container.append(exampleLine(word.examples[0]));
  const more = element('details');
  more.append(element('summary', '更多例句与出处'));
  for (const example of word.examples.slice(1)) {
    more.append(exampleLine(example), element('small', example.source));
  }
  more.hidden = word.examples.length < 2;
  container.append(more);
  renderVisualBox(visual, word, null);
  fetchAnimeMedia(word.kanji, settings).then(media => {
    if (!media || !container.isConnected) return;
    if (!word.imageUrl) renderVisualBox(visual, word, media);
    const quote = element('p', media.jp);
    quote.lang = 'ja';
    quote.append(' ', action('🔊 台词', () => play(media.jp, media.audioUrl)));
    more.append(quote, element('small', media.source));
    more.hidden = false;
  });
}
