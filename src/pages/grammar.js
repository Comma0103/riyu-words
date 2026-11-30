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

function sandbox({ presets, note }, words) {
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
  options('词书中的动词', words.filter(w => ['动1', '动2', '动3'].includes(w.pos)));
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
  select.onchange = update;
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

export function renderGrammarPage(page, { grammar, words, settings, speak }) {
  const heading = element('div', '', 'page-title');
  heading.append(element('h1', '微语法'));
  const tabs = element('div', '', 'grammar-tabs');
  const content = element('div', '', 'grammar-content');
  const topics = [
    ['particles', '格助词', '格助词辨析'], ['changes', '自他动词', '自他动词与变化'],
    ['sandbox', '动词活用沙盘', '动词活用沙盘']
  ];
  function show(key, title) {
    content.replaceChildren(element('h2', title));
    for (const button of tabs.children) button.setAttribute('aria-pressed', button.value === key);
    if (key === 'sandbox') {
      content.append(sandbox(grammar.sandbox, words));
    } else {
      content.append(...grammar[key].map(usageCard));
      if (key === 'changes') {
        const play = w => speak(w.kana, { audioUrl: w.audioUrl, rate: settings.speechRate });
        content.append(pairTable(grammar.pairs, words, play));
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
