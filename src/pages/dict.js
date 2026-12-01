import { addReview, canAddReview, searchWords, slashWord } from '../dictionary.js';
import { fetchAnimeList, translateAnime } from '../media.js';
import { localDate } from '../scheduler.js';
import { loadSave, saveSave } from '../store.js';
import { action, element, renderWordCard, sentence } from '../visual.js';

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

export function renderDictPage(container, { decks, grammar, loadAll, speak, restoreWord, deckOf, signal }) {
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

    const { matches, forms } = searchWords(term, words);
    const choices = element('div', '', 'exam-actions');
    const detail = element('article', '', 'card deck');
    const links = element('div');
    panel.append(choices, detail, links);

    function choose(index) {
      const { word, form } = matches[index];
      const deck = decks.find(d => d.id === word.deckId);
      refreshCard = () => choose(index);

      const { settings, records, session } = loadSave();
      const record = records[word.id];
      const day = localDate(new Date());
      let state = record ? '第 ' + record.stage + ' 阶' : '未学';
      if (record?.stage === 6) state = '已掌握';
      if (record?.slashed) state = '已斩';

      detail.replaceChildren(element('small', deck.title + ' · 第 ' + word.lesson + ' 课 · ' + state));
      if (form) detail.append(element('p', '由「' + term + '」（' + form.matchedForms.join('、') + '）还原'));

      const buttons = element('div', '', 'exam-actions');
      buttons.append(action(record?.slashed ? '恢复复习' : '斩！', () => {
        const latest = loadSave();
        if (latest.records[word.id]?.slashed) restoreWord(word.id);
        else {
          slashWord(latest, word.id, localDate(new Date()));
          saveSave(latest);
        }
        choose(index);
      }));

      if (canAddReview(session, word.id, day)) {
        buttons.append(action('加入今日复习', () => {
          const latest = loadSave();
          const current = words.filter(w => w.deckId === latest.settings.currentDeckId);
          if (addReview(latest, word, localDate(new Date()), current, deckOf)) saveSave(latest);
          choose(index);
        }));
      }
      detail.append(buttons);

      const pair = word.pairWordId && Promise.resolve(words.find(w => w.id === word.pairWordId));
      renderWordCard(detail, word, settings, speak, pair, topics);

      const raw = element('div');
      const direct = action('直接搜该词动漫原声', () => showAnime(raw, term, forms, settings, speak));
      links.replaceChildren(direct, raw, dictionaries(word.kanji));
      [...choices.children].forEach((button, i) => button.setAttribute('aria-pressed', i === index));
    }

    if (matches.length) {
      if (matches.length > 1) {
        matches.forEach(({ word }, i) => {
          const deck = decks.find(d => d.id === word.deckId);
          const button = action(word.kanji + ' · ' + deck.title + ' ' + word.lesson, () => choose(i));
          choices.append(button);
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
