const godan = {
  う: ['わ', 'い', 'え', 'お', 'って'],
  つ: ['た', 'ち', 'て', 'と', 'って'],
  る: ['ら', 'り', 'れ', 'ろ', 'って'],
  ぬ: ['な', 'に', 'ね', 'の', 'んで'],
  む: ['ま', 'み', 'め', 'も', 'んで'],
  ぶ: ['ば', 'び', 'べ', 'ぼ', 'んで'],
  く: ['か', 'き', 'け', 'こ', 'いて'],
  ぐ: ['が', 'ぎ', 'げ', 'ご', 'いで'],
  す: ['さ', 'し', 'せ', 'そ', 'して']
};

export function conjugateVerb(kanji, kana, pos) {
  const basic = kanji || kana;
  const stem = basic.slice(0, -1);

  if (pos === '动1') {
    const end = basic.at(-1);
    const [a, i, e, o, teEnding] = godan[end];
    let te = stem + teEnding;
    if (['行く', 'いく', 'ゆく'].includes(basic)) te = stem + 'って';
    if (['問う', '乞う', 'とう', 'こう'].includes(basic)) te = basic + 'て';
    const ta = te.slice(0, -1) + (te.endsWith('で') ? 'だ' : 'た');
    const nai = kana === 'ある' ? 'ない' : stem + a + 'ない';

    return {
      basic,
      masu: stem + i + 'ます',
      te,
      ta,
      nai,
      potential: stem + e + 'る',
      volitional: stem + o + 'う',
      ba: stem + e + 'ば',
      passive: stem + a + 'れる',
      causative: stem + a + 'せる',
      causativePassive: stem + a + (end === 'す' ? 'せられる' : 'される'),
      imperative: stem + e
    };
  }

  if (pos === '动2') {
    return {
      basic,
      masu: stem + 'ます',
      te: stem + 'て',
      ta: stem + 'た',
      nai: stem + 'ない',
      potential: stem + 'られる',
      volitional: stem + 'よう',
      ba: stem + 'れば',
      passive: stem + 'られる',
      causative: stem + 'させる',
      causativePassive: stem + 'させられる',
      imperative: stem + 'ろ'
    };
  }

  if (pos === '动3' && basic.endsWith('する')) {
    const base = basic.slice(0, -2);
    return {
      basic,
      masu: base + 'します',
      te: base + 'して',
      ta: base + 'した',
      nai: base + 'しない',
      potential: base + 'できる',
      volitional: base + 'しよう',
      ba: base + 'すれば',
      passive: base + 'される',
      causative: base + 'させる',
      causativePassive: base + 'させられる',
      imperative: base + 'しろ'
    };
  }

  if (pos === '动3' && kana === 'くる') {
    const ki = basic === 'くる' ? 'き' : stem;
    const ko = basic === 'くる' ? 'こ' : stem;
    return {
      basic,
      masu: ki + 'ます',
      te: ki + 'て',
      ta: ki + 'た',
      nai: ko + 'ない',
      potential: ko + 'られる',
      volitional: ko + 'よう',
      ba: stem + 'れば',
      passive: ko + 'られる',
      causative: ko + 'させる',
      causativePassive: ko + 'させられる',
      imperative: ko + 'い'
    };
  }

  throw new Error('请选择一类、二类或三类动词。');
}

export const formNames = {
  basic: '基本形',
  masu: 'ます形',
  te: 'て形',
  ta: 'た形',
  nai: 'ない形',
  potential: '可能形',
  volitional: '意志形',
  ba: 'ば假定形',
  passive: '受身形',
  causative: '使役形',
  causativePassive: '使役受身形',
  imperative: '命令形'
};

export const derivedFrom = { ました: 'masu', ません: 'masu', ませんでした: 'masu', たい: 'masu', なかった: 'nai' };

function allForms(word, spelling) {
  const forms = conjugateVerb(spelling, word.kana, word.pos);
  for (const [ending, key] of Object.entries(derivedFrom)) {
    forms[ending] = forms[key].slice(0, -2) + ending;
  }
  return forms;
}

export function hiragana(text) {
  return text.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 96));
}

