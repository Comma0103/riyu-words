import { element } from '../visual.js';

export function renderSettingsPage(container, { decks, settings, update }) {
  const title = element('div', '', 'page-title');
  title.append(element('h1', '设置'));
  const form = element('div', '', 'card settings');
  const error = element('p');
  error.setAttribute('role', 'alert');

  function field(label, name, input) {
    const row = element('label');
    input.name = name;
    if (input.type === 'checkbox') input.checked = settings[name];
    else input.value = settings[name];
    const text = element('span', label);
    row.append(text, input);
    form.append(row);
  }
  function select(label, name, options) {
    const input = element('select');
    for (const [value, text] of options) input.add(new Option(text, value));
    field(label, name, input);
  }
  function number(label, name) {
    const input = element('input');
    input.type = 'number';
    input.min = 1;
    input.step = 1;
    input.required = true;
    field(label, name, input);
  }
  select('当前词书', 'currentDeckId', decks.map(deck => [deck.id, deck.title]));
  number('每日新词数', 'dailyNewLimit');
  number('每日复习上限', 'dailyReviewCap');
  select('假名注音', 'furiganaMode', [['always', '常显'], ['hover', '悬停显示'], ['quiz-hidden', '做题隐藏']]);
  select('朗读语速', 'speechRate', [[1, '1.0x'], [0.75, '0.75x']]);
  for (const [name, label] of [
    ['enableListening', '听音辨义题'], ['enableSpelling', '假名拼写题'], ['enableAnimeMedia', '联网匹配动漫截图与原声']
  ]) {
    const input = element('input');
    input.type = 'checkbox';
    field(label, name, input);
  }
  const notes = element('details', '', 'card notes');
  notes.append(element('summary', '设置说明'),
    element('p', '常显会一直显示读音。悬停显示可用鼠标指向或点按单词查看。做题隐藏只在认词和揭晓时显示。'),
    element('p', '勾选听力或拼写后，这两种题型就会加入练习。'),
    element('p', '动漫截图和原声来自 Immersion Kit。离线或没有配图时，先显示图标助记，没有助记就高亮例句。'));
  container.replaceChildren(title, form, notes);
  form.append(error);
  form.onchange = ({ target }) => {
    if (!target.reportValidity()) return;
    let value = target.value;
    if (target.type === 'checkbox') value = target.checked;
    if (target.type === 'number' || target.name === 'speechRate') value = Number(value);
    try {
      update(target.name, value);
      error.textContent = '';
    } catch {
      error.textContent = '设置未能保存，请检查浏览器存储后重试。';
    }
  };
}
