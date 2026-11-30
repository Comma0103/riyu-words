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
      basic, masu: stem + i + 'ます', te, ta, nai,
      potential: stem + e + 'る', volitional: stem + o + 'う', ba: stem + e + 'ば',
      passive: stem + a + 'れる', causative: stem + a + 'せる',
      causativePassive: stem + a + (end === 'す' ? 'せられる' : 'される'), imperative: stem + e
    };
  }
  if (pos === '动2') {
    return {
      basic, masu: stem + 'ます', te: stem + 'て', ta: stem + 'た', nai: stem + 'ない',
      potential: stem + 'られる', volitional: stem + 'よう', ba: stem + 'れば', passive: stem + 'られる',
      causative: stem + 'させる', causativePassive: stem + 'させられる', imperative: stem + 'ろ'
    };
  }
  if (pos === '动3' && basic.endsWith('する')) {
    const base = basic.slice(0, -2);
    return {
      basic, masu: base + 'します', te: base + 'して', ta: base + 'した', nai: base + 'しない',
      potential: base + 'できる', volitional: base + 'しよう', ba: base + 'すれば', passive: base + 'される',
      causative: base + 'させる', causativePassive: base + 'させられる', imperative: base + 'しろ'
    };
  }
  if (pos === '动3' && kana === 'くる') {
    const ki = basic === 'くる' ? 'き' : stem;
    const ko = basic === 'くる' ? 'こ' : stem;
    return {
      basic, masu: ki + 'ます', te: ki + 'て', ta: ki + 'た', nai: ko + 'ない',
      potential: ko + 'られる', volitional: ko + 'よう', ba: stem + 'れば', passive: ko + 'られる',
      causative: ko + 'させる', causativePassive: ko + 'させられる', imperative: ko + 'い'
    };
  }
  throw new Error('请选择一类、二类或三类动词。');
}
