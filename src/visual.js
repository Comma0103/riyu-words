import { spokenWord } from './audio.js';
import { dictionaryHeadword } from './dictionary.js';
import { fetchAnimeList, fetchAnimeMedia, translateAnime } from './media.js';
import { pitchMorae, sentenceParts } from './furigana.js';

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function action(label, handle, className = 'replay') {
  const button = element('button', label, className);
  button.type = 'button';
  button.onclick = event => {
    const ready = handle(event);
    if (!label.startsWith('🔊') || !ready?.then) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    ready.finally(() => {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    });
  };
  return button;
}

function annotated(base, rt, mode, answering) {
  if (!rt || (answering && mode === 'quiz-hidden')) return base;
  const ruby = element('ruby');
  ruby.append(base, element('rt', rt));
  if (mode === 'hover') {
    ruby.className = 'on-hover';
    ruby.tabIndex = 0;
  }
  return ruby;
}

export function writtenWord(word, mode, answering = false) {
  const rt = word.kanji === word.kana ? '' : word.kana;
  return annotated(word.kanji, rt, mode, answering);
}

export function sentence(example, word, mode, { answering = false, blank = false } = {}) {
  const line = element('span');
  line.lang = 'ja';
  for (const { spans, rt } of sentenceParts(example, word, blank)) {
    const base = document.createDocumentFragment();
    for (const span of spans) base.append(span.marked ? element('mark', span.text) : span.text);
    line.append(annotated(base, rt, mode, answering));
  }
  return line;
}