function matches(query, words, dictionary = false) {
  const result = new Map();
  for (const { kanji, kana, pos } of words) {
    const suru = dictionary && (pos === '动词' || pos?.includes('サ变'));
    if (!suru && !['动1', '动2', '动3'].includes(pos)) continue;
    const word = { kanji, kana, pos };
    const id = JSON.stringify([kanji, kana, pos]);
    if (result.has(id)) continue;
    const names = new Set();
    for (const spelling of new Set([kanji, kana].filter(Boolean))) {
      let basic = spelling;
      if (suru && !basic.endsWith('する')) basic += 'する';
      const type = suru ? '动3' : pos;
      const stem = basic.slice(0, basic.endsWith('する') ? -2 : -1);
      if (kana !== 'ある' && kana !== 'くる' && !query.startsWith(hiragana(stem))) continue;

      const forms = allForms({ kana, pos: type }, basic);
      if (dictionary && basic.endsWith('する') && type === '动3') {
        forms['受身过去形'] = forms.passive.slice(0, -1) + 'た';
      }
      for (const [key, form] of Object.entries(forms)) {
        if (hiragana(form) === query) names.add(formNames[key] || key);
      }
    }
    if (names.size) result.set(id, { ...word, matchedForms: [...names] });
  }
  return [...result.values()];
}

const adjectiveEndings = [
  ['くない', '否定形'], ['かった', '过去形'], ['くなかった', '过去否定形'], ['くて', 'て形'], ['く', '连用形']
];

export function lookupAdjectiveByForm(query, words) {
  const input = hiragana(query.trim().normalize('NFKC'));
  const result = [];
  for (const { kanji, kana, pos } of words) {
    if (pos !== '形1') continue;
    const names = new Set();
    for (const spelling of new Set([kanji, kana])) {
      if (!spelling.endsWith('い')) continue;
      const stem = spelling === 'いい' ? 'よ' : hiragana(spelling.slice(0, -1));
      for (const [ending, label] of adjectiveEndings) {
        if (stem + ending === input) names.add(label);
      }
    }
    if (names.size) result.push({ kanji, kana, pos, matchedForms: [...names] });
  }
  return result;
}

const irregular = [
  ['来る', 'くる', '动3'], ['する', 'する', '动3'], ['行く', 'いく', '动1'],
  ['問う', 'とう', '动1'], ['乞う', 'こう', '动1'], ['ある', 'ある', '动1']
].map(([kanji, kana, pos]) => ({ kanji, kana, pos }));

// 用同一张正向活用表生成词尾，音便与延伸形不用另写一遍规则。
const endings = [];
for (const [pos, bases] of [['动1', Object.keys(godan)], ['动2', ['る']], ['动3', ['する']]]) {
  for (const base of bases) {
    const forms = allForms({ kana: '', pos }, '仮' + base);
    for (const ending of new Set(Object.values(forms))) {
      endings.push({ base, suffix: ending.slice(1), pos });
    }
  }
}
endings.sort((a, b) => b.suffix.length - a.suffix.length);

export function lookupVerbByForm(query, knownVerbs = []) {
  const input = query.trim().normalize('NFKC');
  if (!input) return [];
  const normalized = hiragana(input);
  const known = matches(normalized, knownVerbs, true);
  if (known.length) return known;
  const special = matches(normalized, irregular);
  if (special.length) return special;
  const candidates = [];
  for (const { base, suffix, pos } of endings) {
    if (!normalized.endsWith(suffix)) continue;
    const stem = input.slice(0, input.length - suffix.length);
    if (!stem || !/^[\p{sc=Han}々ぁ-ゖァ-ヶー]+$/u.test(stem)) continue;
    const last = hiragana(stem.at(-1));
    const ichidan = 'いきぎしじちぢにひびぴみりえけげせぜてでねへべぺめれ';
    if (pos === '动2' && /[ぁ-ゖ]/u.test(last) && !ichidan.includes(last)) {
      continue;
    }
    const kanji = stem + base;
    const kana = /\p{sc=Han}/u.test(kanji) ? '' : hiragana(kanji);
    candidates.push({ kanji, kana, pos });
  }
  return matches(normalized, candidates);
}
