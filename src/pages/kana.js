import {
  acceptsRomaji, buildTileChoices, formatRomaji, inRange, kanaIndex, mastery, pickTarget, practiceWords, recordAnswer
} from '../kanaPractice.js';
import { playCue, spokenWord } from '../audio.js';
import { createHistoryNav } from '../historyNav.js';
import { action as practiceButton, element } from '../visual.js';

const statsKey = 'jp_kana_stats_v1';
let memoryStats = {};
let memoryOnly = false;

function readStats(index) {
  if (memoryOnly) return memoryStats;
  try {
    const saved = JSON.parse(localStorage.getItem(statsKey) || '{}');
    const valid = Object.entries(saved).filter(([glyph, value]) => index.has(glyph)
      && [value?.right, value?.wrong].every(n => Number.isSafeInteger(n) && n >= 0));
    memoryStats = Object.fromEntries(valid);
  } catch {
    // 存储不可用时，沿用本次打开网页以来的记录。
  }
  return memoryStats;
}

function writeStats(stats) {
  memoryStats = stats;
  try {
    localStorage.setItem(statsKey, JSON.stringify(stats));
    memoryOnly = false;
  } catch {
    memoryOnly = true;
  }
}

const types = ['清音', '浊音·半浊音', '拗音'];
const modes = ['平片同显', '只看平假名', '只看片假名'];

function switches(label, name, choices, selected) {
  const buttons = choices.map(([value, title]) => `
    <label>
      <input type="radio" name="${name}" value="${value}" ${value === selected ? 'checked' : ''}>
      <span>${title}</span>
    </label>`);
  return `<div class="switches" role="radiogroup" aria-label="${label}">${buttons.join('')}</div>`;
}

export async function renderKanaPage(container, { settings, speak, loadWords, signal }) {
  let kana;
  try {
    const response = await fetch(new URL('../../data/kana.json', import.meta.url));
    if (!response.ok) throw new Error('读取失败');
    kana = await response.json();
  } catch {
    container.textContent = '五十音表读取失败，请刷新页面重试。';
    return;
  }

  const rate = settings.speechRate === 0.75 ? '0.75' : '1';
  const rates = [['1', '1.0x'], ['0.75', '0.75x']];
  const typeChoices = types.map(type => [type, type]);
  const modeChoices = ['both', 'hira', 'kata'].map((value, index) => [value, modes[index]]);
  container.innerHTML = `
    <div class="page-title">
      <h1>五十音随身表</h1>
      <div class="rate">语速 ${switches('语速', 'speechRate', rates, rate)}</div>
    </div>
    <div class="card chart">
      <div class="controls">
        ${switches('假名分类', 'type', typeChoices, types[0])}
        ${switches('显示模式', 'mode', modeChoices, 'both')}
      </div>
      <div class="kana-grid" lang="ja" data-mode="both"></div>
      <div class="selection" hidden>
        <div class="reading" aria-live="polite"></div>
        <button class="replay" aria-label="重播选中的假名">🔊 重播</button>
      </div>
    </div>
    <section class="card kana-practice" aria-label="五十音练习"></section>
    <details class="card notes">
      <summary>汉字字源速记总表与拼读小贴士</summary>
      <p>平假名来自汉字的草书，片假名多取自汉字的局部笔画。</p>
      <p>长音把元音延长一拍，如「おばあさん」中的「あ」。</p>
      <p>促音「っ」占一拍，准备好下一个辅音再发出来，如「きって」。</p>
      <p>拨音「ん」也占一拍，读鼻音，口形会随下一个音变化，如「さんぽ」。</p>
      <p>假名下的点线表示还需练习，细实线表示已练熟。</p>
      <div class="origins"></div>
      <button type="button" class="replay reset-kana">重置五十音熟练度</button>
    </details>`;

  const grid = container.querySelector('.kana-grid');
  const selection = container.querySelector('.selection');
  const reading = container.querySelector('.reading');
  const index = kanaIndex(kana);
  let stats = readStats(index);
  let selected;
  let speechRate = Number(rate);

  function markGrid() {
    for (const glyph of grid.querySelectorAll('b')) {
      const level = mastery(stats[glyph.textContent]);
      glyph.dataset.level = level;
      glyph.title = level;
    }
  }

  function drawGrid(type) {
    const items = kana.filter(item => item.type === type);
    const rows = [...new Set(items.map(item => item.row))];
    grid.classList.toggle('contracted', type === '拗音');
    grid.replaceChildren();
    selection.hidden = true;
    selected = null;
    for (const item of items) {
      const button = document.createElement('button');
      button.style.gridRow = rows.indexOf(item.row) + 1;
      button.style.gridColumn = type === '拗音' ? item.col / 2 + 1 : item.col + 1;
      button.setAttribute('aria-pressed', 'false');
      button.innerHTML = `
        <span class="glyphs"><b class="hira">${item.hira}</b><b class="kata">${item.kata}</b></span>
        <small>${item.romaji}</small>`;
      button.onclick = () => {
        speak(item.hira, { rate: speechRate });
        grid.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        selected = item;
        selection.hidden = false;
        reading.innerHTML = `
          <strong lang="ja">${item.hira} ${item.kata}</strong> <small>${item.romaji}</small>
          <span>${item.origin}</span>`;
      };
      grid.append(button);
    }
    markGrid();
  }

  container.querySelector('.replay').onclick = () => speak(selected.hira, { rate: speechRate });
  container.addEventListener('change', ({ target }) => {
    if (target.name === 'type') drawGrid(target.value);
    if (target.name === 'mode') grid.dataset.mode = target.value;
    if (target.name === 'speechRate') speechRate = Number(target.value);
  });

  container.querySelector('.origins').innerHTML = types.map(type => {
    const entries = kana.filter(item => item.type === type);
    const lines = entries.map(item => `<li><b lang="ja">${item.hira}</b> · ${item.origin}</li>`);
    return `<h2>${type}</h2><ul>${lines.join('')}</ul>`;
  }).join('');
  drawGrid(types[0]);

  const panel = container.querySelector('.kana-practice');
  const refreshCount = renderPractice(panel, kana, index, {
    loadWords,
    signal,
    speak: (text, word) => speak(text, { rate: speechRate, audioUrl: word?.audioUrl, word }),
    cue: correct => playCue(correct, settings),
    getStats: () => stats,
    onAnswer(parts, correct, tiles) {
      stats = recordAnswer(readStats(index), parts, correct, tiles);
      writeStats(stats);
      markGrid();
    }
  });
  container.querySelector('.reset-kana').onclick = () => {
    stats = {};
    writeStats(stats);
    markGrid();
    refreshCount();
  };
}

