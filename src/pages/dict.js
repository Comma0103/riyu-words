import { addReview, canAddReview, searchWords, slashWord } from '../dictionary.js';
import { createEquivalents } from '../equivalents.js';
import { fetchAnimeList, translateAnime } from '../media.js';
import { localDate } from '../scheduler.js';
import { loadSave, saveSave } from '../store.js';
import { action, element, exampleLine, renderWordCard, sentence } from '../visual.js';

function dictionaries(term) {
  const row = element('p', '', 'dict-links');
  for (const [label, base] of [
    ['在欧路词典打开', 'eudic://dict/'], ['Weblio 辞典', 'https://www.weblio.jp/content/'],
    ['Jisho', 'https://jisho.org/search/']
  ]) {
    const link = element('a', label);
    link.href = base + encodeURIComponent(term);
    if (base.startsWith('https')) link.target = '_blank';
    row.append(link);
  }

  return row;
}

async function showAnime(box, term, forms, settings, speak) {
  box.textContent = '正在查找动漫原声…';
  let key = term;
  let list = await fetchAnimeList(key, settings);
  if (!box.isConnected) return;

  const base = forms.find(form => form.kanji !== term);
  if (!list.length && base) {
    key = base.kanji;
    list = await fetchAnimeList(key, settings);
  }
  if (!box.isConnected) return;

  box.replaceChildren();
  if (!list.length) box.textContent = settings.enableAnimeMedia ? '暂时没有可用的动漫原声。' : '动漫原声已在设置中关闭。';
  if (list.length && key !== term) box.append(element('p', '按原形「' + key + '」找到的台词'));

  for (const media of list.slice(0, 5)) {
    const figure = element('figure');
    const image = element('img');
    image.alt = media.source;
    image.src = media.imageUrl;
    image.onerror = () => image.remove();

    const sub = element('span', media.cn || media.en, 'translation');
    const play = () => speak(media.jp, { audioUrl: media.audioUrl, rate: settings.speechRate });
    const voice = action('🔊 台词', play);

    figure.append(image, element('figcaption', media.source));
    figure.append(sentence(media, { kanji: key }, settings.furiganaMode));
    figure.append(' ', voice, sub);
    box.append(figure);
    if (!media.cn) translateAnime(key, media).then(text => { sub.textContent = text; });
  }
}

function shortTitle(title) {
  const textbook = title.match(/^新版标准日本语·([初中高])级([上下])$/);
  if (textbook) return '新标日·' + textbook[1] + textbook[2];
  const jlpt = title.match(/^(JLPT N[1-5]) (核心真题词|考频分级词)$/);
  if (jlpt) return jlpt[1];
  return title === 'ACG 二次元高频词' ? 'ACG' : title;
}

