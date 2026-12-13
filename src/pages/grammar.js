import { spokenWord } from '../audio.js';
import { conjugateVerb, derivedFrom, formNames, lookupVerbByForm } from '../conjugator.js';
import { shuffle } from '../quiz.js';
import { action, element, ojadLink } from '../visual.js';

const primary = [['basic'], ['masu'], ['te', 'ta'], ['nai']];
const advanced = [['potential'], ['volitional'], ['ba'], ['imperative'], ['passive'], ['causative'],
  ['causativePassive']];

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function verbGrid(word, matched = []) {
  const { kanji, kana, pos } = word;
  const forms = conjugateVerb(kanji, kana, pos);
  const readings = kanji === '来る' ? conjugateVerb(kana, kana, pos) : null;
  const stem = kanji.slice(0, kanji.endsWith('する') ? -2 : -1);
  const hit = key => matched.includes(formNames[key]) || matched.some(name => derivedFrom[name] === key);

  function cell(key) {
    const form = forms[key];
    const prefix = form.startsWith(stem) ? stem : '';
    const value = escape(prefix) + '<strong>' + escape(form.slice(prefix.length)) + '</strong>';
    const ruby = readings ? '<small>' + escape(readings[key]) + '</small>' : '';
    const cls = hit(key) ? ' class="matched-form"' : '';
    return '<dd lang="ja"' + cls + '>' + value + ruby + '</dd>';
  }

  function grid(groups) {
    const columns = groups.map(keys => {
      const label = keys.length === 2 ? 'て·た形' : formNames[keys[0]];
      return '<div><dt>' + label + '</dt>' + keys.map(cell).join('') + '</div>';
    });
    return '<dl class="form-grid">' + columns.join('') + '</dl>';
  }

  return { primary: grid(primary), advanced: grid(advanced), expand: advanced.flat().some(hit) };
}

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
  const search = element('input');
  search.type = 'search';
  search.placeholder = '输入任意变形反查，如 書かれる、行って、食べませんでした、こない';
  search.setAttribute('aria-label', '输入任意变形反查');
  const candidates = element('div', '', 'verb-candidates');
  const accent = element('p');
  card.append(search, label, candidates, panel, more, accent, element('p', note, 'verb-note'));

  function update(word = verbs[select.value], matched = []) {
    if (!word) return;
    const grid = verbGrid(word, matched);
    panel.innerHTML = grid.primary;
    advanced.innerHTML = grid.advanced;
    accent.replaceChildren(ojadLink(word, '在 OJAD 查变形声调'));
    if (grid.expand) more.open = true;
  }

  const status = element('p');
  status.setAttribute('role', 'status');
  label.after(status);

  function lookup() {
    candidates.replaceChildren();
    const query = search.value.trim();
    const results = query ? lookupVerbByForm(query, verbs) : [];

    function choose(word) {
      const reading = word.kana ? '（' + word.kana + '）' : '';
      const description = word.kanji + reading + ' · ' + word.pos;
      status.textContent = '识别为：' + description + ' · 匹配：' + word.matchedForms.join('、');
      update(word, word.matchedForms);
      [...candidates.children].forEach((b, i) => b.setAttribute('aria-pressed', results[i] === word));
    }

    for (const word of results.length > 1 ? results : []) {
      candidates.append(action(word.kanji + ' · ' + word.pos, () => choose(word)));
    }
    if (results.length) choose(results[0]);
    else {
      status.textContent = query ? '没有找到匹配的动词。' : '';
      update();
    }
  }

  search.oninput = lookup;
  select.onchange = async () => {
    const option = select.selectedOptions[0];
    const deck = otherDecks.find(d => d.id === option.value);
    search.value = '';
    candidates.replaceChildren();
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
    if (search.value) lookup();
    else update();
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

export function renderGrammarPage(page, { grammar, loadPairs, loadSandbox, loadDeck, decks, settings, speak }) {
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
        const words = await (key === 'changes' ? loadPairs() : loadSandbox());
        if (!heading.isConnected) return;
        const play = w => speak(spokenWord(w), { word: w, audioUrl: w.audioUrl, rate: settings.speechRate });
        if (key === 'changes') content.append(pairTable(grammar.pairs, words, play));
        else {
          const others = decks.filter(deck => !words.some(word => word.deckId === deck.id));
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