const filters = {
  题型: ['混合', '假名写罗马音', '罗马音拼假名', '平片互认与听音'],
  字形: ['平片混合', '平假名', '片假名'],
  范围: ['清音', '含浊·半浊音', '全部', '易混特训'],
  粒度: ['单假名+真词', '单假名', '真词']
};

function renderPractice(panel, kana, index, { loadWords, signal, speak, cue, getStats, onAnswer }) {
  const selects = Object.entries(filters).map(([name, choices]) => {
    const options = choices.map(text => '<option>' + text + '</option>').join('');
    return '<label>' + name + '<select name="' + name + '">' + options + '</select></label>';
  });

  panel.innerHTML = `
    <h2>五十音练习</h2>
    <div class="practice-filters">${selects.join('')}</div>
    <div class="controls practice-bar">
      <p class="practice-count"></p>
      <div class="bar-actions"></div>
    </div>
    <div class="practice-review" hidden></div>
    <form>
      <p class="kind"></p>
      <div class="practice-prompt" lang="ja"></div>
      <p class="word-clue" hidden></p>
      <button type="button" class="replay sound">🔊 听发音</button>
      <div class="practice-answer"></div>
      <div class="practice-feedback" role="status"></div>
      <button class="primary submit" type="submit">核对答案</button>
    </form>`;

  const get = selector => panel.querySelector(selector);
  const filter = name => get('select[name="' + name + '"]').value;
  const form = get('form');
  const review = get('.practice-review');
  const prompt = get('.practice-prompt');
  const clue = get('.word-clue');
  const answer = get('.practice-answer');
  const feedback = get('.practice-feedback');
  const submit = get('.submit');

  let roundRight = 0;
  let total = 0;
  let words;
  let target;
  let mode;
  let filled;
  let input;
  let fullBoard = false;
  let revealed = false;
  let drawing = 0;
  let result;

  const historyNav = createHistoryNav({
    signal,
    getLabel: (item, i) => (i + 1) + ' · ' + item.mode + ' · ' + item.parts.join(''),
    onChange(item, i, count) {
      form.hidden = Boolean(item) || !target;
      review.hidden = !item;
      if (!item) return;
      const status = item.correct ? '答对了' : '答错了';
      const title = `回看第 ${i + 1} / ${count} 题 · ${item.mode} · ${status}`;
      review.replaceChildren(element('strong', title), element('p', item.instruction, 'kind'));
      if (item.promptText) review.append(element('p', item.promptText, 'practice-prompt'));
      review.append(practiceButton('🔊 听发音', () => listen(item), 'replay'));
      review.append(element('p', '你的答案　' + item.givenText));
      showAnswer(review, item, '正确答案');
    }
  });
  get('.bar-actions').append(historyNav.element);
  globalThis.window?.addEventListener?.('keydown', event => historyNav.handleKey(event), { signal });

  function refreshCount() {
    const stats = getStats();
    const count = kana.flatMap(k => [k.hira, k.kata]).filter(g => mastery(stats[g]) === '熟练').length;
    get('.practice-count').textContent = `本轮答对 ${roundRight} / ${total} · 已练熟 ${count} 个假名`;
  }

  function listen(item = target) {
    if (!item) return;
    if (item.word) speak(spokenWord(item.word), item.word);
    else speak(item.parts.join(''));
  }

  function drawBoard() {
    answer.replaceChildren();
    const { script, parts } = target;
    const slots = document.createElement('div');
    slots.className = 'kana-slots';
    slots.setAttribute('aria-label', '假名答题槽');

    function place(glyph, pos) {
      if (revealed || pos < 0 || !available.has(glyph)) return;
      filled[pos] = glyph;
      drawSlots();
    }

    function drawSlots() {
      slots.replaceChildren();
      filled.forEach((glyph, i) => {
        const slot = practiceButton(glyph || '＿', () => {
          filled[i] = '';
          drawSlots();
        }, 'kana-slot');
        slot.dataset.pos = i;
        slot.setAttribute('aria-label', `第 ${i + 1} 拍，${glyph || '空'}`);
        slots.append(slot);
      });
      submit.disabled = !filled.every(Boolean);
    }

    slots.ondragover = event => event.preventDefault();
    slots.ondrop = event => {
      event.preventDefault();
      const pos = event.target.closest('.kana-slot')?.dataset.pos;
      place(event.dataTransfer.getData('text/plain'), pos === undefined ? filled.indexOf('') : Number(pos));
    };

    const controls = document.createElement('div');
    controls.className = 'tile-controls';
    const toggle = practiceButton(fullBoard ? '切换到精选积木盘' : '切换到完整五十音小盘', () => {
      fullBoard = !fullBoard;
      drawBoard();
    }, 'replay');
    controls.append(toggle, practiceButton('退格', () => {
      const pos = filled.findLastIndex(Boolean);
      if (pos >= 0) filled[pos] = '';
      drawSlots();
    }, 'replay'), practiceButton('清空', () => {
      filled.fill('');
      drawSlots();
    }, 'replay'));
    answer.append(slots, controls);

    const keyboards = document.createElement('div');
    if (fullBoard) keyboards.className = 'full-keyboards';
    answer.append(keyboards);
    const available = new Set();

    function addTiles(title, glyphs) {
      const board = document.createElement('div');
      board.className = fullBoard ? 'kana-tiles full' : 'kana-tiles';
      board.setAttribute('aria-label', title);
      const section = document.createElement('div');
      keyboards.append(section);
      if (fullBoard) {
        const heading = document.createElement('h3');
        heading.textContent = title;
        section.append(heading);
      }
      for (const glyph of glyphs) {
        available.add(glyph);
        const key = practiceButton(glyph, () => place(glyph, filled.indexOf('')), 'tile');
        key.draggable = true;
        key.ondragstart = event => event.dataTransfer.setData('text/plain', glyph);
        board.append(key);
      }
      section.append(board);
    }

    if (fullBoard) {
      for (const type of types) addTiles(type, kana.filter(k => k.type === type).map(k => k[script]));
      addTiles('促音与长音', [index.get('っ')[script], 'ー']);
    } else addTiles('精选积木盘', target.choices);
    drawSlots();
  }

  function wordCard(word) {
    const card = document.createElement('div');
    card.className = 'kana-word-card';
    const spelling = document.createElement('strong');
    spelling.lang = 'ja';
    spelling.textContent = word.kanji;
    const reading = document.createElement('small');
    reading.textContent = [word.kana, word.pos, '声调 ' + word.pitch].join(' · ');
    const meaning = document.createElement('p');
    meaning.textContent = word.meaningCn;
    card.append(spelling, reading, meaning);
    return card;
  }

  function showAnswer(box, item, label) {
    const { parts, word, reading, correct, wrongGlyphs } = item;
    box.append(element('p', label + ' · ' + parts.join('') + ' · ' + reading));
    if (word) box.append(wordCard(word));
    if (correct) return;

    const origins = element('div', '', 'practice-origins');
    function explain(prefix, glyphs) {
      for (const glyph of new Set(glyphs)) {
        origins.append(element('p', prefix + glyph + ' · ' + index.get(glyph).origin));
      }
    }

    explain('目标　', parts);
    explain('误选　', wrongGlyphs);
    box.append(origins);
  }

  function present() {
    const { script, parts, word } = target;
    const label = script === 'hira' ? '平假名' : '片假名';
    const other = script === 'hira' ? 'kata' : 'hira';
    const item = index.get(parts[0]);
    const rowHint = parts.length === 1 && ['ぢ', 'づ', 'を'].includes(item.hira) ? '（' + item.row + '行）' : '';
    const reading = formatRomaji(parts, index);
    let instruction = '看假名，写出罗马音' + rowHint;
    let text = parts.join('');
    if (mode === '罗马音拼假名') {
      instruction = '看罗马音，拼出' + label + rowHint;
      text = reading;
    } else if (mode === '听音') {
      instruction = '听发音，拼出' + label + rowHint;
      text = '';
    } else if (mode === '互认') {
      instruction = '把下列假名换成' + label;
      text = parts.map(g => index.get(g)[other]).join('');
    }

    get('.kind').textContent = instruction;
    prompt.textContent = text;
    prompt.hidden = !text;
    clue.hidden = !word || mode !== '假名写罗马音';
    clue.textContent = clue.hidden ? '' : [word.kanji, word.pos, '声调 ' + word.pitch, word.meaningCn].join(' · ');
    get('.sound').onclick = () => listen();
    feedback.replaceChildren();
    answer.replaceChildren();
    answer.hidden = false;
    submit.textContent = '核对答案';
    submit.disabled = false;
    input = null;
    if (mode === '假名写罗马音') {
      input = document.createElement('input');
      input.placeholder = '输入罗马音';
      input.setAttribute('aria-label', input.placeholder);
      input.autocomplete = 'off';
      input.autocapitalize = 'none';
      input.spellcheck = false;
      input.required = true;
      answer.append(input);
    } else {
      filled = parts.map(() => '');
      target.choices = buildTileChoices(parts, kana, script);
      drawBoard();
      if (mode === '听音' && !historyNav.current) listen();
    }
  }

  async function next(first = false) {
    const turn = ++drawing;
    const selected = { 平假名: ['hira'], 片假名: ['kata'] }[filter('字形')] || ['hira', 'kata'];
    const range = filter('范围');
    const size = filter('粒度');
    const useWords = size === '真词' || (size === '单假名+真词' && !first && Math.random() < 0.5);

    let pool = [];
    let fallback = '';
    if (useWords) {
      target = null;
      form.hidden = true;
      try {
        if (!words) {
          get('.practice-count').textContent = '正在读取入门词书…';
          words = practiceWords(await loadWords(), index);
        }
        pool = words.filter(t => selected.includes(t.script) && inRange(t.parts, range, index));
        if (!pool.length) fallback = '这个范围没有合适的真词，先练单假名。';
      } catch {
        fallback = '词书暂时读不到，先练单假名。';
      }
    }

    if (turn !== drawing || signal?.aborted) return;
    if (!pool.length) {
      pool = selected.flatMap(script => kana.map(k => ({ script, parts: [k[script]] })))
        .filter(t => inRange(t.parts, range, index));
    }

    target = { ...pickTarget(pool, getStats()) };
    mode = filter('题型');
    if (mode === '混合') mode = filters.题型[1 + Math.floor(Math.random() * 3)];
    if (mode === '平片互认与听音') mode = Math.random() < 0.5 ? '互认' : '听音';

    revealed = false;
    form.hidden = Boolean(historyNav.current);
    present();
    refreshCount();
    if (fallback) get('.kind').textContent += ' · ' + fallback;
    if (!first && input && panel.contains(document.activeElement)) input.focus({ preventScroll: true });
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (!target || historyNav.current || signal?.aborted) return;
    if (revealed) {
      historyNav.push(result);
      return next();
    }

    const { parts, word } = target;
    if (input ? !input.value.trim() : !filled.every(Boolean)) return;
    const correct = input ? acceptsRomaji(input.value, parts, index) : filled.join('') === parts.join('');
    revealed = true;
    total++;
    if (correct) roundRight++;
    onAnswer(parts, correct, input ? undefined : filled);
    cue(correct);
    refreshCount();
    answer.hidden = true;
    clue.hidden = true;
    result = {
      mode,
      instruction: get('.kind').textContent,
      promptText: prompt.textContent,
      word,
      parts,
      reading: formatRomaji(parts, index),
      correct,
      givenText: input ? input.value : filled.join(''),
      wrongGlyphs: input ? [] : filled.filter((g, i) => g !== parts[i])
    };
    showAnswer(feedback, result, correct ? '答对了' : '答错了');
    submit.textContent = '下一题';
    submit.focus({ preventScroll: true });
  };

  for (const select of panel.querySelectorAll('select')) {
    select.onchange = () => {
      historyNav.goLive();
      return next();
    };
  }
  next(true);
  return refreshCount;
}
