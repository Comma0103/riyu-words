import { conjugateVerb } from '../conjugator.js';
import { shuffle } from '../quiz.js';
import { action, element } from '../visual.js';

function usageCard(entry) {
  const card = element('article', '', 'card grammar-card');
  const heading = element('h3', entry.label);
  heading.append(element('small', entry.subtitle));
  card.append(heading, element('p', entry.summary));
  const advanced = element('details');
  advanced.append(element('summary', '展开进阶用法'));
  entry.uses.forEach(({ label, jp, cn }, i) => {
    const item = element('div', '', 'usage');
    const sentence = element('span', jp);
    sentence.lang = 'ja';
    item.append(element('b', label), sentence, element('span', cn, 'translation'));
    (i < 3 ? card : advanced).append(item);
  });
  if (entry.uses.length > 3) card.append(advanced);
  return card;
}

function pairTable(pairs, words, play) {
  const card = element('section', '', 'card grammar-card');
  const table = element('table', '', 'pairs');
  const header = table.createTHead().insertRow();
  for (const title of ['自动词', '他动词']) header.append(element('th', title));
  const body = table.createTBody();
  for (const pair of pairs) {
    const row = body.insertRow();
    for (const id of pair) {
      const word = words.find(w => w.id === id);
      const voice = action('🔊', () => play(word));
      voice.setAttribute('aria-label', '朗读' + word.kanji);
      const cell = row.insertCell();
      const ruby = element('ruby', word.kanji);
      ruby.append(element('rt', word.kana));
      cell.append(ruby, voice, element('span', word.meaningCn, 'translation'));
    }
  }
  card.append(element('h3', '常见成对动词'), table);
  return card;
}

const primaryForms = [
  ['基本形', 'basic'], ['ます形', 'masu'], ['て·た形', 'te', 'ta'], ['ない形', 'nai']
];
const advancedForms = [
  ['可能形', 'potential'], ['意志形', 'volitional'], ['ば假定形', 'ba'], ['命令形', 'imperative'],
  ['受身形', 'passive'], ['使役形', 'causative'], ['使役受身形', 'causativePassive']
];

function sandbox({ presets, note }, words, otherDecks, loadDeck) {
  const card = element('section', '', 'card grammar-card');
  const label = element('label', '选择动词 ');
  const select = element('select');
  const verbs = [];
  function options(title, entries) {
    const group = element('optgroup');
    group.label = title;
    for (const word of entries) {
      const index = verbs.push(word) - 1;
      group.append(new Option(word.kanji + '（' + word.kana + '）', index));
    }
    select.append(group);
  }
  options('示例动词', presets);
  const deckVerbs = entries => entries.filter(w => ['动1', '动2', '动3'].includes(w.pos));
  options('词书中的动词', deckVerbs(words));
  for (const deck of otherDecks) select.add(new Option('查看《' + deck.title + '》的动词', deck.id));
  label.append(select);
  const panel = element('div');
  const more = element('details');
  const advanced = element('div');
  more.append(element('summary', '展开中高级全部活用列'), advanced);
  card.append(label, panel, more, element('p', note, 'verb-note'));

  function update() {
    const { kanji, kana, pos } = verbs[select.value];
    const forms = conjugateVerb(kanji, kana, pos);
    const readings = conjugateVerb(kana, kana, pos);
    const stem = kanji.slice(0, kanji.endsWith('する') ? -2 : -1);
    function draw(target, columns) {
      const grid = element('dl', '', 'form-grid');
      for (const [title, ...keys] of columns) {
        const column = element('div');
        column.append(element('dt', title));
        for (const key of keys) {
          const form = forms[key];
          const prefix = form.startsWith(stem) ? stem : '';
          const value = element('dd', prefix);
          value.lang = 'ja';
          value.append(element('strong', form.slice(prefix.length)));
          if (kanji === '来る') value.append(element('small', readings[key]));
          column.append(value);
        }
        grid.append(column);
      }
      target.replaceChildren(grid);
    }
    draw(panel, primaryForms);
    draw(advanced, advancedForms);
  }
  const status = element('p');
  status.setAttribute('role', 'status');
  label.after(status);
  select.onchange = async () => {
    const option = select.selectedOptions[0];
    const deck = otherDecks.find(d => d.id === option.value);
    status.textContent = '';
    if (deck) {
      try {
        const entries = deckVerbs(await loadDeck(deck.id));
        if (select.selectedOptions[0] !== option) return;
        const index = verbs.length;
        options(deck.title, entries);
        option.remove();
        select.value = entries.length ? index : 0;
        if (!entries.length) status.textContent = '这本词书没有动词。';
      } catch {
        if (select.selectedOptions[0] !== option) return;
        select.value = 0;
        status.textContent = '词书暂时无法读取，请重新选择。';
      }
    }
    update();
  };
  update();
  return card;
}

function practice(pool) {
  const card = element('section', '', 'card practice');
  card.append(element('h3', '随手练 3 题'));
  for (const question of shuffle(pool).slice(0, 3)) {
    const item = element('fieldset');
    item.append(element('legend', question.prompt));
    const feedback = element('p', '', 'feedback');
    feedback.setAttribute('role', 'status');
    for (const choice of question.choices) {
      const button = action(choice, () => {
        const correct = choice === question.answer;
        feedback.textContent = (correct ? '答对了。' : '答案是「' + question.answer + '」。') + question.reason;
        for (const option of item.querySelectorAll('button')) {
          option.disabled = true;
          if (option.textContent === question.answer) option.classList.add('correct');
        }
      }, 'option');
      item.append(button);
    }
    item.append(feedback);
    card.append(item);
  }
  return card;
}

export function renderGrammarPage(page, { grammar, loadPairs, loadDeck, decks, settings, speak }) {
  const heading = element('div', '', 'page-title');
  heading.append(element('h1', '微语法'));
  const tabs = element('div', '', 'grammar-tabs');
  const content = element('div', '', 'grammar-content');
  const topics = [
    ['particles', '格助词', '格助词辨析'], ['changes', '自他动词', '自他动词与变化'],
    ['sandbox', '动词活用沙盘', '动词活用沙盘']
  ];
  async function show(key, title) {
    const heading = element('h2', title);
    content.replaceChildren(heading);
    for (const button of tabs.children) button.setAttribute('aria-pressed', button.value === key);
    if (key !== 'sandbox') content.append(...grammar[key].map(usageCard));
    if (key !== 'particles') {
      try {
        const words = await (key === 'changes' ? loadPairs() : loadDeck(settings.currentDeckId));
        if (!heading.isConnected) return;
        const play = w => speak(w.kana, { audioUrl: w.audioUrl, rate: settings.speechRate });
        if (key === 'changes') content.append(pairTable(grammar.pairs, words, play));
        else {
          const others = decks.filter(deck => deck.id !== settings.currentDeckId);
          content.append(sandbox(grammar.sandbox, words, others, loadDeck));
        }
      } catch {
        if (!heading.isConnected) return;
        content.append(element('p', '词书读取失败，请重新点选专题。'));
      }
    }
    content.append(practice(grammar.practice[key]));
  }
  for (const [key, label, title] of topics) {
    const button = action(label, () => show(key, title), 'topic');
    button.value = key;
    tabs.append(button);
  }
  page.replaceChildren(heading, tabs, content);
  show('particles', '格助词辨析');
}