export function renderDictPage(container, {
  decks,
  grammar,
  loadAll,
  speak,
  restoreWord,
  deckOf,
  equivalents = createEquivalents(),
  signal
}) {
  const title = element('div', '', 'page-title');
  title.append(element('h1', '查词'));

  const input = element('input', '', 'dict-search');
  input.type = 'search';
  input.placeholder = '输入日语单词、假名、变形或中文，查释义与动漫原声';
  input.setAttribute('aria-label', input.placeholder);

  const result = element('div');
  const topics = [...grammar.particles, ...grammar.changes];
  container.replaceChildren(title, input, result);

  let timer;
  let refreshCard;

  async function search() {
    clearTimeout(timer);
    const term = input.value.trim().normalize('NFKC');
    refreshCard = null;
    result.replaceChildren();
    if (!term) return;

    const panel = element('div');
    result.append(panel);
    let words;
    try {
      words = await loadAll();
    } catch {
      panel.append(element('p', '词书读取失败。'), action('重试', search));
      return;
    }
    if (!panel.isConnected) return;

    const { matches, forms } = searchWords(term, words, loadSave().settings.currentDeckId);
    const choices = element('div', '', 'dict-choices exam-actions');
    const books = element('div', '', 'dict-books');
    const detail = element('article', '', 'card deck');
    const links = element('div');
    if (matches.length > 1) panel.append(choices);
    if (matches.length) panel.append(books);
    panel.append(detail, links);

    function choose(index) {
      const match = matches[index];
      books.replaceChildren();
      for (const deck of decks) {
        if (!match.entries.some(w => w.deckId === deck.id)) continue;
        const button = action(shortTitle(deck.title), () => showEntry(index, deck), 'topic');
        button.dataset.deck = deck.id;
        books.append(button);
      }
      [...choices.children].forEach((button, i) => button.setAttribute('aria-pressed', i === index));
      showEntry(index, decks.find(d => d.id === match.word.deckId));
    }

    function showEntry(index, deck) {
      const { entries, form } = matches[index];
      const [word, ...others] = entries.filter(w => w.deckId === deck.id);
      refreshCard = () => showEntry(index, deck);
      for (const button of books.children) button.setAttribute('aria-pressed', button.dataset.deck === deck.id);

      const { settings, records, session } = loadSave();
      const record = equivalents.effectiveRecord(word.id, records);
      const day = localDate(new Date());
      let state = record ? '第 ' + record.stage + ' 阶' : '未学';
      if (record?.stage === 6) state = '已掌握';
      if (record?.slashed) state = '已斩';

      detail.replaceChildren(element('small', deck.title + ' · 第 ' + word.lesson + ' 课 · ' + state));
      if (form) detail.append(element('p', '由「' + term + '」（' + form.matchedForms.join('、') + '）还原'));

      const buttons = element('div', '', 'exam-actions');
      buttons.append(action(record?.slashed ? '恢复复习' : '斩！', () => {
        const latest = loadSave();
        if (equivalents.effectiveRecord(word.id, latest.records)?.slashed) restoreWord(word.id, equivalents);
        else {
          slashWord(latest, word.id, localDate(new Date()), equivalents);
          saveSave(latest);
        }
        refreshCard();
      }));

      if (canAddReview(session, word.id, day, equivalents, records)) {
        buttons.append(action('加入今日复习', () => {
          const latest = loadSave();
          const current = words.filter(w => w.deckId === latest.settings.currentDeckId);
          if (addReview(latest, word, localDate(new Date()), current, deckOf, equivalents)) saveSave(latest);
          refreshCard();
        }));
      }
      detail.append(buttons);

      const pair = word.pairWordId && Promise.resolve(words.find(w => w.id === word.pairWordId));
      renderWordCard(detail, word, settings, speak, pair, topics);
      if (others.length) {
        const more = element('details');
        more.append(element('summary', '本书其他释义'));
        const play = (text, audioUrl) => speak(text, { audioUrl, rate: settings.speechRate });
        for (const other of others) {
          more.append(element('p', '第 ' + other.lesson + ' 课 · ' + other.pos + ' · ' + other.meaningCn));
          for (const ex of other.examples) more.append(exampleLine(ex, other, settings.furiganaMode, play, topics));
        }
        detail.append(more);
      }

      const raw = element('div');
      const direct = action('直接搜该词动漫原声', () => showAnime(raw, term, forms, settings, speak));
      links.replaceChildren(direct, raw, dictionaries(word.kanji));
    }

    if (matches.length) {
      if (matches.length > 1) {
        matches.forEach(({ word }, i) => {
          const homograph = matches.some(m => m.word.kanji === word.kanji && m.word.kana !== word.kana);
          const label = homograph ? word.kanji + '（' + word.kana + '）' : word.kanji;
          choices.append(action(label, () => choose(i)));
        });
      }
      choose(0);
    } else {
      detail.append(element('p', '词书中没有匹配的词。'));
      links.append(dictionaries(term));
      if (/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u.test(term)) {
        const raw = element('div');
        detail.append(raw);
        showAnime(raw, term, forms, loadSave().settings, speak);
      }
    }
  }

  input.oninput = () => {
    clearTimeout(timer);
    result.replaceChildren();
    refreshCard = null;
    timer = setTimeout(search, 150);
  };

  container.addEventListener('study-update', () => refreshCard?.());
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
}
