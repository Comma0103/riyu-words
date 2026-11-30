import { fetchAnimeList, fetchAnimeMedia, translateAnime } from './media.js';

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

export function choiceThumbnail(word, settings) {
  const box = element('span', '', 'choice-image');
  box.dataset.pos = word.pos[0];
  box.setAttribute('aria-hidden', 'true');
  box.append(element('b', word.emoji || [...word.kanji][0]));
  if (!word.emoji) box.append(element('span', word.pos, 'pos-label'));
  function show(url) {
    const image = new Image();
    image.alt = '';
    image.onload = () => box.replaceChildren(image);
    image.src = url;
  }
  if (word.imageUrl) show(word.imageUrl);
  else fetchAnimeMedia(word.kanji, settings).then(media => {
    if (media) show(media.imageUrl);
  });
  return box;
}

export function renderVisualBox(container, word, animeMedia) {
  const fallback = element('div', '', 'visual');
  if (word.emoji || word.mnemonic) {
    fallback.append(element('strong', word.emoji), element('span', word.mnemonic));
  } else {
    fallback.append(highlight(word.examples[0].jp, word));
  }
  container.replaceChildren(fallback);
  const url = animeMedia?.imageUrl || word.imageUrl;
  if (!url) return;
  const image = new Image();
  image.alt = animeMedia?.source || word.kanji;
  image.onload = () => {
    if (fallback.parentNode !== container) return;
    const figure = element('figure');
    figure.append(image, element('figcaption', animeMedia?.source || '词书配图'));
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
    const line = element('p');
    container.append(line);
    pair.then(other => {
      if (!other) return;
      const kind = other.transitivity === 'trans' ? '他动词' : '自动词';
      line.textContent = '对照' + kind + '：' + other.kanji + '（' + other.meaningCn + '）';
    }).catch(() => {
      line.textContent = '配对词暂时无法读取。';
    });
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
  fetchAnimeList(word.kanji, settings).then(list => {
    if (!list.length || !visual.isConnected) return;
    let index = word.imageUrl ? list.findIndex(m => m.imageUrl === word.imageUrl) : 0;
    const caption = element('div');
    visual.after(caption);
    function draw() {
      const media = list[index];
      renderVisualBox(visual, word, media);
      const voice = action('🔊 台词', () => play(media.jp, media.audioUrl));
      const sub = element('span', media.cn || media.en || '', 'translation');
      caption.replaceChildren(highlight(media.jp, word), ' ', voice, sub);
      if (!media.cn) translateAnime(word.kanji, media).then(text => {
        if (sub.isConnected && text) sub.textContent = text;
      });
    }
    if (index >= 0) draw();
    if (list.length > 1) caption.after(action('换张动漫图', () => {
      index = (index + 1) % list.length;
      draw();
    }));
    for (const media of list) {
      const quote = element('p');
      quote.append(highlight(media.jp, word), ' ', action('🔊 台词', () => play(media.jp, media.audioUrl)));
      if (media.cn || media.en) quote.append(element('span', media.cn || media.en, 'translation'));
      more.append(quote, element('small', media.source));
    }
    more.hidden = false;
  });
}