export function showChoices(container, word, choices, label, onAnswer) {
  const list = element('div', '', 'answers');
  choices.forEach((choice, i) => {
    const button = action('', () => onAnswer(choice.id === word.id), 'option');
    button.append(element('small', String(i + 1)), label(choice));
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

export function renderVisualBox(container, word, animeMedia, mode) {
  const fallback = element('div', '', 'visual');
  if (word.emoji || word.mnemonic) {
    fallback.append(element('strong', word.emoji), element('span', word.mnemonic));
  } else {
    fallback.append(sentence(word.examples[0], word, mode));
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

export function exampleLine(example, word, mode, play, topics = []) {
  const line = element('div', '', 'study-example');
  const audio = action('🔊', () => play(example.jp, example.audioUrl));
  audio.setAttribute('aria-label', '朗读例句');
  const translation = element('span', example.cn, 'translation');
  line.append(sentence(example, word, mode), ' ', audio, translation);
  for (const id of example.grammarIds) {
    const entry = topics.find(topic => topic.id === id);
    if (!entry) continue;
    const tag = element('details', '', 'grammar-tag');
    tag.append(element('summary', entry.label), element('p', entry.summary));
    line.append(tag);
  }
  return line;
}

let cancelLookup;

async function checkEudic(term, status) {
  cancelLookup?.();
  const events = new AbortController();
  const { signal } = events;
  let copied = false;
  let elapsed = false;

  function show() {
    if (signal.aborted || !status.isConnected) return;
    const copy = copied ? '已复制词头『' + term + '』' : '可手动复制词头『' + term + '』';
    status.textContent = '当前设备未检测到欧路词典客户端。' + copy + '。请安装欧路，或点 Weblio / Jisho 网页查词。';
  }

  function cancel() {
    clearTimeout(timer);
    events.abort();
    status.textContent = '';
    cancelLookup = undefined;
  }

  const timer = setTimeout(() => {
    elapsed = true;
    if (document.hidden || !document.hasFocus()) cancel();
    else show();
  }, 900);
  cancelLookup = cancel;
  window.addEventListener('blur', cancel, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel();
  }, { signal });

  try {
    await navigator.clipboard.writeText(term);
    copied = true;
    if (elapsed) show();
  } catch {
    // 无剪贴板权限时，保留可手动复制的词头。
  }
}

export function dictionaries(target) {
  const term = dictionaryHeadword(target);
  const row = element('p', '', 'dict-links');
  const status = element('small');
  status.setAttribute('role', 'status');
  for (const [label, base] of [
    ['在欧路词典打开', 'eudic://dict/'], ['Weblio 辞典', 'https://www.weblio.jp/content/'],
    ['Jisho', 'https://jisho.org/search/']
  ]) {
    const link = element('a', label);
    link.href = base + encodeURIComponent(term);
    if (base.startsWith('https')) link.target = '_blank';
    else link.onclick = () => checkEudic(term, status);
    row.append(link);
  }
  row.append(status);
  return row;
}

function wordMeta(word) {
  const tags = [word.pos, { auto: '自动词', trans: '他动词' }[word.transitivity], '声调 ' + word.pitch];
  const meta = element('small', tags.filter(Boolean).join(' · '));
  const morae = pitchMorae(word.kana, word.pitch);
  if (!morae.length) return meta;

  const chart = element('span', '', 'pitch');
  chart.lang = 'ja';
  chart.setAttribute('role', 'img');
  const label = morae.map(m => m.text + (m.high ? '高' : '低') + (m.drop ? '，拍后下降' : ''));
  chart.setAttribute('aria-label', label.join('、'));
  for (const { text, high, drop } of morae) {
    const level = high ? 'high' : 'low';
    chart.append(element('span', text, level + (drop ? ' drop' : '')));
  }
  meta.append(chart);
  return meta;
}

export function renderWordCard(container, word, settings, speak, pair, topics, otherMeanings) {
  const heading = element('h2', '', 'word');
  heading.lang = 'ja';
  heading.append(writtenWord(word, settings.furiganaMode));
  const play = (text, audioUrl = '') => speak(text, { audioUrl, rate: settings.speechRate });
  const voice = action('🔊', () => play(spokenWord(word), word.audioUrl));
  voice.setAttribute('aria-label', '朗读单词');
  heading.append(voice);
  const visual = element('div');
  container.append(heading, wordMeta(word), visual);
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
  const exampleView = ex => exampleLine(ex, word, settings.furiganaMode, play, topics);
  container.append(exampleView(word.examples[0]));
  const more = element('details');
  more.append(element('summary', '更多例句与出处'));
  for (const example of word.examples.slice(1)) {
    more.append(exampleView(example), element('small', example.source));
  }
  more.hidden = word.examples.length < 2;
  container.append(more);
  if (otherMeanings) container.append(otherMeanings);
  container.append(dictionaries(word));

  renderVisualBox(visual, word, null, settings.furiganaMode);
  fetchAnimeList(word.kanji, settings).then(list => {
    if (!list.length || !visual.isConnected) return;
    let index = Math.max(0, list.findIndex(m => m.imageUrl === word.imageUrl));
    const caption = element('div');
    visual.after(caption);
    function draw() {
      const media = list[index];
      renderVisualBox(visual, word, media, settings.furiganaMode);
      const voice = action('🔊 台词', () => play(media.jp, media.audioUrl));
      const sub = element('span', media.cn || media.en || '', 'translation');
      caption.replaceChildren(sentence(media, word, settings.furiganaMode), ' ', voice, sub);
      if (!media.cn) translateAnime(word.kanji, media).then(text => {
        if (sub.isConnected && text) sub.textContent = text;
      });
    }
    draw();
    if (list.length > 1) caption.after(action('换张动漫图', () => {
      index = (index + 1) % list.length;
      draw();
    }));
    for (const media of list) {
      const quote = element('p');
      const voice = action('🔊 台词', () => play(media.jp, media.audioUrl));
      quote.append(sentence(media, word, settings.furiganaMode), ' ', voice);
      if (media.cn || media.en) quote.append(element('span', media.cn || media.en, 'translation'));
      more.append(quote, element('small', media.source));
    }
    more.hidden = false;
  });
}
