import { conjugateVerb, derivedFrom, formNames } from './conjugator.js';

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
